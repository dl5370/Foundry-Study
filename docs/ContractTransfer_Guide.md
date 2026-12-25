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
| `script/DeployContractTransfer.s.sol` | 部署脚本：部署三个合约、给 FundSender 注资、写入 `.env.contracttransfer` |
| `deploy-contract-transfer.sh` | 一键自动部署脚本：启动 Anvil、部署合约、启动静态前端、保存部署记录、运行前端自动化验证；支持 `--ci` / `--persist-state` / `--reuse` / `--stop` |
| `.github/workflows/foundry.yml` | 新增 `contract-transfer` job：在 GitHub Actions 中启动 Anvil、自动部署并运行前端端到端验证，上传部署记录 artifact |
| `Makefile` | 新增 `make deploy-contract-transfer` 目标 |
| `docs/ContractTransfer_Web3.html` | 交互式前端：结合 MetaMask 逐阶段发起转账，实时展示链上状态；含“账户角色”提示、“本地测试账户”卡片、每 3 秒自动检测新区块同步小狐狸外部操作、每个交易按钮点击前的操作确认框（说明调用/资金流向/预期结果，可选确认或取消）、最近一次变化面板，以及记录每个操作时间点的全局余额变化折线图 |
| `docs/images/contract-transfer/` | 实操截图补充材料：从空白 MetaMask 到导入 owner 账户、连接页面、执行阶段 1 确认交易的完整截图（见 5.10 节） |
| `verify/frontend/verify_web3_page.cjs` | 独立前端验证脚本：不安装 MetaMask、不导入业务合约源码，用 mock `window.ethereum` 跑完页面全部流程 |
| `foundry.toml` | 增加 `fs_permissions`，允许部署脚本写入 `.env.contracttransfer` |
| `.gitignore` | 忽略本地生成的 `.env.contracttransfer`、`.contract-transfer/`、`deployments/contract-transfer/` |
| `docs/ContractTransfer_NextSteps.md` | 下一步学习与改造路线图（独立文档，后端优先、细分关卡、含 AI 辅助防“假懂”约定）：后端与合约集成（ABI 绑定、索引器、查询 API、交易提交、联调矩阵）、安全加固、测试进阶、Sepolia 部署、最小前端与求职准备 |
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

## 5. 交互式前端（MetaMask）与部署脚本

除了 `forge test`，还可以用浏览器 + MetaMask（小狐狸）手动走一遍阶段 1~7，直观看到每笔交易前后余额和记账的变化。

### 5.1 文件与技术选型

- `script/DeployContractTransfer.s.sol`：一键部署 `MockERC20`、`FundSender`、`FundReceiver`，给 `FundSender` 铸造 1000 MTK 并转入 10 ETH，然后把三个地址写入项目根目录的 `.env.contracttransfer`。
- `docs/ContractTransfer_Web3.html`：单文件前端，使用原生 HTML/CSS/JavaScript + ethers.js v5（CDN UMD，与 `MultiSigWallet_Web3.html` 保持一致），无构建工具、无框架，AI 和初学者都容易阅读和修改。
- 前端每个“前后端交互调用点”都写有完整注释和参数说明：
  - ABI 中每个函数条目注明参数含义、返回值和可能的 revert；
  - `ensureLocalNetwork` / `connectWallet` 注明 `window.ethereum.request` 的方法名与 params；
  - `refreshState` 逐个列出 view 调用与对应的状态面板字段；
  - `sendTx` 说明 `label` 和 `buildTx` 两个参数及完整流程；
  - 每个 `stage*` 函数注明调用的合约函数、输入框 ID、金额单位转换和失败条件。

### 5.2 启动步骤

推荐直接使用一键脚本（自动启动 Anvil、部署合约、启动静态服务、保存部署记录并运行验证）：

```bash
./deploy-contract-transfer.sh
# 或：make deploy-contract-transfer
```

脚本结束后打开 `http://127.0.0.1:8080/docs/ContractTransfer_Web3.html`；停止服务用 `./deploy-contract-transfer.sh --stop`。详见 5.7 节。

也可以手动分步执行：

```bash
# 1. 启动本地链（Anvil，默认 RPC http://127.0.0.1:8545，Chain ID 31337）
anvil --host 127.0.0.1 --port 8545

# 2. 部署 ContractTransfer 三个合约并生成 .env.contracttransfer
forge script script/DeployContractTransfer.s.sol --rpc-url http://127.0.0.1:8545 --broadcast

# 3. 在项目根目录启动静态服务器（页面通过 fetch('../.env.contracttransfer') 读配置）
python3 -m http.server 8080 --bind 127.0.0.1

# 4. 浏览器打开
#    http://localhost:8080/docs/ContractTransfer_Web3.html
```

> 注意：页面必须通过 HTTP 服务从**项目根目录**访问，直接双击 HTML 用 `file://` 打开会因 `fetch` 限制读不到 `.env.contracttransfer`。

部署脚本默认使用 Anvil 第 0 个测试账户的私钥（`PRIVATE_KEY` 环境变量可覆盖），所以：

- `FundReceiver.owner()` = 部署账户；
- 页面“链上状态”里的 owner 应与 MetaMask 当前账户一致，才能执行阶段 7 的提现。

### 5.3 页面怎么用

1. 页面加载后会自动 `fetch('../.env.contracttransfer')` 读取三个合约地址；读取失败也可以手动填写并点击“应用并刷新”。
2. 点击“连接 MetaMask”：
   - 自动检查/切换网络到 Chain ID 31337（不存在时调用 `wallet_addEthereumChain` 添加 `http://127.0.0.1:8545`）；
   - 请求账户授权，得到 `signer`；
   - 把当前账户自动回填到阶段 2 / 5 / 7 和 mint 的接收地址输入框。
3. 按卡片顺序依次点击按钮（阶段 1~7 + 测试代币工具），每次交易都会：
   - 弹出 MetaMask 确认框；
   - 在“操作日志”里显示交易哈希、区块号、gasUsed；
   - 自动刷新“链上状态”面板（合约余额、`ethDeposits`、`tokenDeposits`、`totalETHReceived`、授权额度等）。
4. 未连接 MetaMask 时页面仍可用只读 RPC 查看链上状态。
5. 「MetaMask 钱包」卡片底部的「账户角色」提示会在连接后自动判断（`updateOwnerHint`，依据链上 `FundReceiver.owner()` 与当前账户）：
   - 当前账户是 owner：绿色提示可以执行阶段 7 提现；
   - 当前账户不是 owner：黄色提示阶段 1~6 可用、阶段 7 需要切换 owner 账户；
   - 当前账户 ETH 为 0：追加提示无法支付 gas，需要先转入测试 ETH。
6. 「🧪 本地测试账户」卡片列出 Anvil 默认账户 #0~#2 的公开地址与角色（#0 部署者 / owner、#1 非 owner、#2 MultiSig 示例 Carol），**不包含任何私钥**；导入私钥的方法和对应私钥见 5.5 节。
7. **自动刷新**：页面每 3 秒检查一次最新区块号（`startAutoRefresh` → `scheduleAutoRefresh` → `handleNewBlock`）。你在小狐狸里直接点“发送”、调用合约后，交易上链产生新区块，页面会自动调用 `refreshState()` 更新余额与状态面板，并在日志里写出 `🔔 检测到 MetaMask/外部交易 ...`（包含交易哈希、双方地址、金额和区块号）。切换账户/网络则分别由 `accountsChanged` / `chainChanged` 事件处理。
8. **操作确认框**：点击阶段 1~7、阶段 6 子步骤或 mint 等交易按钮时，先弹出确认框（`buildActionPreview` → `showConfirm` → `#confirmMask`），说明将调用的合约方法与参数、资金/权限流向、执行后的预期结果；底部提供「确认」和「取消」两个按钮（`modalChoice(true/false)`）。点「取消」不会发起任何交易并记录「已取消」；点「确认」后才会继续进入小狐狸签名弹窗。
9. **最近一次变化面板**（`#changeBox`，由 `renderChangeSummary` 更新）：每次 `refreshState` 对比刷新前后的面板文本，列出发生变化的字段，例如 `你的账户 ETH：9939.20 ETH → 9939.30 ETH（+0.1 ETH）`，同时在日志输出 `📊 本次变化：...`。
10. **全局余额变化折线图**（`#chartBox` / `#chartLegend` / `#chartOps`）：
    - `recordHistory()` 在每次状态刷新时记录一个数据点（时间、区块号、操作名称、账户/合约的 ETH 与 MTK 余额），最多保留 200 个点，并写入浏览器 `localStorage`（键 `contractTransferHistory_v1`，含 Chain ID 校验）；
    - 支持在「查看指标」下拉框中切换：合约 ETH（FundSender / FundReceiver）、你的账户 ETH、MTK 余额（三个地址）；
    - 图中每个点标注 `#序号`，随时间线表格列出序号、时间、区块和操作（如 `阶段2 sendETH`、`外部交易 0x…`），鼠标悬停在点上可看详细数值；
    - 「清空图表记录」按钮调用 `clearHistory()` 清空历史与本地缓存；
    - 配色使用已验证的深色三系列调色板（`#338ced` / `#e76624` / `#00a888`，深色底 `#191919`），带图例、末端数值标签与中性色文字。

### 5.4 页面与合约的调用对照

| 页面卡片 | 按钮 | 前端调用 | 对应合约函数与参数 |
| --- | --- | --- | --- |
| 阶段 1 | depositETH | `receiverContract(s).depositETH({ value: amount })` | `FundReceiver.depositETH()`，`msg.value = s1Amount` |
| 阶段 2 | sendETH | `senderContract(s).sendETH(to, amount)` | `FundSender.sendETH(s2To, s2Amount)` |
| 阶段 3 | depositTo | `senderContract(s).depositTo(config.receiver, amount)` | `FundSender.depositTo(FundReceiver, s3Amount)` |
| 阶段 4 | sendETH → receiver | `senderContract(s).sendETH(config.receiver, amount)` | `FundSender.sendETH(FundReceiver, s4Amount)`（空 calldata 触发 `receive()`） |
| 阶段 5 | sendERC20 | `senderContract(s).sendERC20(config.token, to, amount)` | `FundSender.sendERC20(MockERC20, s5To, s5Amount)` |
| 阶段 6 | 合约 depositERC20To | `senderContract(s).depositERC20To(config.receiver, config.token, amount)` | `FundSender.depositERC20To(FundReceiver, MockERC20, s6Amount)` |
| 阶段 6 | EOA approve | `tokenContract(s).approve(config.receiver, amount)` | `MockERC20.approve(FundReceiver, s6Amount)` |
| 阶段 6 | EOA depositERC20 | `receiverContract(s).depositERC20(config.token, amount)` | `FundReceiver.depositERC20(MockERC20, s6Amount)` |
| 阶段 7 | withdrawETH | `receiverContract(s).withdrawETH(to, amount)` | `FundReceiver.withdrawETH(s7To, s7EthAmount)` |
| 阶段 7 | withdrawERC20 | `receiverContract(s).withdrawERC20(config.token, to, amount)` | `FundReceiver.withdrawERC20(MockERC20, s7To, s7TokenAmount)` |
| 测试代币工具 | mint | `tokenContract(s).mint(to, amount)` | `MockERC20.mint(mintTo, mintAmount)` |

### 5.5 本地开发账户（MetaMask 相关提示）

- MetaMask 的登录密码只用于本地加密解锁，忘记密码只能用助记词重置钱包；如果密码和助记词都丢失，旧钱包无法找回。
- 本地开发可以直接在 MetaMask 里“导入账户”使用 Anvil 的公开测试私钥（例如第 0 个账户 `0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80`），这是测试链专用账户，不要用于存放真实资产。
- 导入后请把 MetaMask 网络切到 `http://127.0.0.1:8545`（Chain ID 31337），页面会自动完成切换。
- **其他钱包插件**：当前项目只需要 MetaMask。页面使用的是标准 `window.ethereum`（EIP-1193）注入接口，Rabby、Coinbase Wallet、OKX Wallet、Trust Wallet、Phantom 等 EVM 插件大多也遵循同一标准，换插件基本是“连接、切网络、签名”同样的流程，不需要专门学。要试别的插件时，请放到**另一个浏览器 Profile** 里安装，避免多个插件同时注入 `window.ethereum` 互相抢；只从官网或浏览器商店官方入口安装，学习阶段只用测试钱包和测试币，不要把有真实资产的钱包助记词导入任何插件。WalletConnect（连接手机钱包的协议）、Ledger/Trezor（硬件钱包）、Safe（多签钱包）不是浏览器插件，后期按需再了解。

### 5.6 无 MetaMask 的自动化验证（verify/frontend/verify_web3_page.cjs）

即使不安装、不登录 MetaMask，也可以用独立脚本验证前端页面。脚本与业务合约代码解耦：不 `import`/`require` 任何 `src/*.sol` 或测试合约，只做三件事：

1. 读取 `docs/ContractTransfer_Web3.html` 与 `.env.contracttransfer`；
2. 读取 `out/` 下的编译产物 ABI 做静态比对；
3. 通过 JSON-RPC 与本地 Anvil（`http://127.0.0.1:8545`）交互。

验证范围：

- **静态检查**：内联脚本语法、所有 `onclick` 绑定函数存在、所有 `getElementById` 的 id 存在、页面 ABI 与编译产物 ABI 的名称/参数/可变性一致、ethers CDN 已引入；
- **只读流程**：自动读取配置、网络徽标为 `本地链 31337`、`refreshState` 填充状态面板并与链上数据一致；
- **连接流程（mock `window.ethereum`）**：未连接时提示、`wallet_switchEthereumChain` 切链、4902 时 `wallet_addEthereumChain`、连接后回填输入框；
- **阶段 1~7 + mint 全流程**：真实发交易到 Anvil，用独立 provider 断言余额、记账、授权额度等链上状态；
- **失败路径**：0 金额、非法地址、余额不足、未 approve、非 owner、提现余额不足；
- **自动刷新（F）**：在页面之外用 Anvil #0 私钥直接发一笔交易（模拟在小狐狸里点“发送”），验证页面自动发现新区块、刷新余额并把外部交易写入日志；
- **变化明细与折线图（G）**：验证全局折线图已生成 SVG 折线与数据点、显示系列图例、时间线标记了执行过的操作，最近一次变化面板显示余额前后对比；另外验证点击操作按钮先弹出确认框、内容包含资金流向与预期结果，点「取消」不发送交易。

用法（前置条件：Anvil 运行在 8545、已执行部署脚本、已执行 `forge build`）：

```bash
# 首次需要准备 ethers v5（脚本通过 ETHERS_PATH 或 /tmp/ethers-verify 查找）
mkdir -p /tmp/ethers-verify && cd /tmp/ethers-verify && npm init -y && npm install ethers@5
# 或：ETHERS_PATH=/path/to/node_modules/ethers node verify/frontend/verify_web3_page.cjs

# 在项目根目录运行
node verify/frontend/verify_web3_page.cjs
```

所有断言基于差值（相对运行前状态），因此脚本可以**重复执行**，无需每次重启 Anvil 或重新部署；当前共 91 项检查（含自动刷新、确认框、变化面板与折线图）。

### 5.7 一键自动部署脚本与 GitHub Actions

**部署机制说明**

- **合约**：`script/DeployContractTransfer.s.sol` 通过 `forge script ... --broadcast` 部署到本地 Anvil（`http://127.0.0.1:8545`，Chain ID 31337），并把三个地址写入 `.env.contracttransfer`。Anvil 默认是内存链，进程停止后链上状态和合约地址即失效。
- **前端**：`docs/ContractTransfer_Web3.html` 是单文件静态页面（ethers.js v5 走 CDN），不经过构建；由 `python3 -m http.server 8080` 以仓库根目录为 HTTP 根提供访问，页面运行时 `fetch('../.env.contracttransfer')` 读取合约地址。
- **一键脚本** `deploy-contract-transfer.sh` 把上述步骤串起来，并额外完成部署记录保存和前端自动化验证。

**脚本用法**

```bash
./deploy-contract-transfer.sh                 # 一键本地部署，服务保持运行
./deploy-contract-transfer.sh --ci            # CI 模式：结束后自动停止本次启动的 Anvil 与静态服务器
./deploy-contract-transfer.sh --stop          # 停止本脚本启动的 Anvil 与静态服务器
./deploy-contract-transfer.sh --fresh         # 停止旧进程后启动全新 Anvil（清空链上状态）
./deploy-contract-transfer.sh --persist-state # 退出时把链状态保存到 .contract-transfer/anvil-state.json，下次启动自动加载
./deploy-contract-transfer.sh --persist-state --reuse  # 加载已保存状态并复用同一批合约地址（跳过重复部署）
./deploy-contract-transfer.sh --no-serve      # 只部署 + 验证，不启动静态服务器
./deploy-contract-transfer.sh --no-verify     # 跳过 verify/frontend/verify_web3_page.cjs
```

脚本产生的文件（均已加入 `.gitignore`）：

| 路径 | 说明 |
| --- | --- |
| `.env.contracttransfer` | 三个合约地址，前端读取 |
| `.contract-transfer/` | 运行期文件：`anvil.pid`、`web.pid`、`anvil-state.json`、`deploy.log`、`verify.log` 等 |
| `deployments/contract-transfer/local/latest.json` | 最近一次部署记录（网络、Chain ID、RPC、部署者、区块号、合约地址、前端 URL） |
| `deployments/contract-transfer/local/history/<时间戳>.json` | 历史部署记录 |

**持久化边界**

- **本地链状态持久化**：使用 `--persist-state` 后，Anvil 退出时会把链状态写盘，下次启动加载；配合 `--reuse` 可以保持同一批合约地址和已有余额/记账。这解决的是“重启 Anvil 后地址失效”的问题。
- **GitHub Actions 无法持久化链上状态**：Actions 的 runner 是一次性的，job 结束后 Anvil 进程和链状态都会销毁，所以不存在“把本地链部署持久化到 Actions 里”的方案。Actions 里做的是**流程自动化与验证**：启动 Anvil → 部署 → 启动静态服务 → 跑前端端到端验证（当前 91 项）→ 上传部署记录 artifact（保留 30 天，仅作审计记录，其中的地址在 job 结束后不可用）。
- 如果需要**真正持久存在的链上部署**，需要把部署目标换成公共测试网（如 Sepolia，部署私钥放在 GitHub Secrets），并把前端页面的 `RPC_URL` 与配置读取方式改成对应网络；如果只是想在 Actions 里跨 job 恢复本地链，可以缓存/上传 `.contract-transfer/anvil-state.json`，再用 `anvil --load-state` 加载——但链仍只在 job 运行期间可访问。

**GitHub Actions 集成**

`.github/workflows/foundry.yml` 新增 `contract-transfer` job（依赖 `test` job 通过）：

1. 安装 Foundry 与 Node.js 20；
2. `npm install --prefix /tmp/ethers-verify ethers@5`，供 `verify_web3_page.cjs` 使用；
3. 执行 `./deploy-contract-transfer.sh --ci`：启动 Anvil、部署合约、启动静态服务器、运行前端验证（当前 91 项）、结束后自动清理进程；
4. 上传 `deployments/contract-transfer/local/latest.json` 与 `.env.contracttransfer` 为 artifact `contract-transfer-deployment`（`if: always()`，保留 30 天）。

**本地自测结果**

- `./deploy-contract-transfer.sh --ci`：部署成功，前端验证通过，退出后 8545/8080 端口已释放；
- `./deploy-contract-transfer.sh`：本地常驻模式，页面与配置 URL 均返回 200，验证通过，`--stop` 后端口释放；
- `./deploy-contract-transfer.sh --persist-state` → `--stop` → `--persist-state --reuse`：加载 `.contract-transfer/anvil-state.json` 后三个地址保持完全一致，跳过重复部署，验证通过；
- 新增“账户角色提示 / 本地测试账户卡片 / 区块自动刷新”后，单独执行 `node verify/frontend/verify_web3_page.cjs`：84 项全部通过；继续加入“操作确认框 / 最近一次变化面板 / 全局折线图”后复跑：91 项全部通过。

### 5.8 数据存在哪里 & 小狐狸如何与合约交互

**1）数据存在哪里**

- **链上（权威数据）**：合约的存储变量和账户余额都在 Anvil 节点里，例如 `FundReceiver.owner`、`ethDeposits`、`tokenDeposits`、`totalETHReceived`，`MockERC20.balanceOf` / `allowance`，以及每个地址的 ETH 余额。每笔交易执行后由 EVM 修改，打包进区块；页面刷新后读到的永远是这份数据。
- **前端本地（缓存 / 临时值）**：
  - `config`（三个合约地址）来自本地文件 `.env.contracttransfer`，由静态服务器提供，不是链上数据；
  - `account`、`provider`、`signer`、`readProvider` 是浏览器内存里的连接对象，刷新页面就重建；
  - 状态面板（`stOwner`、`accountEth` 等 DOM 文本）只是最近一次从链上读到的**快照**，不是数据源；
  - `lastSeenBlock` 等自动刷新变量也只存在页面内存里。
  - 小狐狸自己本地保存账户列表、加密后的私钥、网络配置，但它**不保存**合约状态。
- 判断标准：重启 Anvil 后（不带 `--persist-state`）合约状态会回到初始，这说明数据在链上而不是前端；带 `--persist-state` 时状态保存到 `.contract-transfer/anvil-state.json`，下次启动恢复。

**2）小狐狸如何与合约交互（方向不要理解反）**

- 合约**不会**主动调用小狐狸：小狐狸是浏览器插件（链下），合约代码只在 EVM 节点里执行，二者没有直接通信通道。所谓“合约给小狐狸转钱”，实际只是合约修改账本把 ETH 记到某个地址名下，MetaMask 只是显示了该地址的余额。
- 正确方向是**用户通过小狐狸发起交易，节点执行合约**：
  1. 前端用 ethers 构造交易（例如 `to = FundReceiver`，`data = withdrawETH(地址, 金额)`），调用 `window.ethereum.request({ method: 'eth_sendTransaction', params: [...] })`；
  2. 小狐狸弹窗让用户确认，确认后用用户私钥在本地**签名**（私钥不会离开小狐狸）；
  3. 小狐狸把签名后的交易广播给 RPC 节点（Anvil）；节点验证签名、执行合约代码、修改状态、出块；
  4. 前端通过只读 RPC 查询最新状态（`eth_call` / `eth_getBalance` 等），更新页面面板。
- 合约之间的调用（如 `FundSender` 内部调用 `FundReceiver.depositETH`）是 EVM 在一次交易执行中的内部调用，与小狐狸无关；只读查询（view 函数）也不经过小狐狸，页面直接用 `readProvider` 请求 Anvil。
- 因此“小狐狸调用合约”准确说是：**小狐狸代表用户对一笔指向合约地址的交易签名，然后由节点执行这份合约代码**。你在小狐狸里直接点“发送”时，也是同一流程，只是交易由小狐狸自己构造而不是页面构造；交易上链后页面通过自动刷新同步显示。

### 5.9 实操示例：阶段 1 depositETH 的资金流向与含义

下面记录一次真实操作（本地 Anvil + 浏览器页面 + MetaMask 导入的 owner 账户）：

- 操作：在页面「阶段 1」卡片保持默认金额 `0.1`（ETH），点击 `depositETH` 按钮，在小狐狸弹窗中确认。
- 页面日志：

```
[23:05:07] 阶段1 depositETH 发送中...
[23:06:09] 交易已提交：0xb6ced0692b184ca2cbdb7cbd5325fcc8dcc02c533ca549bc15c50dba5c5537cc
[23:06:09] ✅ 阶段1 depositETH 已确认，区块 39，gas 33072
```

> 说明：`发送中...` 到 `交易已提交` 间隔约 1 分钟，是在等待用户在 MetaMask 弹窗里点“确认”，不是页面卡住；点击确认后 Anvil 立即出块，页面随即收到回执并记录区块号与 gasUsed。

**小狐狸交易详情截图里的字段含义**

| 小狐狸字段 | 本次显示 | 含义 |
| --- | --- | --- |
| 类型 | 合约交互 | 交易目标是合约地址（调用 `FundReceiver.depositETH()`），不是普通 EOA 转账 |
| 金额 | -0.1 ETH | 交易携带的 `msg.value = 0.1 ETH`（仅交易金额，不含 gas） |
| 状态 | 已确认 | 交易已被 Anvil 打包进区块 39 并成功执行 |
| 日期 | 2026年12月23日 下午11:05 | 交易时间（本地时间） |
| 账户 | Imported Account 1 (0xf39fd...92266) | 发送方 `msg.sender`，即 Anvil #0 / FundReceiver.owner() |
| 网络 | Anvil Localhost | Chain ID 31337，RPC `http://127.0.0.1:8545` |
| 交易 ID | 0xb6ced...537cc | 交易哈希 `0xb6ced0692b184ca2cbdb7cbd5325fcc8dcc02c533ca549bc15c50dba5c5537cc` |

**资金流向**

```
你的账户 Imported Account 1 (0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266)
        │  交易携带 0.1 ETH（另扣极少量 gas）
        ▼
FundReceiver 合约 (0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0)
        │
        ├─ 合约 ETH 余额 +0.1 ETH
        ├─ ethDeposits[你的地址] 记录 +0.1 ETH
        ├─ totalETHReceived 累计 +0.1 ETH
        └─ 发出 Received(你的地址, 0.1 ETH) 事件
```

- **你的账户扣款**：0.1 ETH 交易金额 + 少量 gas（本次 gasUsed = 33072，Anvil 本地链 gas 价格很低，手续费约 0.00000x ETH）。
- **钱去了哪里**：0.1 ETH 进入 `FundReceiver` 合约地址名下，由合约保管；不是转给某个人的钱包，因此没有“收款人钱包”收到这笔钱。
- **gas 去了哪里**：作为手续费归出块者（本地 Anvil 默认 Coinbase），不是丢失。
- **页面上的体现**：「链上状态」的 `FundReceiver ETH 余额`、`totalETHReceived` 各增加 0.1，`当前账户 ethDeposits` 显示 `0.1 ETH`；自动刷新日志会出现新区块提示。
- **怎么拿回来**：只有 `FundReceiver.owner()`（本次操作账户正是 owner）可以调用阶段 7 的 `withdrawETH(to, amount)`，例如接收地址填自己的账户、金额填 `0.1 ETH`，即可把这 0.1 ETH 从合约提回钱包。

**结论**：小狐狸截图上的 `-0.1 ETH` 表示“向 FundReceiver 合约存入了 0.1 ETH”；这笔钱没有消失，而是变成了合约余额和链上记账，后续由 owner 按规则提现。交易详情截图见 5.10 节图 7。

### 5.10 操作截图补充材料

以下截图来自初学者第一次在本地环境操作 MetaMask + 页面的完整过程，按时间顺序排列，便于对照 5.2 / 5.3 / 5.5 / 5.9 节阅读。

**图 1：页面已打开但钱包未连接（新建的 Account 1 为 0 ETH）**

![页面与未连接的钱包](images/contract-transfer/01-page-and-wallet-not-connected.png)

- 页面已从 `.env.contracttransfer` 读到三个合约地址，网络徽标显示「本地链 31337」；
- 小狐狸网络是 `Anvil Localhost`，但当前账户是新建的 `Account 1`（`0x9d6b0...AFcA2`），链上没有测试 ETH，因此显示 0 ETH；
- 此时网页状态仍为「未连接」，需要点击「连接 MetaMask」。

**图 2：“连接 MetaMask”按钮与状态徽标**

![连接按钮与状态徽标](images/contract-transfer/02-connect-button-and-status-badges.png)

- 蓝色按钮「连接 MetaMask」触发 `connectWallet()`：切换/添加本地网络 → `eth_requestAccounts` 请求授权 → 回填地址输入框；
- 红色「未连接」变为绿色「已连接 0x...」。

**图 3：MetaMask「管理已连接的账户」页面**

![管理已连接的账户](images/contract-transfer/03-metamask-manage-connected-accounts.png)

- 这是网页请求账户授权时小狐狸弹出的页面，勾选要暴露给网站的账户后点「保存」；
- 注意这里的「添加账户」是**新建随机账户**（每点一次多一个 Account），不是导入已有账户；导入已有账户要用后文的「导入账户」。

**图 4：MetaMask 主页上的新建 Account 1**

![MetaMask Account 1](images/contract-transfer/04-metamask-account1-empty.png)

- Account 1 是新建钱包生成的随机地址，余额 0 ETH；
- 顶部 `Account 1 ∨` 是打开账户列表的入口（新版小狐狸的「导入账户」在账户列表底部「添加账户或硬件钱包」里）。

**图 5：MetaMask「导入账户 → 私钥」页面**

![导入账户-私钥](images/contract-transfer/05-metamask-import-account-private-key.png)

- 选择「私钥」标签，粘贴 Anvil 第 0 个测试账户私钥，导入后新增 `Imported Account 1`（`0xf39F...92266`）；
- 该私钥仅用于本地 Anvil 测试链（见 5.5 节），页面本身不包含任何私钥。

**图 6：导入 owner 账户并连接网站后的 MetaMask**

![导入 owner 并连接](images/contract-transfer/06-metamask-imported-owner-connected.png)

- 账户为 `Imported Account 1 (0xf39Fd...92266)`，余额约 9939 ETH（初始 10000 减去部署 gas、转给 Account 1 的 50 ETH 以及验证脚本交易）；
- 网络 `Anvil Localhost`，底部显示已连接 `127.0.0.1:8080`；
- 此时页面顶部会显示已连接，并在「账户角色」提示中显示绿色「当前账户是 FundReceiver owner」。

**图 7：阶段 1 depositETH 的小狐狸交易详情**

![阶段1 交易详情](images/contract-transfer/07-metamask-stage1-deposit-confirmed.png)

- 类型「合约交互」、金额 `-0.1 ETH`、状态「已确认」、账户 `Imported Account 1 (0xf39fd...92266)`、网络 `Anvil Localhost`、交易 ID `0xb6ced...537cc`；
- 对应页面日志「区块 39，gas 33072」；资金流向与记账变化的详细说明见 5.9 节。

**图 8：阶段 2 sendETH 的页面输入与小狐狸交易详情**

![阶段2 sendETH 确认](images/contract-transfer/08-stage2-sendeth-confirmed.png)

- 左侧红框：页面「阶段 2」的接收地址由连接钱包时自动回填，末尾 `...92266` 即当前账户 `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266`；金额默认 `0.1 ETH`；
- 右侧红框：小狐狸交易账户同样是 `Imported Account 1 (0xf39fd...92266)`，三处地址一致，说明「FundSender 合约 → 你的账户」的接收方就是当前钱包账户；
- 交易类型「合约交互」、状态「已确认」、网络 `Anvil Localhost`、交易 ID `0xc0ae1...dac9d`，对应页面日志「区块 40，gas 30478」；说明见 5.11 节。

### 5.11 实操示例：阶段 2 sendETH 的资金流向与含义

- 操作：在页面「阶段 2」卡片中，接收地址保持自动回填的当前账户 `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266`，金额保持默认 `0.1`（ETH），点击 `sendETH` 按钮并在小狐狸确认。
- 页面日志：

```
[23:11:35] 阶段2 sendETH 发送中...
[23:13:21] 交易已提交：0xc0ae18f11e029d8ebfb99c9a942eeb84ecfdfbbc9ef04881b6c274db685dac9d
[23:13:21] ✅ 阶段2 sendETH 已确认，区块 40，gas 30478
```

> 说明：`发送中...` 到 `交易已提交` 间隔约 2 分钟，是在等待在小狐狸弹窗里点确认；确认后 Anvil 立即出块并返回回执。

**小狐狸交易详情与页面输入对照（对应 5.10 节图 8）**

| 位置 | 显示 | 含义 |
| --- | --- | --- |
| 页面阶段 2「接收地址」 | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | 合约 `sendETH(to, amount)` 的 `to` 参数，由 `connectWallet()` 自动回填为当前账户 |
| 页面阶段 2「金额」 | `0.1 ETH` | `amount` 参数 |
| 小狐狸类型 | 合约交互 | 交易目标是 `FundSender` 合约（`0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512`） |
| 小狐狸账户 | Imported Account 1 (`0xf39fd...92266`) | 发送方 `msg.sender`，支付本次 gas |
| 小狐狸状态 | 已确认 | 已被 Anvil 打包进区块 40，gasUsed = 30478 |
| 交易 ID | `0xc0ae1...dac9d` | 完整哈希见页面日志 |

**资金流向**

```
FundSender 合约 (0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512)
        │  sendETH(to, 0.1 ETH)：合约用自身余额通过 call{value} 转账
        ▼
你的账户 Imported Account 1 (0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266)
        │
        ├─ 你的账户 ETH 余额 +0.1 ETH（另扣少量 gas，由你的账户支付）
        ├─ FundSender 合约 ETH 余额 -0.1 ETH
        └─ FundSender 发出 ETHSent(to, 0.1 ETH) 事件
```

- **谁是调用者、谁出钱**：你的账户发起交易（`msg.sender = 你的账户`）并支付 gas；但被转出的 0.1 ETH 来自 `FundSender` 合约自己的余额，不是从你的账户余额扣。
- **与阶段 1 的区别**：阶段 1 是“你的账户 → 合约”（你的 ETH 变少、合约余额变多）；阶段 2 是“合约 → 你的账户”（你的 ETH 变多、合约余额变少）。
- **页面上的体现**：`FundSender ETH 余额` 减少 0.1，`账户 ETH` 增加约 0.1（扣除少量 gas）；`FundReceiver` 相关字段（余额、`totalETHReceived`、`ethDeposits`）不变。
- **小狐狸里的「合约交互」**：这笔交易的 `value = 0 ETH`（你的账户没有直接附带 ETH），只是调用 `FundSender.sendETH(to, 0.1 ETH)`；真正转出 0.1 ETH 的是合约自身余额，通过 `call{value}` 从 FundSender 合约地址转到你的地址。
- 对应测试：`testStage2_SendETHToEOA`、`testStage2_RevertInsufficientETH`、`testStage2_RevertSendETHToRejectingContract`（见 4.2 节）。

### 5.12 实操示例：阶段 3 depositTo（合约调用合约）

- 操作：在页面「阶段 3」卡片保持默认金额 `0.2`（ETH），点击 `depositTo` 按钮并在小狐狸确认；页面交易目标仍是 `FundSender` 合约，且交易的 `value = 0`（不随交易附带 ETH）。
- 页面日志：

```
[23:15:55] 阶段3 depositTo 发送中...
[23:16:20] 交易已提交：0x1b99e844b767f62449b281a99e3e998a524a557301b46b14de4fbbac1a989737
[23:16:20] ✅ 阶段3 depositTo 已确认，区块 41，gas 45073
```

**调用链与资金流向**

```
你的账户 (0xf39F...2266)
   │ 1. 调用 FundSender.depositTo(FundReceiver, 0.2 ETH)，value = 0，支付 gas
   ▼
FundSender 合约 (0xe7f1...0512)
   │ 2. 内部调用 FundReceiver.depositETH{value: 0.2 ETH}()
   │    此时在 FundReceiver 里 msg.sender = FundSender 合约地址（不再是你的账户）
   ▼
FundReceiver 合约 (0x9fE4...a6e0)
   ├─ 余额 +0.2 ETH（来自 FundSender 合约余额，FundSender 余额 -0.2 ETH）
   ├─ totalETHReceived += 0.2 ETH
   ├─ ethDeposits[FundSender] += 0.2 ETH（记账在 FundSender 名下，不是你的账户）
   ├─ ethDeposits[你的账户] 不变
   └─ 发出 Received(FundSender, 0.2 ETH) 事件；FundSender 也发出 ETHSent(FundReceiver, 0.2 ETH)
```

**阶段 2 与阶段 3 的效果对照**

| 对比项 | 阶段 2 `sendETH` | 阶段 3 `depositTo` |
| --- | --- | --- |
| 你的账户调用谁 | `FundSender.sendETH(你的地址, 0.1 ETH)` | `FundSender.depositTo(FundReceiver, 0.2 ETH)` |
| 交易 `value` | 0 ETH（只付 gas） | 0 ETH（只付 gas） |
| 真正出钱的账户 | `FundSender` 合约余额 | `FundSender` 合约余额 |
| 钱去了哪里 | 你的账户（EOA） | `FundReceiver` 合约 |
| 底层调用方式 | `to.call{value: amount}("")` 裸转账 | 调用 `FundReceiver.depositETH{value: amount}()` 这个 payable 函数 |
| FundReceiver 记录的 `msg.sender` | 不涉及 | `FundSender` 合约地址 |
| `ethDeposits` 记账 | 不变 | `ethDeposits[FundSender] += 0.2`，`ethDeposits[你]` 不变 |
| `totalETHReceived` | 不变 | `+0.2 ETH` |
| 事件 | `ETHSent(你的地址, 0.1)` | `ETHSent(FundReceiver, 0.2)` + `Received(FundSender, 0.2)` |
| 你的账户 ETH 变化 | `+0.1 ETH - gas` | 只 `- gas` |
| FundSender ETH 变化 | `-0.1 ETH` | `-0.2 ETH` |
| FundReceiver ETH 变化 | 不变 | `+0.2 ETH` |

**本次阶段 1~3 操作后的链上快照（区块 41）**

| 项目 | 数值 | 说明 |
| --- | --- | --- |
| 你的账户 ETH | 约 `9937.55 ETH` | 含部署、转账与验证脚本消耗；阶段 2 收到 0.1 ETH，阶段 3 只付 gas |
| FundSender ETH 余额 | `6.1 ETH` | 初始 10 ETH，减去历史验证与本次阶段 2/3 转出 |
| FundReceiver ETH 余额 | `4.8 ETH` | 历次存入减去 owner 提现 0.2 ETH × 3（验证脚本） |
| `totalETHReceived` | `5.4 ETH` | 历次存款累计 |
| `ethDeposits[你的账户]` | `3.1 ETH` | 你的阶段 1 存入 0.1 + 验证脚本以 #0 账户存入 1 ETH × 3 |
| `ethDeposits[FundSender]` | `2.3 ETH` | 验证脚本阶段 3/4 存入 0.7 ETH × 3 + 你本次阶段 3 存入 0.2 ETH |

> 说明：表中包含前端自动化验证脚本（`verify/frontend/verify_web3_page.cjs`）每次运行真实发起的阶段交易，所以数值不只来自手动操作；`totalETHReceived = ethDeposits[你的账户] + ethDeposits[FundSender]` 能对上。

## 6. 自测怎么跑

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

## 7. 如何渲染 PlantUML 图

用 VS Code 的 PlantUML 插件预览 `.puml` 文件，或命令行：

```bash
plantuml -tsvg docs/ContractTransfer_UseCase.puml
plantuml -tsvg docs/ContractTransfer_Swimlane.puml
plantuml -tsvg docs/ContractTransfer_Flowchart.puml
plantuml -tsvg docs/ContractTransfer_Flow.puml
```

## 8. 学习建议（逐步）

1. 先只看阶段 1 的函数和 `testStage1_*`，理解 `payable`、`msg.value`、`msg.sender`；
2. 再看阶段 2，理解 `call{value: x}("")` 和为什么必须检查返回值；
3. 接着看阶段 3、4，区分“调用 payable 函数”和“裸转账触发 receive”这两条路径；
4. 然后看阶段 5、6，对比 `transfer` 与 `approve + transferFrom` 的差异；
5. 最后看阶段 7、8，理解权限控制、失败回滚和 fuzz 测试。
