// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "forge-std/Test.sol";
import "forge-std/StdInvariant.sol";
import "../src/MultiSigWallet.sol";
import "../src/MockERC20.sol";

/// @notice 辅助合约：拒绝接收 ETH
contract RejectingReceiver {
    receive() external payable {
        revert("no eth");
    }
}

/// @notice 辅助合约：在接收 ETH 时尝试重入 executeTransaction
contract ReentrantReceiver {
    MultiSigWallet public immutable wallet;
    uint256 public immutable txId;
    bool public reentrySucceeded;

    constructor(MultiSigWallet _wallet, uint256 _txId) {
        wallet = _wallet;
        txId = _txId;
    }

    receive() external payable {
        (bool ok,) = address(wallet).call(abi.encodeCall(MultiSigWallet.executeTransaction, (txId)));
        reentrySucceeded = ok;
    }
}

/// @notice 辅助合约：持有者身份的重入攻击者（本身是 owner，可在接收 ETH 时重入 execute）
contract ReentrantOwner {
    MultiSigWallet public wallet;
    bool public reentrySucceeded;
    uint256 public reentryAttempts;

    function setWallet(MultiSigWallet _wallet) external {
        wallet = _wallet;
    }

    function submit(address to, uint256 value) external {
        wallet.submitTransaction(address(0), to, value, "");
    }

    function confirm(uint256 txId) external {
        wallet.confirmTransaction(txId);
    }

    function execute(uint256 txId) external {
        wallet.executeTransaction(txId);
    }

    receive() external payable {
        reentryAttempts++;
        (bool ok,) = address(wallet).call(abi.encodeCall(MultiSigWallet.executeTransaction, (0)));
        reentrySucceeded = ok;
    }
}

/// @notice 辅助合约：transfer 返回 false 的 ERC20
contract FalseReturnToken {
    function transfer(address, uint256) external pure returns (bool) {
        return false;
    }
}

/// @notice 辅助合约：transfer 直接 revert 的 ERC20
contract RevertingToken {
    function transfer(address, uint256) external pure returns (bool) {
        revert("token transfer broken");
    }
}

/// @notice 多签钱包验证测试：不变量、边界、攻击面
contract MultiSigWalletVerificationTest is Test {
    MultiSigWallet wallet;
    MockERC20 token;
    address alice = address(0x1);
    address bob = address(0x2);
    address carol = address(0x3);
    address dave = address(0x4);
    address attacker = address(0x9);

    event Deposit(address indexed sender, uint256 amount);
    event SubmitTransaction(uint256 indexed txId, address indexed token, address indexed to, uint256 value, bytes data);
    event ConfirmTransaction(address indexed owner, uint256 indexed txId);
    event RevokeConfirmation(address indexed owner, uint256 indexed txId);
    event ExecuteTransaction(uint256 indexed txId);
    event ConfirmationThresholdReached(uint256 indexed txId, uint256 numConfirmations);

    function setUp() public {
        address[] memory owners = new address[](3);
        owners[0] = alice;
        owners[1] = bob;
        owners[2] = carol;
        wallet = new MultiSigWallet(owners, 2);
        token = new MockERC20();
        token.mint(address(wallet), 1000 ether);
    }

    // =========================================================
    // 1. 构造函数校验
    // =========================================================
    function test_Constructor_Validation() public {
        address[] memory empty = new address[](0);
        vm.expectRevert(bytes("owners required"));
        new MultiSigWallet(empty, 1);

        address[] memory owners = new address[](3);
        owners[0] = alice;
        owners[1] = bob;
        owners[2] = carol;

        vm.expectRevert(bytes("invalid required number"));
        new MultiSigWallet(owners, 0);

        vm.expectRevert(bytes("invalid required number"));
        new MultiSigWallet(owners, 4);

        address[] memory zeroOwner = new address[](2);
        zeroOwner[0] = alice;
        zeroOwner[1] = address(0);
        vm.expectRevert(bytes("invalid owner"));
        new MultiSigWallet(zeroOwner, 1);

        address[] memory dup = new address[](2);
        dup[0] = alice;
        dup[1] = alice;
        vm.expectRevert(bytes("owner not unique"));
        new MultiSigWallet(dup, 1);
    }

    function test_Constructor_State() public {
        assertEq(wallet.required(), 2);
        assertEq(wallet.getOwners().length, 3);
        assertEq(wallet.owners(0), alice);
        assertEq(wallet.owners(1), bob);
        assertEq(wallet.owners(2), carol);
        assertTrue(wallet.isOwner(alice));
        assertTrue(wallet.isOwner(bob));
        assertTrue(wallet.isOwner(carol));
        assertFalse(wallet.isOwner(attacker));
        assertEq(wallet.getTransactionCount(), 0);
    }

    // =========================================================
    // 2. 访问控制
    // =========================================================
    function test_AccessControl_NonOwnerCannotSubmit() public {
        vm.expectRevert(bytes("not owner"));
        vm.prank(attacker);
        wallet.submitTransaction(address(0), dave, 1, "");
    }

    function test_AccessControl_NonOwnerCannotConfirmRevokeExecute() public {
        vm.prank(alice);
        wallet.submitTransaction(address(0), dave, 0, "");

        vm.expectRevert(bytes("not owner"));
        vm.prank(attacker);
        wallet.confirmTransaction(0);

        vm.expectRevert(bytes("not owner"));
        vm.prank(attacker);
        wallet.revokeConfirmation(0);

        vm.expectRevert(bytes("not owner"));
        vm.prank(attacker);
        wallet.executeTransaction(0);
    }

    // =========================================================
    // 3. 提交交易
    // =========================================================
    function test_SubmitTransaction_FieldsAndEvent() public {
        vm.expectEmit(true, true, true, true, address(wallet));
        emit SubmitTransaction(0, address(token), dave, 5 ether, hex"1234");
        vm.prank(alice);
        wallet.submitTransaction(address(token), dave, 5 ether, hex"1234");

        (address tkn, address to, uint256 value, bytes memory data, bool executed, uint256 numConf) =
            wallet.getTransaction(0);
        assertEq(tkn, address(token));
        assertEq(to, dave);
        assertEq(value, 5 ether);
        assertEq(data, hex"1234");
        assertFalse(executed);
        assertEq(numConf, 0);
        assertEq(wallet.getTransactionCount(), 1);
        assertFalse(wallet.isTransactionReady(0));
    }

    function test_GetConfirmations_OutOfRangeReverts() public {
        vm.expectRevert(bytes("tx does not exist"));
        wallet.getConfirmations(0);
    }

    function test_GetTransaction_OutOfRangeReverts() public {
        vm.expectRevert();
        wallet.getTransaction(0);
    }

    // =========================================================
    // 4. 确认 / 撤销 / 阈值事件
    // =========================================================
    function test_Confirm_ThresholdEventOnlyOnce() public {
        vm.prank(alice);
        wallet.submitTransaction(address(0), dave, 0, "");

        vm.expectEmit(true, true, true, true, address(wallet));
        emit ConfirmTransaction(bob, 0);
        vm.prank(bob);
        wallet.confirmTransaction(0);
        assertFalse(wallet.isTransactionReady(0));

        // 达到 required=2 时触发 ConfirmationThresholdReached
        vm.expectEmit(true, true, true, true, address(wallet));
        emit ConfirmationThresholdReached(0, 2);
        vm.prank(alice);
        wallet.confirmTransaction(0);
        assertTrue(wallet.isTransactionReady(0));

        // 第 3 个确认不再触发阈值事件（用 expectEmit 记录错误事件会失败）
        vm.recordLogs();
        vm.prank(carol);
        wallet.confirmTransaction(0);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i = 0; i < logs.length; i++) {
            assertTrue(logs[i].topics[0] != ConfirmationThresholdReached.selector, "threshold emitted twice");
        }

        (,,,,, uint256 numConf) = wallet.getTransaction(0);
        assertEq(numConf, 3);
        address[] memory confirmed = wallet.getConfirmations(0);
        assertEq(confirmed.length, 3);
        assertEq(confirmed[0], alice);
        assertEq(confirmed[1], bob);
        assertEq(confirmed[2], carol);
    }

    function test_Confirm_RevertCases() public {
        vm.expectRevert(bytes("tx does not exist"));
        vm.prank(alice);
        wallet.confirmTransaction(0);

        vm.prank(alice);
        wallet.submitTransaction(address(0), dave, 0, "");

        vm.prank(alice);
        wallet.confirmTransaction(0);
        vm.expectRevert(bytes("tx already confirmed"));
        vm.prank(alice);
        wallet.confirmTransaction(0);

        vm.prank(bob);
        wallet.confirmTransaction(0);
        vm.prank(alice);
        wallet.executeTransaction(0);

        vm.expectRevert(bytes("tx already executed"));
        vm.prank(carol);
        wallet.confirmTransaction(0);
    }

    function test_Revoke_BehaviorAndRevertCases() public {
        vm.deal(address(wallet), 2 ether);
        vm.expectRevert(bytes("tx does not exist"));
        vm.prank(alice);
        wallet.revokeConfirmation(0);

        vm.prank(alice);
        wallet.submitTransaction(address(0), dave, 1 ether, "");

        vm.expectRevert(bytes("tx not confirmed"));
        vm.prank(alice);
        wallet.revokeConfirmation(0);

        vm.prank(alice);
        wallet.confirmTransaction(0);
        vm.prank(bob);
        wallet.confirmTransaction(0);
        assertTrue(wallet.isTransactionReady(0));

        // 达到阈值后、执行前允许撤销确认
        vm.expectEmit(true, true, true, true, address(wallet));
        emit RevokeConfirmation(bob, 0);
        vm.prank(bob);
        wallet.revokeConfirmation(0);

        (,,,,, uint256 numConf) = wallet.getTransaction(0);
        assertEq(numConf, 1);
        assertFalse(wallet.isTransactionReady(0));
        assertFalse(wallet.confirmations(0, bob));

        vm.expectRevert(bytes("cannot execute tx"));
        vm.prank(alice);
        wallet.executeTransaction(0);

        // 撤销后可重新确认
        vm.prank(bob);
        wallet.confirmTransaction(0);
        assertTrue(wallet.isTransactionReady(0));

        vm.prank(alice);
        wallet.executeTransaction(0);
        vm.expectRevert(bytes("tx already executed"));
        vm.prank(bob);
        wallet.revokeConfirmation(0);
    }

    // =========================================================
    // 5. 执行：ETH / ERC20 正常与失败路径
    // =========================================================
    function test_Execute_RevertCases() public {
        vm.expectRevert(bytes("tx does not exist"));
        vm.prank(alice);
        wallet.executeTransaction(0);

        vm.prank(alice);
        wallet.submitTransaction(address(0), dave, 0, "");
        vm.expectRevert(bytes("cannot execute tx"));
        vm.prank(alice);
        wallet.executeTransaction(0);

        vm.prank(alice);
        wallet.confirmTransaction(0);
        vm.prank(bob);
        wallet.confirmTransaction(0);
        vm.prank(carol);
        wallet.executeTransaction(0);

        vm.expectRevert(bytes("tx already executed"));
        vm.prank(alice);
        wallet.executeTransaction(0);
    }

    function test_ExecuteETH_Success_AnyOwnerCanExecute() public {
        vm.deal(alice, 3 ether);
        vm.expectEmit(true, false, false, true, address(wallet));
        emit Deposit(alice, 3 ether);
        vm.prank(alice);
        (bool ok,) = address(wallet).call{value: 3 ether}("");
        assertTrue(ok);
        assertEq(address(wallet).balance, 3 ether);

        vm.prank(alice);
        wallet.submitTransaction(address(0), dave, 1 ether, "");
        vm.prank(alice);
        wallet.confirmTransaction(0);
        vm.prank(bob);
        wallet.confirmTransaction(0);

        vm.expectEmit(true, true, true, true, address(wallet));
        emit ExecuteTransaction(0);
        // 由未参与确认的 carol 执行，验证任意 owner 都可执行
        vm.prank(carol);
        wallet.executeTransaction(0);

        assertEq(dave.balance, 1 ether);
        assertEq(address(wallet).balance, 2 ether);
        (,,,, bool executed, uint256 numConf) = wallet.getTransaction(0);
        assertTrue(executed);
        assertEq(numConf, 2);
        assertFalse(wallet.isTransactionReady(0));
    }

    function test_ExecuteETH_RevertWhenRecipientRejects() public {
        RejectingReceiver rejector = new RejectingReceiver();
        vm.deal(address(wallet), 2 ether);

        vm.prank(alice);
        wallet.submitTransaction(address(0), address(rejector), 1 ether, "");
        vm.prank(alice);
        wallet.confirmTransaction(0);
        vm.prank(bob);
        wallet.confirmTransaction(0);

        vm.expectRevert(bytes("eth tx failed"));
        vm.prank(alice);
        wallet.executeTransaction(0);

        // 失败后状态完整回滚：未标记执行、余额未变、确认仍在
        (,,,, bool executed, uint256 numConf) = wallet.getTransaction(0);
        assertFalse(executed);
        assertEq(numConf, 2);
        assertEq(address(wallet).balance, 2 ether);
        assertEq(address(rejector).balance, 0);
    }

    function test_ExecuteETH_RevertWhenInsufficientBalance() public {
        vm.prank(alice);
        wallet.submitTransaction(address(0), dave, 1 ether, "");
        vm.prank(alice);
        wallet.confirmTransaction(0);
        vm.prank(bob);
        wallet.confirmTransaction(0);

        vm.expectRevert(bytes("eth tx failed"));
        vm.prank(alice);
        wallet.executeTransaction(0);
        (,,,, bool executed,) = wallet.getTransaction(0);
        assertFalse(executed);
    }

    function test_ExecuteETH_WithCalldata() public {
        // 带 data 的 ETH 调用应把 data 透传给目标合约（这里调用 MockERC20.approve）
        vm.deal(address(wallet), 1 ether);
        bytes memory data = abi.encodeCall(MockERC20.approve, (dave, 123));
        vm.prank(alice);
        wallet.submitTransaction(address(0), address(token), 0, data);
        vm.prank(alice);
        wallet.confirmTransaction(0);
        vm.prank(bob);
        wallet.confirmTransaction(0);
        vm.prank(alice);
        wallet.executeTransaction(0);
        assertEq(token.allowance(address(wallet), dave), 123);
    }

    function test_ExecuteERC20_Success() public {
        vm.prank(alice);
        wallet.submitTransaction(address(token), dave, 100 ether, "");
        vm.prank(alice);
        wallet.confirmTransaction(0);
        vm.prank(bob);
        wallet.confirmTransaction(0);
        vm.prank(carol);
        wallet.executeTransaction(0);

        assertEq(token.balanceOf(dave), 100 ether);
        assertEq(token.balanceOf(address(wallet)), 900 ether);
        (,,,, bool executed, uint256 numConf) = wallet.getTransaction(0);
        assertTrue(executed);
        assertEq(numConf, 2);
    }

    function test_ExecuteERC20_RevertWhenTokenReturnsFalse() public {
        FalseReturnToken bad = new FalseReturnToken();
        vm.prank(alice);
        wallet.submitTransaction(address(bad), dave, 100 ether, "");
        vm.prank(alice);
        wallet.confirmTransaction(0);
        vm.prank(bob);
        wallet.confirmTransaction(0);

        vm.expectRevert(bytes("erc20 tx failed"));
        vm.prank(alice);
        wallet.executeTransaction(0);
        (,,,, bool executed,) = wallet.getTransaction(0);
        assertFalse(executed);
    }

    function test_ExecuteERC20_RevertWhenTokenReverts() public {
        RevertingToken bad = new RevertingToken();
        vm.prank(alice);
        wallet.submitTransaction(address(bad), dave, 100 ether, "");
        vm.prank(alice);
        wallet.confirmTransaction(0);
        vm.prank(bob);
        wallet.confirmTransaction(0);

        vm.expectRevert(bytes("token transfer broken"));
        vm.prank(alice);
        wallet.executeTransaction(0);
        (,,,, bool executed,) = wallet.getTransaction(0);
        assertFalse(executed);
    }

    function test_ExecuteERC20_RevertWhenInsufficientTokenBalance() public {
        vm.prank(alice);
        wallet.submitTransaction(address(token), dave, 1001 ether, "");
        vm.prank(alice);
        wallet.confirmTransaction(0);
        vm.prank(bob);
        wallet.confirmTransaction(0);

        vm.expectRevert(bytes("insufficient balance"));
        vm.prank(alice);
        wallet.executeTransaction(0);
        (,,,, bool executed,) = wallet.getTransaction(0);
        assertFalse(executed);
        assertEq(token.balanceOf(address(wallet)), 1000 ether);
    }

    // =========================================================
    // 6. 重入
    // =========================================================
    function test_Reentrancy_RecipientCannotReexecute() public {
        ReentrantReceiver receiver = new ReentrantReceiver(wallet, 0);
        vm.deal(address(wallet), 3 ether);

        vm.prank(alice);
        wallet.submitTransaction(address(0), address(receiver), 1 ether, "");
        vm.prank(alice);
        wallet.confirmTransaction(0);
        vm.prank(bob);
        wallet.confirmTransaction(0);
        vm.prank(alice);
        wallet.executeTransaction(0);

        assertEq(address(receiver).balance, 1 ether);
        assertEq(address(wallet).balance, 2 ether);
        assertFalse(receiver.reentrySucceeded(), "receiver must not re-enter successfully");
        (,,,, bool executed, uint256 numConf) = wallet.getTransaction(0);
        assertTrue(executed);
        assertEq(numConf, 2);
    }

    /// @notice owner 合约在接收 ETH 时重入 execute：executed 已置位，无法二次执行
    function test_Reentrancy_OwnerContractCannotReexecuteSameTx() public {
        ReentrantOwner ro = new ReentrantOwner();
        address[] memory owners = new address[](2);
        owners[0] = address(ro);
        owners[1] = bob;
        MultiSigWallet w2 = new MultiSigWallet(owners, 2);
        ro.setWallet(w2);
        vm.deal(address(w2), 3 ether);

        ro.submit(address(ro), 1 ether);
        ro.confirm(0);
        vm.prank(bob);
        w2.confirmTransaction(0);

        vm.prank(bob);
        w2.executeTransaction(0);

        assertEq(address(ro).balance, 1 ether);
        assertEq(address(w2).balance, 2 ether);
        assertEq(ro.reentryAttempts(), 1);
        assertFalse(ro.reentrySucceeded(), "owner reentrancy must fail");
        (,,,, bool executed, uint256 numConf) = w2.getTransaction(0);
        assertTrue(executed);
        assertEq(numConf, 2);
    }

    // =========================================================
    // 7. MockERC20 行为及风险点
    // =========================================================
    function test_MockERC20_BasicFlow() public {
        MockERC20 t = new MockERC20();
        t.mint(dave, 100);
        assertEq(t.totalSupply(), 100);
        assertEq(t.balanceOf(dave), 100);

        vm.prank(dave);
        t.approve(alice, 60);
        assertEq(t.allowance(dave, alice), 60);

        vm.prank(alice);
        t.transferFrom(dave, bob, 50);
        assertEq(t.balanceOf(dave), 50);
        assertEq(t.balanceOf(bob), 50);
        assertEq(t.allowance(dave, alice), 10);

        vm.prank(dave);
        t.transfer(bob, 10);
        assertEq(t.balanceOf(dave), 40);
        assertEq(t.balanceOf(bob), 60);

        vm.expectRevert(bytes("insufficient balance"));
        vm.prank(dave);
        t.transfer(bob, 41);

        vm.expectRevert(bytes("not allowed"));
        vm.prank(alice);
        t.transferFrom(dave, bob, 11);
    }

    /// @notice 记录一个已确认的风险：MockERC20.mint 无权限控制，任何人都能增发
    function test_MockERC20_OpenMintRisk() public {
        uint256 before = token.totalSupply();
        vm.prank(attacker);
        token.mint(attacker, 1_000_000 ether);
        assertEq(token.balanceOf(attacker), 1_000_000 ether);
        assertEq(token.totalSupply(), before + 1_000_000 ether);
    }

    // =========================================================
    // 8. Fuzz：随机 owner 子集确认 + 随机 value
    // =========================================================
    function testFuzz_ConfirmSubset_Threshold(uint8 mask, uint96 amount) public {
        uint8 m = uint8(mask % 8);
        uint256 value = uint256(amount) % 5 ether;
        vm.deal(address(wallet), 5 ether);

        vm.prank(alice);
        wallet.submitTransaction(address(0), dave, value, "");

        uint256 expected;
        if (m & 1 != 0) {
            vm.prank(alice);
            wallet.confirmTransaction(0);
            expected++;
        }
        if (m & 2 != 0) {
            vm.prank(bob);
            wallet.confirmTransaction(0);
            expected++;
        }
        if (m & 4 != 0) {
            vm.prank(carol);
            wallet.confirmTransaction(0);
            expected++;
        }

        (,,,,, uint256 numConf) = wallet.getTransaction(0);
        assertEq(numConf, expected);
        assertEq(wallet.getConfirmations(0).length, expected);
        assertEq(wallet.isTransactionReady(0), expected >= 2);

        if (expected >= 2) {
            uint256 before = dave.balance;
            vm.prank(alice);
            wallet.executeTransaction(0);
            assertEq(dave.balance, before + value);
            assertEq(address(wallet).balance, 5 ether - value);
        } else {
            vm.expectRevert(bytes("cannot execute tx"));
            vm.prank(alice);
            wallet.executeTransaction(0);
        }
    }

    // =========================================================
    // 9. Fuzz：随机确认/撤销序列，确认计数始终与状态一致
    // =========================================================
    function testFuzz_ConfirmRevoke_Accounting(uint8[] calldata actions) public {
        vm.assume(actions.length <= 24);
        vm.prank(alice);
        wallet.submitTransaction(address(0), dave, 0, "");

        bool[3] memory conf;
        uint256 expected;
        for (uint256 i = 0; i < actions.length; i++) {
            uint256 ownerIdx = uint256(actions[i]) % 3;
            address actor = ownerIdx == 0 ? alice : ownerIdx == 1 ? bob : carol;
            bool isConfirm = (uint256(actions[i]) / 3) % 2 == 0;

            if (isConfirm) {
                if (!conf[ownerIdx]) {
                    vm.prank(actor);
                    wallet.confirmTransaction(0);
                    conf[ownerIdx] = true;
                    expected++;
                } else {
                    vm.expectRevert(bytes("tx already confirmed"));
                    vm.prank(actor);
                    wallet.confirmTransaction(0);
                }
            } else {
                if (conf[ownerIdx]) {
                    vm.prank(actor);
                    wallet.revokeConfirmation(0);
                    conf[ownerIdx] = false;
                    expected--;
                } else {
                    vm.expectRevert(bytes("tx not confirmed"));
                    vm.prank(actor);
                    wallet.revokeConfirmation(0);
                }
            }

            (,,,,, uint256 n) = wallet.getTransaction(0);
            assertEq(n, expected);
            assertEq(wallet.isTransactionReady(0), expected >= 2);
            assertEq(wallet.getConfirmations(0).length, expected);
        }

        // 任意状态下若达到阈值即可执行
        if (expected >= wallet.required()) {
            vm.prank(alice);
            wallet.executeTransaction(0);
            (,,,, bool executed, uint256 n) = wallet.getTransaction(0);
            assertTrue(executed);
            assertEq(n, expected);
        }
    }
}

/// @notice 状态机 handler：对钱包进行随机合法/非法操作，invariant 负责核对不变量
contract MultiSigWalletHandler is Test {
    MultiSigWallet public immutable wallet;
    MockERC20 public immutable token;
    address public constant ALICE = address(0x1);
    address public constant BOB = address(0x2);
    address public constant CAROL = address(0x3);
    address public constant ATTACKER = address(0x9);
    uint256 public constant INITIAL_TOKEN = 1000 ether;

    uint256 public totalEthDeposited;
    uint256 public totalEthOut;
    uint256 public totalTokenOut;
    mapping(uint256 => uint256) public ghostConfirmCount;
    mapping(uint256 => bool) public ghostExecuted;
    address[4] public actors;

    constructor(MultiSigWallet _wallet, MockERC20 _token) {
        wallet = _wallet;
        token = _token;
        actors[0] = ALICE;
        actors[1] = BOB;
        actors[2] = CAROL;
        actors[3] = ATTACKER;
    }

    function _ownerActor(uint256 seed) internal pure returns (address) {
        uint256 idx = seed % 3;
        return idx == 0 ? ALICE : idx == 1 ? BOB : CAROL;
    }

    function deposit(uint256 amount) public {
        amount = bound(amount, 0, 10 ether);
        vm.deal(address(wallet), address(wallet).balance + amount);
        totalEthDeposited += amount;
    }

    function submitEth(uint256 actorSeed, uint256 amount) public {
        address actor = actors[actorSeed % 4];
        uint256 maxAmount = address(wallet).balance;
        amount = bound(amount, 0, maxAmount);
        vm.prank(actor);
        try wallet.submitTransaction(address(0), address(0xD), amount, "") {} catch {}
    }

    function submitToken(uint256 actorSeed, uint256 amount) public {
        address actor = actors[actorSeed % 4];
        uint256 maxAmount = token.balanceOf(address(wallet));
        amount = bound(amount, 0, maxAmount);
        vm.prank(actor);
        try wallet.submitTransaction(address(token), address(0xD), amount, "") {} catch {}
    }

    function confirm(uint256 actorSeed, uint256 txSeed) public {
        uint256 txCount = wallet.getTransactionCount();
        if (txCount == 0) return;
        uint256 txId = txSeed % txCount;
        address actor = actors[actorSeed % 4];
        vm.prank(actor);
        try wallet.confirmTransaction(txId) {
            ghostConfirmCount[txId]++;
        } catch {}
    }

    function revoke(uint256 actorSeed, uint256 txSeed) public {
        uint256 txCount = wallet.getTransactionCount();
        if (txCount == 0) return;
        uint256 txId = txSeed % txCount;
        address actor = actors[actorSeed % 4];
        vm.prank(actor);
        try wallet.revokeConfirmation(txId) {
            ghostConfirmCount[txId]--;
        } catch {}
    }

    function execute(uint256 actorSeed, uint256 txSeed) public {
        uint256 txCount = wallet.getTransactionCount();
        if (txCount == 0) return;
        uint256 txId = txSeed % txCount;
        address actor = actors[actorSeed % 4];
        (address tkn,, uint256 value,, bool wasExecuted,) = wallet.getTransaction(txId);
        vm.prank(actor);
        try wallet.executeTransaction(txId) {
            require(!wasExecuted, "executed twice");
            ghostExecuted[txId] = true;
            if (tkn == address(0)) {
                totalEthOut += value;
            } else {
                totalTokenOut += value;
            }
        } catch {}
    }
}

/// @notice 不变量测试（限制轮数和深度，避免拖慢 CI）
/// forge-config: default.invariant.runs = 32
/// forge-config: default.invariant.depth = 50
contract MultiSigWalletInvariantTest is StdInvariant, Test {
    MultiSigWallet wallet;
    MockERC20 token;
    MultiSigWalletHandler handler;

    function setUp() public {
        address[] memory owners = new address[](3);
        owners[0] = address(0x1);
        owners[1] = address(0x2);
        owners[2] = address(0x3);
        wallet = new MultiSigWallet(owners, 2);
        token = new MockERC20();
        token.mint(address(wallet), 1000 ether);
        handler = new MultiSigWalletHandler(wallet, token);
        targetContract(address(handler));
    }

    /// 不变量 1：每个交易的 numConfirmations 恒等于确认者（owner）的确认总数，且不超过 owner 数
    function invariant_ConfirmationCountConsistent() public view {
        uint256 n = wallet.getTransactionCount();
        for (uint256 i = 0; i < n; i++) {
            (,,,,, uint256 numConf) = wallet.getTransaction(i);
            assertEq(numConf, handler.ghostConfirmCount(i), "confirmation count mismatch");
            assertEq(numConf, wallet.getConfirmations(i).length, "getConfirmations mismatch");
            assertLe(numConf, 3, "more confirmations than owners");
        }
    }

    /// 不变量 2：已执行的交易确认数必须 >= required，且不可再次执行 / 不可确认 / 不可撤销
    function invariant_ExecutedOnlyWithThreshold() public view {
        uint256 n = wallet.getTransactionCount();
        for (uint256 i = 0; i < n; i++) {
            (,,,, bool executed, uint256 numConf) = wallet.getTransaction(i);
            if (executed) {
                assertGe(numConf, wallet.required(), "executed below threshold");
                assertTrue(handler.ghostExecuted(i), "executed not tracked");
                assertFalse(wallet.isTransactionReady(i), "executed tx still ready");
            }
        }
    }

    /// 不变量 3：ETH 余额 = 存入 - 已执行转出，精确守恒
    function invariant_EthBalanceConservation() public view {
        assertEq(address(wallet).balance, handler.totalEthDeposited() - handler.totalEthOut(), "eth balance drift");
    }

    /// 不变量 4：ERC20 余额 = 初始 - 已执行转出，精确守恒
    function invariant_TokenBalanceConservation() public view {
        assertEq(token.balanceOf(address(wallet)), 1000 ether - handler.totalTokenOut(), "token balance drift");
    }

    /// 不变量 5：非 owner 永远没有确认记录，也永远不会被视作 owner
    function invariant_AttackerNeverOwner() public view {
        assertFalse(wallet.isOwner(address(0x9)));
        uint256 n = wallet.getTransactionCount();
        for (uint256 i = 0; i < n; i++) {
            assertFalse(wallet.confirmations(i, address(0x9)), "attacker got confirmation");
        }
    }

    /// 不变量 6：owner 集合与 required 在生命周期内不变
    function invariant_ConfigImmutable() public view {
        assertEq(wallet.required(), 2);
        assertEq(wallet.getOwners().length, 3);
        assertEq(wallet.owners(0), address(0x1));
        assertEq(wallet.owners(1), address(0x2));
        assertEq(wallet.owners(2), address(0x3));
    }
}
