// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import {MockERC20} from "../src/MockERC20.sol";

// 前端集成测试需要不同精度的真实链上元数据，避免只验证格式化函数。
contract SixDecimalToken is MockERC20 {
    constructor() {
        symbol = "SIX";
        decimals = 6;
    }
}
