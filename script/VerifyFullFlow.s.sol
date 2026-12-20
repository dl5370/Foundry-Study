// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import {Script} from "forge-std/Script.sol";
import {console} from "forge-std/console.sol";
import {MultiSigWallet} from "../src/MultiSigWallet.sol";
import {MockERC20} from "../src/MockERC20.sol";

/// @notice 只读校验脚本：从真实 RPC 读取链上状态并逐项断言
/// 运行: SIM_WALLET=0x.. SIM_TOKEN=0x.. forge script script/VerifyFullFlow.s.sol --rpc-url http://127.0.0.1:8547
contract VerifyFullFlow is Script {
    address constant ALICE = 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266;
    address constant BOB = 0x70997970C51812dc3A010C7d01b50e0d17dc79C8;
    address constant CAROL = 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC;
    address constant DAVE = 0x90F79bf6EB2c4f870365E785982E1f101E93b906;

    function run() public {
        MultiSigWallet wallet = MultiSigWallet(payable(vm.envAddress("SIM_WALLET")));
        MockERC20 token = MockERC20(vm.envAddress("SIM_TOKEN"));

        // 配置检查
        require(wallet.required() == 2, "required != 2");
        require(wallet.getOwners().length == 3, "owners length != 3");
        require(wallet.owners(0) == ALICE && wallet.owners(1) == BOB && wallet.owners(2) == CAROL, "owners mismatch");
        require(wallet.isOwner(DAVE) == false, "Dave must not be owner");

        // 交易数量与逐笔状态
        require(wallet.getTransactionCount() == 3, "tx count != 3");
        {
            (address tkn, address to, uint256 value,, bool executed, uint256 numConf) = wallet.getTransaction(0);
            require(tkn == address(0) && to == DAVE && value == 1 ether, "tx0 fields wrong");
            require(executed && numConf == 2, "tx0 status wrong");
            require(wallet.getConfirmations(0).length == 2, "tx0 confirmations list wrong");
            require(
                wallet.confirmations(0, ALICE) && wallet.confirmations(0, BOB) && !wallet.confirmations(0, CAROL),
                "tx0 confirmers wrong"
            );
        }
        {
            (address tkn, address to, uint256 value,, bool executed, uint256 numConf) = wallet.getTransaction(1);
            require(tkn == address(token) && to == DAVE && value == 100 ether, "tx1 fields wrong");
            require(executed && numConf == 2, "tx1 status wrong");
            require(
                wallet.confirmations(1, ALICE) && wallet.confirmations(1, CAROL) && !wallet.confirmations(1, BOB),
                "tx1 confirmers wrong"
            );
        }
        {
            (address tkn, address to, uint256 value,, bool executed, uint256 numConf) = wallet.getTransaction(2);
            require(tkn == address(0) && to == DAVE && value == 0.5 ether, "tx2 fields wrong");
            require(executed && numConf == 2, "tx2 status wrong");
            require(
                wallet.confirmations(2, ALICE) && wallet.confirmations(2, CAROL) && !wallet.confirmations(2, BOB),
                "tx2 confirmers wrong (Bob revoked)"
            );
        }
        require(
            !wallet.isTransactionReady(0) && !wallet.isTransactionReady(1) && !wallet.isTransactionReady(2),
            "executed tx still ready"
        );

        // 资金守恒检查
        require(address(wallet).balance == 3.5 ether, "wallet ETH != 3.5");
        // Dave 是 Anvil 默认账户 #3，初始余额 10000 ETH，净流入 1.5 ETH
        require(DAVE.balance == 10_000 ether + 1.5 ether, "Dave ETH != 10001.5");
        require(token.balanceOf(address(wallet)) == 900 ether, "wallet MTK != 900");
        require(token.balanceOf(DAVE) == 100 ether, "Dave MTK != 100");
        require(token.totalSupply() == 1000 ether, "totalSupply != 1000");

        console.log("=== ON-CHAIN VERIFICATION ===");
        console.log("wallet ETH:", address(wallet).balance);
        console.log("Dave ETH delta:", DAVE.balance - 10_000 ether);
        console.log("wallet MTK:", token.balanceOf(address(wallet)));
        console.log("Dave MTK:", token.balanceOf(DAVE));
        console.log("tx count:", wallet.getTransactionCount());
        console.log("ALL ON-CHAIN ASSERTIONS PASSED");
    }
}
