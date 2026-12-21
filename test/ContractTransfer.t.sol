// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "forge-std/Test.sol";
import "../src/ContractTransfer.sol";
import "../src/MockERC20.sol";

/// @dev 一个故意不收钱的合约：没有 receive 也没有 fallback
contract RejectETH {}

/*
 * ============================================================================
 * 测试也按学习路线由浅入深排列，每个阶段对应 src/ContractTransfer.sol 的注释：
 *
 *   阶段 1  EOA  -> 合约（payable / msg.value）
 *   阶段 2  合约 -> EOA / 合约（call 转 ETH）
 *   阶段 3  合约 -> 合约（调用对方的 payable 函数）
 *   阶段 4  裸转账（receive）
 *   阶段 5  ERC20 transfer
 *   阶段 6  ERC20 approve + transferFrom
 *   阶段 7  提现与权限、各种失败场景
 *   阶段 8  Fuzz 随机金额测试
 * ============================================================================
 */
contract ContractTransferTest is Test {
    FundSender sender;
    FundReceiver receiver;
    MockERC20 token;

    address owner = address(0xA11CE);
    address alice = address(0xB0B);

    // 测试里需要 expectEmit 的事件，必须在这里重新声明一遍
    event ETHSent(address indexed to, uint256 amount);
    event ERC20Sent(address indexed token, address indexed to, uint256 amount);
    event Received(address indexed from, uint256 amount);
    event TokenReceived(address indexed token, address indexed from, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);
    event TokenWithdrawn(address indexed token, address indexed to, uint256 amount);

    /// @dev 每个测试运行前都会先执行 setUp，相当于“初始化测试环境”
    function setUp() public {
        sender = new FundSender();

        // vm.prank(owner)：让下一行调用的 msg.sender 变成 owner，
        // 这样 FundReceiver 的 owner 就是 owner（而不是测试合约自己）
        vm.prank(owner);
        receiver = new FundReceiver();

        token = new MockERC20();

        // 给付款方合约 10 ETH 和 1000 MTK
        vm.deal(address(sender), 10 ether);
        token.mint(address(sender), 1000 ether);
    }

    // ==================== 阶段 1：EOA -> 合约 ====================

    /// EOA 直接调用 payable 函数存 ETH
    function testStage1_EOADepositETH() public {
        vm.deal(alice, 5 ether);

        vm.prank(alice);
        receiver.depositETH{value: 2 ether}();

        assertEq(address(alice).balance, 3 ether, "alice should pay 2 ETH");
        assertEq(address(receiver).balance, 2 ether, "receiver should receive 2 ETH");
        assertEq(receiver.ethDeposits(alice), 2 ether, "credited to alice");
        assertEq(receiver.totalETHReceived(), 2 ether, "total received should increase");
    }

    /// 阶段 1 的失败场景：存入 0 ETH 会被拒绝
    function testStage1_RevertZeroValue() public {
        vm.expectRevert("zero value");
        receiver.depositETH{value: 0}();
    }

    // ==================== 阶段 2：合约 -> EOA / 任意地址 ====================

    /// 合约通过低级 call 把 ETH 转给 EOA
    function testStage2_SendETHToEOA() public {
        uint256 aliceBefore = alice.balance;

        vm.expectEmit(true, false, false, true, address(sender));
        emit ETHSent(alice, 2 ether);
        assertTrue(sender.sendETH(payable(alice), 2 ether));

        assertEq(alice.balance, aliceBefore + 2 ether, "alice should receive 2 ETH");
        assertEq(address(sender).balance, 8 ether, "sender should pay 2 ETH");
    }

    /// 阶段 2 的失败场景：余额不足
    function testStage2_RevertInsufficientETH() public {
        vm.expectRevert("insufficient ETH");
        sender.sendETH(payable(alice), 11 ether);
    }

    /// 阶段 2 的失败场景：目标合约拒绝收款（没有 receive/fallback）
    function testStage2_RevertSendETHToRejectingContract() public {
        RejectETH rejecter = new RejectETH();

        vm.expectRevert("ETH transfer failed");
        sender.sendETH(payable(address(rejecter)), 1 ether);
    }

    // ==================== 阶段 3：合约 -> 合约（payable 调用） ====================

    /// 合约 A 调用合约 B 的 payable 函数：B 记录的 msg.sender 是 A 的地址
    function testStage3_ContractDepositToContract() public {
        vm.expectEmit(true, false, false, true, address(receiver));
        emit Received(address(sender), 3 ether);

        sender.depositTo(receiver, 3 ether);

        assertEq(receiver.ethDeposits(address(sender)), 3 ether, "credited to sender contract");
        assertEq(receiver.totalETHReceived(), 3 ether);
        assertEq(address(receiver).balance, 3 ether);
        assertEq(address(sender).balance, 7 ether);
    }

    /// 多次转账会累加
    function testStage3_MultipleTransfersAccumulate() public {
        sender.sendETH(payable(address(receiver)), 1 ether);
        sender.depositTo(receiver, 2 ether);

        assertEq(receiver.ethDeposits(address(sender)), 3 ether);
        assertEq(receiver.totalETHReceived(), 3 ether);
        assertEq(address(receiver).balance, 3 ether);
    }

    /// 阶段 3 的失败场景：sender 余额不足
    function testStage3_RevertDepositToInsufficientETH() public {
        vm.expectRevert("insufficient ETH");
        sender.depositTo(receiver, 11 ether);
    }

    // ==================== 阶段 4：裸转账（进入 receive） ====================

    /// call{value: x}("") 不带任何数据，会触发 receiver 的 receive()
    function testStage4_SendETHTriggersReceive() public {
        uint256 senderBefore = address(sender).balance;

        vm.expectEmit(true, false, false, true, address(receiver));
        emit Received(address(sender), 1 ether);

        assertTrue(sender.sendETH(payable(address(receiver)), 1 ether));

        assertEq(address(sender).balance, senderBefore - 1 ether);
        assertEq(receiver.ethBalance(), 1 ether);
        assertEq(receiver.ethDeposits(address(sender)), 1 ether);
    }

    // ==================== 阶段 5：ERC20 transfer ====================

    /// 合约调用 ERC20 的 transfer，把 token 转给另一个合约
    function testStage5_SendERC20ToContract() public {
        vm.expectEmit(true, true, false, true, address(sender));
        emit ERC20Sent(address(token), address(receiver), 100 ether);

        assertTrue(sender.sendERC20(IERC20Transfer(address(token)), address(receiver), 100 ether));

        assertEq(token.balanceOf(address(sender)), 900 ether);
        assertEq(token.balanceOf(address(receiver)), 100 ether);
    }

    /// 转给 EOA
    function testStage5_SendERC20ToEOA() public {
        sender.sendERC20(IERC20Transfer(address(token)), alice, 50 ether);

        assertEq(token.balanceOf(alice), 50 ether);
        assertEq(token.balanceOf(address(sender)), 950 ether);
    }

    /// 阶段 5 的失败场景：token 余额不足
    function testStage5_RevertInsufficientToken() public {
        vm.expectRevert("insufficient token");
        sender.sendERC20(IERC20Transfer(address(token)), address(receiver), 1001 ether);
    }

    // ==================== 阶段 6：ERC20 approve + transferFrom ====================

    /// 合约先 approve 接收合约，接收合约再用 transferFrom 把 token 划走
    function testStage6_DepositERC20WithApproveAndTransferFrom() public {
        vm.expectEmit(true, true, false, true, address(receiver));
        emit TokenReceived(address(token), address(sender), 100 ether);

        sender.depositERC20To(receiver, IERC20Transfer(address(token)), 100 ether);

        assertEq(token.balanceOf(address(sender)), 900 ether);
        assertEq(token.balanceOf(address(receiver)), 100 ether);
        assertEq(receiver.tokenDeposits(address(token), address(sender)), 100 ether);
        assertEq(token.allowance(address(sender), address(receiver)), 0, "allowance should be consumed");
    }

    /// EOA 自己 approve + 调 depositERC20 也可以
    function testStage6_EOADepositERC20() public {
        token.mint(alice, 200 ether);

        vm.startPrank(alice);
        token.approve(address(receiver), 150 ether);
        receiver.depositERC20(IERC20Transfer(address(token)), 150 ether);
        vm.stopPrank();

        assertEq(token.balanceOf(alice), 50 ether);
        assertEq(token.balanceOf(address(receiver)), 150 ether);
        assertEq(receiver.tokenDeposits(address(token), alice), 150 ether);
    }

    /// 没 approve 直接让 receiver 划 token 会失败（MockERC20 的报错是 not allowed）
    function testStage6_RevertWithoutApprove() public {
        token.mint(alice, 20 ether);

        vm.prank(alice);
        vm.expectRevert("not allowed");
        receiver.depositERC20(IERC20Transfer(address(token)), 10 ether);
    }

    /// 阶段 6 的失败场景：划转 0 个
    function testStage6_RevertZeroAmount() public {
        vm.expectRevert("zero amount");
        receiver.depositERC20(IERC20Transfer(address(token)), 0);
    }

    // ==================== 阶段 7：提现与权限 ====================

    /// owner 提取 ETH
    function testStage7_WithdrawETHByOwner() public {
        sender.sendETH(payable(address(receiver)), 4 ether);

        vm.expectEmit(true, false, false, true, address(receiver));
        emit Withdrawn(alice, 1.5 ether);
        vm.prank(owner);
        receiver.withdrawETH(payable(alice), 1.5 ether);

        assertEq(alice.balance, 1.5 ether);
        assertEq(receiver.ethBalance(), 2.5 ether);
    }

    /// 非 owner 提现会失败
    function testStage7_RevertWithdrawETHNotOwner() public {
        sender.sendETH(payable(address(receiver)), 1 ether);

        vm.prank(alice);
        vm.expectRevert("not owner");
        receiver.withdrawETH(payable(alice), 1 ether);
    }

    /// 余额不足时提现会失败
    function testStage7_RevertWithdrawETHInsufficient() public {
        vm.prank(owner);
        vm.expectRevert("insufficient ETH");
        receiver.withdrawETH(payable(alice), 1 ether);
    }

    /// owner 提取 ERC20
    function testStage7_WithdrawERC20ByOwner() public {
        sender.sendERC20(IERC20Transfer(address(token)), address(receiver), 50 ether);

        vm.expectEmit(true, true, false, true, address(receiver));
        emit TokenWithdrawn(address(token), alice, 20 ether);
        vm.prank(owner);
        receiver.withdrawERC20(IERC20Transfer(address(token)), alice, 20 ether);

        assertEq(token.balanceOf(alice), 20 ether);
        assertEq(token.balanceOf(address(receiver)), 30 ether);
    }

    /// 非 owner 提取 ERC20 会失败
    function testStage7_RevertWithdrawERC20NotOwner() public {
        vm.prank(alice);
        vm.expectRevert("not owner");
        receiver.withdrawERC20(IERC20Transfer(address(token)), alice, 1 ether);
    }

    /// 合约内 token 不足时提取会失败（MockERC20 的报错是 insufficient balance）
    function testStage7_RevertWithdrawERC20Insufficient() public {
        vm.prank(owner);
        vm.expectRevert("insufficient balance");
        receiver.withdrawERC20(IERC20Transfer(address(token)), alice, 1 ether);
    }

    // ==================== 阶段 8：Fuzz 随机金额 ====================

    /// 随机金额转 ETH 给合约：检查记账、余额守恒
    function testFuzz_SendETH(uint256 amount) public {
        amount = bound(amount, 1, 10 ether);
        uint256 senderBefore = address(sender).balance;

        sender.sendETH(payable(address(receiver)), amount);

        assertEq(receiver.ethDeposits(address(sender)), amount);
        assertEq(receiver.totalETHReceived(), amount);
        assertEq(address(sender).balance, senderBefore - amount);
        assertEq(address(sender).balance + address(receiver).balance, senderBefore, "ETH total should be conserved");
    }

    /// 随机金额通过 payable 函数存入
    function testFuzz_DepositTo(uint256 amount) public {
        amount = bound(amount, 1, 10 ether);
        uint256 senderBefore = address(sender).balance;

        sender.depositTo(receiver, amount);

        assertEq(receiver.ethDeposits(address(sender)), amount);
        assertEq(receiver.totalETHReceived(), amount);
        assertEq(address(sender).balance, senderBefore - amount);
    }

    /// 随机金额转 ERC20
    function testFuzz_SendERC20(uint256 amount) public {
        amount = bound(amount, 1, 1000 ether);

        sender.sendERC20(IERC20Transfer(address(token)), address(receiver), amount);

        assertEq(token.balanceOf(address(receiver)), amount);
        assertEq(token.balanceOf(address(sender)), 1000 ether - amount);
    }

    /// 随机金额 approve + transferFrom 划转 ERC20
    function testFuzz_DepositERC20To(uint256 amount) public {
        amount = bound(amount, 1, 1000 ether);

        sender.depositERC20To(receiver, IERC20Transfer(address(token)), amount);

        assertEq(token.balanceOf(address(receiver)), amount);
        assertEq(token.balanceOf(address(sender)), 1000 ether - amount);
        assertEq(receiver.tokenDeposits(address(token), address(sender)), amount);
    }
}
