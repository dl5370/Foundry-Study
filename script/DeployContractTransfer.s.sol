// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import {Script} from "forge-std/Script.sol";
import {console} from "forge-std/console.sol";
import {FundSender, FundReceiver} from "../src/ContractTransfer.sol";
import {MockERC20} from "../src/MockERC20.sol";

/// @title DeployContractTransfer
/// @notice 部署 ContractTransfer 示例：MockERC20 + FundSender + FundReceiver
/// @dev 用法：
///   forge script script/DeployContractTransfer.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
///   部署完成后会把地址写入项目根目录的 .env.contracttransfer，供前端页面读取
contract DeployContractTransfer is Script {
    function run() public {
        uint256 deployerKey =
            vm.envOr("PRIVATE_KEY", uint256(0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80));

        vm.startBroadcast(deployerKey);

        // 1. 部署测试代币与两个转账合约
        MockERC20 token = new MockERC20();
        FundSender sender = new FundSender();
        FundReceiver receiver = new FundReceiver();

        // 2. 给 FundSender 准备资金：1000 MTK + 10 ETH
        token.mint(address(sender), 1000 ether);
        (bool ok,) = address(sender).call{value: 10 ether}("");
        require(ok, "fund sender failed");

        vm.stopBroadcast();

        // 3. 输出地址，供前端页面读取
        string memory envContent = string.concat(
            "CONTRACT_TRANSFER_TOKEN=",
            vm.toString(address(token)),
            "\nCONTRACT_TRANSFER_SENDER=",
            vm.toString(address(sender)),
            "\nCONTRACT_TRANSFER_RECEIVER=",
            vm.toString(address(receiver)),
            "\n"
        );
        vm.writeFile(".env.contracttransfer", envContent);

        console.log("\n========== ContractTransfer Deployment ==========");
        console.log("MockERC20:    ", address(token));
        console.log("FundSender:   ", address(sender));
        console.log("FundReceiver: ", address(receiver));
        console.log("FundSender funded: 10 ETH + 1000 MTK");
        console.log("Config written to .env.contracttransfer");
        console.log("=================================================\n");
    }
}
