# ContractTransfer 合约间转账示例 · 学习指南

> 本文档说明 `src/ContractTransfer.sol` 的设计、调用方式和每个阶段的验证方法，面向 Solidity 初学者，学习曲线从最简单的存入 ETH 开始，逐步递进到合约间调用、ERC20 授权划转和提现权限。

## 1. 本次新增/变更清单

| 文件 | 说明 |
| --- | --- |
| `src/ContractTransfer.sol` | 新增两个合约：`FundSender`（付款方）与 `FundReceiver`（收款方），演示 7 个阶段的转账操作 |
| `test/ContractTransfer.t.sol` | 新增自测，按阶段 1~8 排列，共 26 个用例（含 Fuzz） |
| `docs/ContractTransfer_UseCase.puml` | 用例图：谁可以调用哪些功能 |
| `docs/ContractTransfer_Swimlane.puml` | 泳道图：一次转账在各合约/地址之间的完整流转 |
| `docs/ContractTransfer_Flowchart.puml` | 程序流程图：关键函数内部的分支与 revert |
| `docs/ContractTransfer_Flow.puml` | 时序图：每个阶段的消息调用与事件 |
| `docs/ContractTransfer_Guide.md` | 本文档 |

没有修改已有的 `MultiSigWallet`、`MockERC20` 等文件，原有功能不受影响。

## 2. 两个合约的分工

```
        ┌──────────────┐      sendETH / depositTo      ┌──────────────┐
        │  FundSender  │ ────────────────────────────► │ FundReceiver │
        │  (有钱的合约) │      sendERC20 / approve ...  │  (收钱的合约) │
        └──────────────┘                               └──────────────┘
                                                               │
                                                               │ transfer / transferFrom
                                                               ▼
                                                        ┌──────────────┐
                                                        │  MockERC20   │
                                                        └──────────────┘
```

- `FundSender`：持有 ETH 和 ERC20，负责发起转账。对应真实开发里的“资金库 / 执行合约”。
- `FundReceiver`：接收 ETH 和 ERC20，按来源记账（`ethDeposits`、`tokenDeposits`），只有 `owner` 能提现。
- `MockERC20`：已有测试代币，用来演示 ERC20 的 `transfer` 和 `approve` + `transferFrom`。

## 3. 用例图

见 `docs/ContractTransfer_UseCase.puml`。

![用例图占位：PlantUML 渲染 ContractTransfer_UseCase.puml](ContractTransfer_UseCase.puml)

角色与权限：

| 角色 | 能做什么 |
| --- | --- |
| 普通用户 / EOA（Alice） | 调用 `depositETH()` 存入 ETH；调用 `depositERC20()`（先 `approve`）存入 ERC20；调用 `sendETH` / `sendERC20` / `depositERC20To` 发起转账；查询余额与记账 |
| Owner（部署 `FundReceiver` 的地址） | 调用 `withdrawETH()` / `withdrawERC20()` 提现；查询余额与记账 |
| FundSender 合约 | 作为调用方合约，调用 `sendETH`、`depositTo`、`sendERC20`、`depositERC20To` 向其他地址转账 |

## 4. 怎么调用：从部署到转账

### 4.1 部署顺序

1. 部署 `MockERC20`（测试代币）；
2. 部署 `FundSender`；
3. 部署 `FundReceiver`（部署者自动成为 `owner`）；
4. 给 `FundSender` 准备资金：通过 `receive()` 转入 ETH，调用 `token.mint(FundSender, amount)` 铸造 ERC20（测试里用 `vm.deal` 直接设置 ETH 余额）。

测试中的初始化在 `test/ContractTransfer.t.sol` 的 `setUp()`：

```solidity
sender = new FundSender();
vm.prank(owner);
receiver = new FundReceiver();   // owner = owner
token = new MockERC20();
vm.deal(address(sender), 10 ether);
token.mint(address(sender), 1000 ether);
```

### 4.2 各阶段的调用方式

下面每个阶段都能在 `test/ContractTransfer.t.sol` 找到对应的测试函数，可以直接对照代码阅读。

#### 阶段 1：EOA → 合约（`payable` + `msg.value`）

调用：

```solidity
vm.prank(alice);
receiver.depositETH{value: 2 ether}();
```

发生的事：

- `msg.value = 2 ether`，`msg.sender = alice`；
- `receiver` 检查 `msg.value > 0`，然后 `ethDeposits[alice] += 2 ether`、`totalETHReceived += 2 ether`，发出 `Received(alice, 2 ether)`。

对应测试：`testStage1_EOADepositETH`、`testStage1_RevertZeroValue`。

#### 阶段 2：合约 → EOA / 任意地址（`call`）

调用：

```solidity
sender.sendETH(payable(alice), 2 ether);
```

发生的事：

- `sender` 先检查自身 ETH 余额；
- `(bool ok, ) = to.call{value: amount}("");` 把 ETH 发出去；
- `ok == false` 时 `revert "ETH transfer failed"`（例如目标合约没有 `receive`/`fallback`）；
- 成功后发出 `ETHSent(to, amount)`，返回 `true`。

对应测试：`testStage2_SendETHToEOA`、`testStage2_RevertInsufficientETH`、`testStage2_RevertSendETHToRejectingContract`。

#### 阶段 3：合约 → 合约（调用对方的 `payable` 函数）

调用：

```solidity
sender.depositTo(receiver, 3 ether);
```

发生的事：

- `FundSender` 调用 `receiver.depositETH{value: 3 ether}()`；
- 在 `FundReceiver` 里，`msg.sender` 是 **FundSender 的地址**（不是 Alice），所以 `ethDeposits[address(sender)] += 3 ether`；
- 任何一方 revert，整笔交易都会回滚。

对应测试：`testStage3_ContractDepositToContract`、`testStage3_MultipleTransfersAccumulate`、`testStage3_RevertDepositToInsufficientETH`。

#### 阶段 4：裸转账（触发 `receive()`）

调用：

```solidity
sender.sendETH(payable(address(receiver)), 1 ether);
```

发生的事：

- `call{value: 1 ether}("")` 不携带任何 calldata，因此进入 `FundReceiver.receive()`；
- `receive()` 同样调用 `_record(msg.sender, msg.value)`，发出 `Received` 事件。

对应测试：`testStage4_SendETHTriggersReceive`。

#### 阶段 5：ERC20 `transfer`

调用：

```solidity
sender.sendERC20(token, address(receiver), 100 ether);
```

发生的事：

- 先检查 `token.balanceOf(sender) >= amount`；
- 调用 `token.transfer(receiver, amount)`，按 ERC20 规范检查返回值 `ok`；
- `MockERC20` 里更新双方 `balanceOf` 并发出 `Transfer` 事件；
- `FundSender` 发出 `ERC20Sent(token, receiver, amount)`。

对应测试：`testStage5_SendERC20ToContract`、`testStage5_SendERC20ToEOA`、`testStage5_RevertInsufficientToken`。

#### 阶段 6：ERC20 `approve` + `transferFrom`

调用：

```solidity
sender.depositERC20To(receiver, token, 100 ether);
```

发生的事：

1. `FundSender` 调用 `token.approve(receiver, amount)`，设置授权额度；
2. `FundSender` 调用 `receiver.depositERC20(token, amount)`；
3. `FundReceiver` 调用 `token.transferFrom(sender, receiver, amount)`；
4. `MockERC20` 检查 `balanceOf[sender] >= amount` 且 `allowance[sender][receiver] >= amount`，扣减额度并更新余额；
5. `FundReceiver` 记录 `tokenDeposits[token][sender] += amount`，发出 `TokenReceived`。

缺少 `approve` 时，`transferFrom` 会以 `"not allowed"` revert。EOA 也可以自己先 `approve` 再调用 `depositERC20`。

对应测试：`testStage6_DepositERC20WithApproveAndTransferFrom`、`testStage6_EOADepositERC20`、`testStage6_RevertWithoutApprove`、`testStage6_RevertZeroAmount`。

#### 阶段 7：提现与权限

调用：

```solidity
vm.prank(owner);
receiver.withdrawETH(payable(alice), 1.5 ether);

vm.prank(owner);
receiver.withdrawERC20(token, alice, 20 ether);
```

发生的事：

- `onlyOwner` 修饰器：`msg.sender != owner` 时 `revert "not owner"`；
- ETH 提现同样使用 `call` 并检查返回值；余额不足 `revert "insufficient ETH"`；
- ERC20 提现检查 `token.transfer` 返回值；token 不足时由 `MockERC20` revert `"insufficient balance"`。

对应测试：`testStage7_WithdrawETHByOwner`、`testStage7_RevertWithdrawETHNotOwner`、`testStage7_RevertWithdrawETHInsufficient`、`testStage7_WithdrawERC20ByOwner`、`testStage7_RevertWithdrawERC20NotOwner`、`testStage7_RevertWithdrawERC20Insufficient`。

#### 阶段 8：Fuzz 随机金额

`testFuzz_*` 用任意 `uint256` 金额调用上面的接口，配合 `bound()` 限制在合法范围内，验证记账和余额守恒。对应测试：`testFuzz_SendETH`、`testFuzz_DepositTo`、`testFuzz_SendERC20`、`testFuzz_DepositERC20To`。

### 4.3 时序图（每个阶段的调用与事件）

见 `docs/ContractTransfer_Flow.puml`。

### 4.4 泳道图（一次转账在各参与方之间的流转）

见 `docs/ContractTransfer_Swimlane.puml`。泳道按参与方划分：`Alice`、`FundSender`、`FundReceiver`、`MockERC20`，从 Alice 发起请求开始，到事件与余额校验结束。

### 4.5 程序流程图（函数内部逻辑与 revert）

见 `docs/ContractTransfer_Flowchart.puml`，包含：

- `FundSender.sendETH`：余额检查 → `call` → 失败处理 → emit；
- `FundReceiver.depositERC20`：金额检查 → `transferFrom` → 记账 → emit；
- `FundReceiver.withdrawETH`：owner 检查 → 余额检查 → `call` → 失败处理 → emit。

### 4.6 函数速查表

| 函数 | 调用方 | 输入 | 输出/效果 | 失败条件 |
| --- | --- | --- | --- | --- |
| `FundReceiver.depositETH` | 任意地址 | `msg.value` | 记账 + `Received` 事件 | `msg.value == 0` |
| `FundReceiver.receive` | 任意地址裸转账 | `msg.value` | 记账 + `Received` 事件 | — |
| `FundSender.sendETH` | 任意地址 | `to, amount` | 转出 ETH + `ETHSent` | 余额不足、目标拒收 |
| `FundSender.depositTo` | 任意地址 | `receiver, amount` | 调用 `depositETH` + `ETHSent` | 余额不足 |
| `FundSender.sendERC20` | 任意地址 | `token, to, amount` | `transfer` + `ERC20Sent` | token 不足 |
| `FundSender.depositERC20To` | 任意地址 | `receiver, token, amount` | `approve` + `depositERC20` | token 不足、授权失败 |
| `FundReceiver.depositERC20` | 任意地址（需先 approve） | `token, amount` | `transferFrom` + 记账 | amount 为 0、授权/余额不足 |
| `FundReceiver.withdrawETH` | 仅 owner | `to, amount` | 转出 ETH + `Withdrawn` | 非 owner、余额不足 |
| `FundReceiver.withdrawERC20` | 仅 owner | `token, to, amount` | `transfer` + `TokenWithdrawn` | 非 owner、token 不足 |

## 5. 自测怎么跑

```bash
# 只跑本合约的测试（含 fuzz）
forge test --match-contract ContractTransferTest -vv

# 跑全部测试
forge test -vv

# 格式检查（CI 也会跑）
forge fmt --check
```

测试按阶段命名，输出时可以直接看出当前学到哪一步：

- `testStage1_*` ~ `testStage7_*`：每个阶段的正常路径 + 失败路径；
- `testFuzz_*`：随机金额的不变量验证。

## 6. 如何渲染 PlantUML 图

用 VS Code 的 PlantUML 插件预览 `.puml` 文件，或命令行：

```bash
plantuml -tsvg docs/ContractTransfer_UseCase.puml
plantuml -tsvg docs/ContractTransfer_Swimlane.puml
plantuml -tsvg docs/ContractTransfer_Flowchart.puml
plantuml -tsvg docs/ContractTransfer_Flow.puml
```

## 7. 学习建议（逐步）

1. 先只看阶段 1 的函数和 `testStage1_*`，理解 `payable`、`msg.value`、`msg.sender`；
2. 再看阶段 2，理解 `call{value: x}("")` 和为什么必须检查返回值；
3. 接着看阶段 3、4，区分“调用 payable 函数”和“裸转账触发 receive”这两条路径；
4. 然后看阶段 5、6，对比 `transfer` 与 `approve + transferFrom` 的差异；
5. 最后看阶段 7、8，理解权限控制、失败回滚和 fuzz 测试。
