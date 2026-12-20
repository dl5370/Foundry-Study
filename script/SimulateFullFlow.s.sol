// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import {Script} from "forge-std/Script.sol";
import {console} from "forge-std/console.sol";
import {MultiSigWallet} from "../src/MultiSigWallet.sol";
import {MockERC20} from "../src/MockERC20.sol";

/// @notice 在真实 Anvil 链上跑完整多签流程（真实签名交易）
/// 运行: forge script script/SimulateFullFlow.s.sol --rpc-url http://127.0.0.1:8547 --broadcast
contract SimulateFullFlow is Script {
    // Anvil 默认开发账户，仅用于本地模拟
    uint256 constant ALICE_KEY = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;
    uint256 constant BOB_KEY = 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d;
    uint256 constant CAROL_KEY = 0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a;

    address constant ALICE = 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266;
    address constant BOB = 0x70997970C51812dc3A010C7d01b50e0d17dc79C8;
    address constant CAROL = 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC;
    address constant DAVE = 0x90F79bf6EB2c4f870365E785982E1f101E93b906;

    function run() public {
        // =====================================================
        // Step 1: 部署 MultiSigWallet(2/3) 与 MockERC20
        // =====================================================
        vm.startBroadcast(ALICE_KEY);
        address[] memory owners = new address[](3);
        owners[0] = ALICE;
        owners[1] = BOB;
        owners[2] = CAROL;
        MultiSigWallet wallet = new MultiSigWallet(owners, 2);
        MockERC20 token = new MockERC20();
        token.mint(address(wallet), 1000 ether);
        vm.stopBroadcast();

        console.log("=== Step 1: deployed ===");
        console.log("MultiSigWallet:", address(wallet));
        console.log("MockERC20:", address(token));

        // =====================================================
        // Step 2: Alice 向钱包存入 5 ETH（触发 receive / Deposit）
        // =====================================================
        vm.startBroadcast(ALICE_KEY);
        (bool ok,) = address(wallet).call{value: 5 ether}("");
        require(ok, "deposit failed");
        vm.stopBroadcast();
        console.log("\n=== Step 2: deposited 5 ETH, wallet balance ===", address(wallet).balance);

        // =====================================================
        // Step 3: tx0 —— ETH 转账 1 ETH 给 Dave
        //   Alice 提交 + 确认 -> Bob 确认 -> Carol 执行（第 3 个 owner 执行）
        // =====================================================
        vm.startBroadcast(ALICE_KEY);
        wallet.submitTransaction(address(0), DAVE, 1 ether, "");
        vm.stopBroadcast();
        vm.startBroadcast(ALICE_KEY);
        wallet.confirmTransaction(0);
        vm.stopBroadcast();
        vm.startBroadcast(BOB_KEY);
        wallet.confirmTransaction(0);
        vm.stopBroadcast();
        vm.startBroadcast(CAROL_KEY);
        wallet.executeTransaction(0);
        vm.stopBroadcast();
        console.log("\n=== Step 3: tx0 (1 ETH -> Dave) executed ===");
        console.log("Dave ETH:", DAVE.balance);
        console.log("Wallet ETH:", address(wallet).balance);

        // =====================================================
        // Step 4: tx1 —— ERC20 转账 100 MTK 给 Dave
        //   Bob 提交 -> Alice 确认 -> Carol 确认 -> Bob 执行
        // =====================================================
        vm.startBroadcast(BOB_KEY);
        wallet.submitTransaction(address(token), DAVE, 100 ether, "");
        vm.stopBroadcast();
        vm.startBroadcast(ALICE_KEY);
        wallet.confirmTransaction(1);
        vm.stopBroadcast();
        vm.startBroadcast(CAROL_KEY);
        wallet.confirmTransaction(1);
        vm.stopBroadcast();
        vm.startBroadcast(BOB_KEY);
        wallet.executeTransaction(1);
        vm.stopBroadcast();
        console.log("\n=== Step 4: tx1 (100 MTK -> Dave) executed ===");
        console.log("Dave MTK:", token.balanceOf(DAVE));
        console.log("Wallet MTK:", token.balanceOf(address(wallet)));

        // =====================================================
        // Step 5: tx2 —— ETH 0.5 ETH 给 Dave，覆盖"撤销确认"路径
        //   Carol 提交 + 确认(1/2) -> Bob 确认(2/2) -> Bob 撤销(1/2)
        //   -> 此时不可执行 -> Alice 重新确认(2/2) -> Carol 执行
        // =====================================================
        vm.startBroadcast(CAROL_KEY);
        wallet.submitTransaction(address(0), DAVE, 0.5 ether, "");
        vm.stopBroadcast();
        vm.startBroadcast(CAROL_KEY);
        wallet.confirmTransaction(2);
        vm.stopBroadcast();

        // 1/2 确认时预检执行，应失败（不广播，只验证会 revert）
        {
            vm.prank(ALICE);
            (bool execOk, bytes memory ret) =
                address(wallet).call(abi.encodeCall(MultiSigWallet.executeTransaction, (2)));
            require(!execOk, "execute should fail with 1 confirmation");
            console.log("\n=== Step 5a: precheck (1/2 confirmations) revert reason ===");
            console.log(_reason(ret));
        }

        vm.startBroadcast(BOB_KEY);
        wallet.confirmTransaction(2);
        vm.stopBroadcast();
        vm.startBroadcast(BOB_KEY);
        wallet.revokeConfirmation(2);
        vm.stopBroadcast();
        console.log("=== Step 5b: Bob revoked, confirmations back to 1 ===");

        {
            vm.prank(ALICE);
            (bool execOk, bytes memory ret) =
                address(wallet).call(abi.encodeCall(MultiSigWallet.executeTransaction, (2)));
            require(!execOk, "execute should fail after revoke");
            console.log("=== Step 5c: precheck after revoke revert reason ===");
            console.log(_reason(ret));
        }

        vm.startBroadcast(ALICE_KEY);
        wallet.confirmTransaction(2);
        vm.stopBroadcast();
        vm.startBroadcast(CAROL_KEY);
        wallet.executeTransaction(2);
        vm.stopBroadcast();
        console.log("=== Step 5d: tx2 executed after re-confirm ===");
        console.log("Dave ETH:", DAVE.balance);
        console.log("Wallet ETH:", address(wallet).balance);

        // =====================================================
        // Step 6: 异常预检（只读模拟，不广播）
        // =====================================================
        // 6a. 非 owner Dave 提交交易 -> not owner
        {
            vm.prank(DAVE);
            (bool callOk, bytes memory ret) =
                address(wallet).call(abi.encodeCall(MultiSigWallet.submitTransaction, (address(0), DAVE, 0, bytes(""))));
            require(!callOk, "non-owner submit should fail");
            console.log("\n=== Step 6a: non-owner submit revert reason ===");
            console.log(_reason(ret));
        }
        // 6b. 重复执行 tx0 -> tx already executed
        {
            vm.prank(ALICE);
            (bool execOk, bytes memory ret) =
                address(wallet).call(abi.encodeCall(MultiSigWallet.executeTransaction, (0)));
            require(!execOk, "double execute should fail");
            console.log("=== Step 6b: double execute revert reason ===");
            console.log(_reason(ret));
        }
        // 6c. 执行后继续确认 tx0 -> tx already executed
        {
            vm.prank(CAROL);
            (bool confirmOk, bytes memory ret) =
                address(wallet).call(abi.encodeCall(MultiSigWallet.confirmTransaction, (0)));
            require(!confirmOk, "confirm after execute should fail");
            console.log("=== Step 6c: confirm executed tx revert reason ===");
            console.log(_reason(ret));
        }

        console.log("\n=== Simulation finished ===");
    }

    function _reason(bytes memory ret) internal pure returns (string memory) {
        if (ret.length < 68) return "no reason";
        bytes memory data = new bytes(ret.length - 4);
        for (uint256 i = 4; i < ret.length; i++) {
            data[i - 4] = ret[i];
        }
        return abi.decode(data, (string));
    }
}
