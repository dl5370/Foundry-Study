# ContractTransfer 下一步学习与改造路线图

> 这份文档回答一个问题：**这个项目已经能跑通 7 个阶段的转账了，接下来怎么一步一步继续完善，才能把 Web3 开发真正学扎实？**
>
> 它不是新功能说明书，而是一份“细分关卡 + 验收标准”的练习清单。每个关卡都控制在 **1~2 小时、只引入一个新概念**，给出目标、动手步骤、验证命令和完成标志。**一次只做一个关卡，做完必须自测通过并更新文档。**
>
> **新会话/新开对话请先看 [附录 D：新会话接续手册](#附录-d新会话接续手册交接清单)**，里面有项目当前状态、恢复命令和开场白。

## 0. 先说清楚现状、定位与目标

### 0.1 读者定位：后端开发为主

这份路线图按“你目前是后端开发”做了配重调整，并把大阶段拆成更小的关卡，避免一次学太多：

| 方向 | 权重 | 说明 |
| --- | --- | --- |
| **后端与合约的集成** | ⭐⭐⭐⭐⭐ | **主线与重点**：ABI 绑定、读写调用、事件同步、交易提交、错误解码、联调与集成测试 |
| 智能合约与安全 | ⭐⭐⭐⭐ | 后端要能读懂合约、看懂事件、判断调用是否安全，这是集成的基础 |
| **后端服务（索引器 / API / 交易提交）** | ⭐⭐⭐⭐ | 与你的现有经验最接近，也最容易做出差异化作品 |
| 测试与部署 | ⭐⭐⭐ | 保持到能独立部署、验证、回归 |
| 前端 | ⭐ | **降到最小必要**：能看懂现有页面、能接后端 API 即可，不要求重写 React 工程 |

一句话：**后端与合约集成是主线，合约安全是基础，前端够用就行。** 后续所有练习都围绕“后端代码如何可靠地读写合约”展开。

### 0.2 现在已经具备什么

| 能力 | 当前实现 |
| --- | --- |
| Solidity 基础 | `src/ContractTransfer.sol`：`payable`、`msg.value`、`receive()`、`call{value}`、`approve` + `transferFrom`、`onlyOwner`、事件、`require` |
| Foundry 单元测试 | `test/ContractTransfer.t.sol`：26 个用例（含 4 个 Fuzz） |
| 部署脚本 | `script/DeployContractTransfer.s.sol`，部署 3 个合约并写入 `.env.contracttransfer` |
| 一键部署与端到端验证 | `deploy-contract-transfer.sh`（`--fresh` / `--ci` / `--persist-state` / `--reuse` / `--stop`） |
| 前端与钱包交互 | `docs/ContractTransfer_Web3.html`：ethers.js v5 + MetaMask，7 个阶段按钮、自动刷新、确认框、变化面板、三图同显折线图（完整精度/每点数值/效果列/Gas 明细/合约地址与初始状态说明/逐笔推导“为什么当前是这个值”） |
| 前端独立验证 | `verify/frontend/verify_web3_page.cjs`：140 项检查，不依赖 MetaMask |
| CI | `.github/workflows/foundry.yml` 中的 `contract-transfer` job |
| 文档与图表 | `docs/ContractTransfer_Guide.md`、4 个 PlantUML 图、截图目录 |

已有基础足够开始；接下来按**关卡**逐步补齐。

### 0.3 学习曲线怎么拉长：三条规则

为了不让曲线太陡，整个路线图遵循三条规则：

1. **一次只推进一个关卡**：比如“手写 Ownable”和“给 FundSender 加权限”拆成两关，前一个关过了再做下一个；
2. **每个关卡先跑通最小版本**：先让一行命令、一个接口、一张表能工作，再考虑异常、缓存、并发、美化；
3. **卡住 30 分钟就停**：把报错、你试过的命令、当前理解写进“练习记录”，先跳过或换更小的问题，不要在一个关卡里耗一天。

每个关卡都按下面的“关卡模板”完成：

- **目标**：这一关只学什么（不超过 1~2 个概念）；
- **动手**：照着做能完成的步骤；
- **验证**：一条或几条可执行的命令，以及预期输出；
- **完成标志**：打勾清单，全勾才算过；
- **常见卡点**：这一关最容易错的地方。

> 约定：下面所有命令都在仓库根目录 `/Users/dulu/IdeaProjects/git5370/Foundry-Study` 执行；`forge` 如果不在 PATH 里，先按你之前的方式加进 PATH。

### 0.4 AI 辅助编码时的“防假懂”约定

你目前的编码很多是 AI 辅助完成的，这是正常且高效的方式，但容易产生“代码能跑、细节不清楚”的假懂。路线图里每个关卡都按下面的约定执行：

1. **先预测再运行**：运行命令前，先写下你预期的输出（例如“余额应该减少 0.1 ETH”）；对不上就是学习点。
2. **每段 AI 生成的代码至少过三问**：
   - 这一行/这个参数是干什么的？
   - 如果我删掉或改错它，会出现什么现象？
   - 它失败（revert、报错）时会怎样表现？
3. **关键小段手写**：每个阶段挑 1~2 个核心函数或查询（例如 `onlyOwner`、`nonReentrant`、一条 `getLogs` / 一条 SQL），关掉 AI 自己敲一遍。
4. **让 AI 当考官，而不是只当代码工具**：每完成一关，让 AI 根据本关出 3 个问题（概念题 + 找错题 + 场景题），你能脱稿答对才算过。
5. **关掉文档复述**：每个阶段结束，用自己的话向 AI 解释“这一关做了什么、为什么这样做、失败会怎样”，讲不清的地方就是你的盲区。
6. **报错先自己读**：报错时先自己看最后一行和 revert 原因，再让 AI 帮忙；不要一看到红字就直接丢给 AI。
7. **“我不清楚”说出口**：卡住时直接把“我不确定的是 xxx”讲出来，让 AI 针对这一点讲，而不是让它直接给答案。

> 如果你担心 AI 不知道你哪里不清楚，可以用这个句式提问：
> “请先用 3 个从易到难的问题测试我是否理解【某关卡/某概念】，根据我的回答判断我哪里不清楚，再讲解，最后给我一个动手小练习。”

### 0.5 钱包插件怎么选（当前只需要 MetaMask）

| 类型 | 产品 | 是否现在要学 |
| --- | --- | --- |
| 浏览器插件钱包 | **MetaMask**（小狐狸） | ✅ 当前项目已对接，最通用、教程最多 |
| 浏览器插件钱包 | Rabby Wallet | 可选了解：多链体验好，但接口遵循同一标准 |
| 浏览器插件钱包 | Coinbase Wallet / OKX Wallet / Trust Wallet / Phantom | 暂时不用 |
| 连接协议 | WalletConnect | 不是插件，是网页连接手机钱包的协议，后期再了解 |
| 硬件钱包 | Ledger / Trezor | 不是浏览器插件，后期再了解 |
| 多签钱包 | Safe | 团队金库多签，网页应用，不是个人插件 |

结论：**本项目阶段只需要 MetaMask**。页面使用的是标准 `window.ethereum`（EIP-1193）注入接口，MetaMask、Rabby 等多数 EVM 插件接口一致，把 MetaMask 用明白即可。想试其他插件时，放到另一个浏览器 Profile 里安装，避免多个插件同时注入 `window.ethereum` 互相抢；只从官网或官方商店安装，只用测试钱包和测试币。真正要理解的是 **EIP-1193 / EIP-712 签名与钱包连接标准**，在阶段 7 会涉及。

### 0.6 推荐节奏（细分关卡版，约 7~9 周）

按每周 2~3 次、每次 1~2 小时估算；时间紧就按关卡推进，不要按日期赶。

| 阶段 | 主题 | 权重 | 建议时间 | 关卡数 | 难度 |
| --- | --- | --- | --- | --- | --- |
| 阶段 0 | 热身与工具确认 | 必做 | 1 天 | 4 关 | ⭐ |
| 阶段 1 | 复盘与基线 | 必做 | 1~2 天 | 4 关 | ⭐ |
| 阶段 2 | 安全加固（权限 / 重入 / CEI / 自定义错误） | 必做 | 4~6 天 | 8 关 | ⭐⭐ |
| 阶段 3 | 测试进阶（事件 / 覆盖率 / 不变量 / Fork） | 必做 | 3~5 天 | 5 关 | ⭐⭐⭐ |
| 阶段 4 | Sepolia 测试网部署与验证 | 必做 | 3~4 天 | 6 关 | ⭐⭐ |
| 阶段 5 | **后端与合约集成（拆成 12 个小关卡）** | **核心，重点投入** | **14~18 天** | **12 关** | ⭐⭐⭐ |
| 阶段 6 | 前端最小必要（够用即可） | 低权重 | 2~3 天 | 3 关 | ⭐ |
| 阶段 7 | 协议标准与签名（按需选学） | 选学 | 5~7 天 | 3 关 | ⭐⭐⭐ |
| 阶段 8 | 作品集与求职准备 | 持续 | 3~5 天 | 3 关 | ⭐⭐ |

**周计划参考**：

| 周 | 推进内容 |
| --- | --- |
| 第 1 周 | 阶段 0（4 关）+ 阶段 1（4 关） |
| 第 2 周 | 阶段 2 前半（权限、重入原理） |
| 第 3 周 | 阶段 2 后半（测试、自定义错误、OZ、静态分析）+ 阶段 3 前半 |
| 第 4 周 | 阶段 3 后半（不变量、Fork）+ 阶段 4（Sepolia） |
| 第 5~7 周 | 阶段 5（12 关，每周 4 关，每关独立提交） |
| 第 8 周 | 阶段 6（前端最小对接）+ 阶段 8（README、演示） |
| 可选第 9 周 | 阶段 7（EIP-712 / Permit 选学） |

---

## 阶段 0：热身与工具确认（4 关，约 1 天）

**目标**：在动手改合约之前，先确认环境、命令和最基本的概念都通了。**这一阶段不改任何代码。**

### 关卡 0.1：确认仓库能跑、知道每个入口（30 分钟）

1. 运行现有自测并记下结果：
   ```bash
   forge test -vv
   node verify/frontend/verify_web3_page.cjs
   ```
   预期：合约测试全部通过；前端输出 `通过 140 项，失败 0 项 / 全部验证通过 ✅`。
2. 打开 `docs/ContractTransfer_Guide.md`，只读第 2、5.8、5.9 节，不用全看。
3. 在笔记里写出这 6 个路径各自是干什么的：`src/ContractTransfer.sol`、`test/ContractTransfer.t.sol`、`script/DeployContractTransfer.s.sol`、`deploy-contract-transfer.sh`、`docs/ContractTransfer_Web3.html`、`verify/frontend/verify_web3_page.cjs`。

**完成标志**：两条命令都通过；能说出上面 6 个文件的作用。

### 关卡 0.2：启动本地链，用 curl 直接问链（30 分钟）

1. 启动本地链（带状态持久化，后面反复用）：
   ```bash
   ./deploy-contract-transfer.sh --persist-state
   ```
2. 另开一个终端，用 curl 调 RPC（这就是“后端与链”的最底层交互方式）：
   ```bash
   # 链 ID（Anvil 是 31337，十六进制 0x7a69）
   curl -s -X POST -H "Content-Type: application/json" \
     --data '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}' \
     http://127.0.0.1:8545

   # 当前区块号
   curl -s -X POST -H "Content-Type: application/json" \
     --data '{"jsonrpc":"2.0","method":"eth_blockNumber","params":[],"id":1}' \
     http://127.0.0.1:8545

   # 查某个地址的余额（把地址换成 .env.contracttransfer 里的 receiver 地址）
   curl -s -X POST -H "Content-Type: application/json" \
     --data '{"jsonrpc":"2.0","method":"eth_getBalance","params":["0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0","latest"],"id":1}' \
     http://127.0.0.1:8545
   ```
3. 记下：返回的余额是十六进制 wei；`1 ETH = 10^18 wei`。可以心算或用脚本对照页面上的余额。

**完成标志**：能解释 `eth_chainId` 的结果是十六进制；知道为什么后端不直接让前端传“1 ETH”字符串而要统一用 wei 整数。

### 关卡 0.3：看懂一次交易的“后半生”（30 分钟）

1. 打开浏览器页面 `http://127.0.0.1:8080/docs/ContractTransfer_Web3.html`（`--persist-state` 启动后会打印地址）；
2. 点一次阶段的确认框，观察日志里的 txHash、区块号、gas；
3. 用 curl 查交易回执，认得字段含义：
   ```bash
   curl -s -X POST -H "Content-Type: application/json" \
     --data '{"jsonrpc":"2.0","method":"eth_getTransactionReceipt","params":["<把 txHash 填这里>"],"id":1}' \
     http://127.0.0.1:8545
   ```
   重点看 `status`、`blockNumber`、`gasUsed`、`logs`（`logs` 就是后端索引器的数据来源）。
4. 在笔记里写下：txHash、blockNumber、logIndex、topics、data 分别是什么。

**完成标志**：能指着回执说出“哪个字段对应后端的哪张表/哪一列”。

### 关卡 0.4：如果卡住怎么办（10 分钟，形成习惯）

写下你自己的排查清单（贴在笔记或本文件附录 C）：

1. 先读完整报错，从最后一行往上找 `Error` / `revert`；
2. 缩小范围：只跑一个测试（`forge test --match-test 名称 -vvv`），或只调一个 curl；
3. 看当前链是否还活着：`curl ... eth_blockNumber`；
4. 检查是不是环境变量没加载、端口被占、合约地址是旧的；
5. 30 分钟没解决就记录“报错 + 已试步骤 + 猜测”，跳到下一关或找资料，不要硬耗。

**完成标志**：能说出至少 3 种看报错的入口。

---

## 阶段 1：复盘与基线（4 关，约 1~2 天）

**目标**：不看文档也能说清楚 7 个阶段各自发生了什么、钱从哪来、到哪去、`msg.sender` 是谁。

### 关卡 1.1：跑一遍基线（20 分钟）

```bash
forge test -vv
./deploy-contract-transfer.sh --ci
```
预期：合约测试全部通过；前端验证 `通过 140 项，失败 0 项`。

**完成标志**：两条命令都跑过，输出记录下来。

> 注意：`--ci` 会结束本次启动的服务。之后需要网页演示时再用 `--persist-state` 启动。

### 关卡 1.2：手动走一遍阶段 1~3（30 分钟）

1. 用 `./deploy-contract-transfer.sh --persist-state` 启动；
2. 打开 `docs/ContractTransfer_Guide.md` 的 5.9、5.11、5.12 节；
3. 对照浏览器页面，依次点击阶段 1、2、3，每次点完看“最近一次变化”和日志。

**完成标志**：能指出每次操作后哪个余额变了、变了多少。

### 关卡 1.3：填“7 阶段对照表”（40 分钟）

先不看答案，自己填：

| 阶段 | 发起方（tx.from） | 合约里的 msg.sender | 钱从哪个地址减少 | 钱到哪个地址增加 | 小狐狸里显示的 value |
| --- | --- | --- | --- | --- | --- |
| 1 depositETH | | | | | |
| 2 sendETH | | | | | |
| 3 depositTo | | | | | |
| 4 receive | | | | | |
| 5 sendERC20 | | | | | |
| 6 approve+transferFrom | | | | | |
| 7 withdrawETH | | | | | |

**完成标志**：整张表填对；填错的列回到 Guide 5.9 / 5.11 / 5.12 对照。

### 关卡 1.4：用自己的话回答 4 个问题（20 分钟）

- 为什么阶段 2 的小狐狸交易 `value = 0`，但 FundSender 的 ETH 减少了？
- 为什么阶段 3 里 `ethDeposits[owner]` 不变，而 `ethDeposits[FundSender]` 增加？
- 私钥和小狐狸、页面、合约分别是什么关系？
- 从后端视角看：一笔交易从“调用合约”到“链上确认”，中间有哪些可以落库的数据？

**完成标志**：能脱稿讲清楚；讲不清的问题记下来，进入阶段 2 时带着看。

---

## 阶段 2：安全加固（8 关，约 4~6 天）

**目标**：学会发现现有合约中的安全隐患，并用 Solidity 的标准手段修复和验证。**每一关只改一小处，改完立刻跑测试，再提交一次 commit。**

### 关卡 2.1：只读审查，列问题清单（40 分钟，不改代码）

逐条检查 `src/ContractTransfer.sol`，先自己找，再看下面的提示（不必一次全找齐，先找 3 条）：

1. **`FundSender` 没有任何权限控制**：`sendETH`、`depositTo`、`sendERC20`、`depositERC20To` 任何人都能调用，可以把 FundSender 里的钱转给任意地址。
2. **`FundReceiver.depositERC20` 先外部调用 `transferFrom` 再更新状态**：如果 token 是恶意合约，可能在 `transferFrom` 期间回调重入；应遵循 Checks-Effects-Interactions（CEI），并加防重入。
3. **`withdrawETH` 使用低级 `call`**：当前调用后没有改状态，风险较低；以后增加状态时必须先改状态再转账，并加防重入。
4. **错误提示用字符串**：`require(..., "not owner")` 不利于前端/后端区分错误类型，可换成自定义 error。
5. **没有暂停开关**：生产合约常用 `Pausable`。
6. **事件字段不全**：`Withdrawn`、`TokenWithdrawn` 缺少操作人 `msg.sender` 等审计字段，**后端索引器会缺数据**。
7. **`withdrawETH` 允许提到任意地址**：生产里通常限制只能提到 owner，或加多签/时间锁。

**完成标志**：写出一份自己的“审查发现清单”（至少 4 条，注明文件行号）。

### 关卡 2.2：手写最小 Ownable，只替换 FundReceiver（40 分钟）

1. 新建 `src/Ownable.sol`（或在 `ContractTransfer.sol` 内先写最小版）：
   ```solidity
   contract Ownable {
       address public owner;
       event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

       constructor() {
           owner = msg.sender;
           emit OwnershipTransferred(address(0), msg.sender);
       }

       modifier onlyOwner() {
           require(msg.sender == owner, "not owner");
           _;
       }

       function transferOwnership(address newOwner) external onlyOwner {
           require(newOwner != address(0), "zero owner");
           emit OwnershipTransferred(owner, newOwner);
           owner = newOwner;
       }
   }
   ```
2. 让 `FundReceiver` 继承 `Ownable`，删除自己的 `owner` 字段、构造函数和 `onlyOwner` 修饰器（保留同名的会编译冲突）；
3. 运行 `forge test -vv`，确认原有测试仍然通过。

**完成标志**：`forge test` 通过，`FundReceiver` 的权限逻辑没变。

### 关卡 2.3：给 FundSender 加权限，并补一条拒绝测试（40 分钟）

1. 让 `FundSender` 继承 `Ownable`；
2. 给 `sendETH`、`depositTo`、`sendERC20`、`depositERC20To` 加 `onlyOwner`；
3. 跑 `forge test -vv`：此时可能有测试失败，因为测试里用非 owner 调用了 FundSender——**这是权限生效的证据**；
4. 更新或新增测试：owner 调用成功；非 owner 调用 `vm.expectRevert("not owner")` 失败。

**完成标志**：`forge test` 全部通过，测试里同时存在“允许”和“拒绝”两种用例。

### 关卡 2.4：手写 ReentrancyGuard，只给 withdrawETH 加上（40 分钟）

1. 写最小防重入：
   ```solidity
   contract ReentrancyGuard {
       uint256 private _status = 1;

       modifier nonReentrant() {
           require(_status != 2, "reentrant call");
           _status = 2;
           _;
           _status = 1;
       }
   }
   ```
2. 让 `FundReceiver` 继承 `ReentrancyGuard`；
3. 给 `withdrawETH`、`withdrawERC20`、`depositERC20` 加 `nonReentrant`；
4. 跑 `forge test -vv`，确认原有测试通过。

**完成标志**：能解释 `_status` 为什么用 1/2 两个值；知道修饰器里 `_;` 前后的代码分别什么时候执行。

### 关卡 2.5：写一个重入攻击测试，验证防护有效（60 分钟）

1. 在 `test/ContractTransfer.t.sol` 增加攻击合约 `ReentrancyAttacker`：
   - 它需要成为 `FundReceiver` 的 owner（测试里把 owner 转给它，或用测试合约自己当 owner）；
   - 在 `receive()` 里再次调用 `withdrawETH`；
2. 测试流程：先存入 ETH → 让攻击合约调用 `withdrawETH` → 断言第二次重入被 `"reentrant call"` 拦下；
3. 临时去掉 `nonReentrant` 跑一次，确认测试会以不同方式失败（这就是“破坏性验证”）；再把 `nonReentrant` 加回来。

**完成标志**：攻击测试存在且通过；能画出重入发生的调用顺序。

### 关卡 2.6：自定义错误替换字符串（40 分钟）

1. 在 `FundReceiver` / `FundSender` 顶部定义自定义错误，例如：
   ```solidity
   error NotOwner();
   error InsufficientETH();
   error ZeroValue();
   ```
2. 逐条替换 `require(..., "字符串")`，但**一次只替换一个函数**，每替换一个就跑一次测试；
3. 测试里改用 `vm.expectRevert(NotOwner.selector)` 这类断言。

**完成标志**：所有相关 `require` 字符串都已替换；测试用 selector 断言通过。

### 关卡 2.7：切换 OpenZeppelin（可选但推荐，60 分钟）

当前项目 `lib/` 只有 `forge-std`。注意版本与 `solc 0.8.19` 的兼容性：

- OpenZeppelin v4.9.x 支持 `^0.8.0`，**与当前 solc 0.8.19 兼容**；
- OpenZeppelin v5.x 要求 `^0.8.20`，如果要用 v5，需要把 `foundry.toml` 的 `solc_version` 升到 `0.8.20` 或更高并重跑全部测试。

推荐先安装 v4.9.6：
```bash
forge install OpenZeppelin/openzeppelin-contracts@v4.9.6
```
`foundry.toml` 加：
```toml
remappings = ["@openzeppelin/=lib/openzeppelin-contracts/"]
```
替换导入（一次换一个合约，先 `FundReceiver` 跑测试，再 `FundSender`）：
```solidity
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/security/ReentrancyGuard.sol";
```
注意 v4 是 `security/ReentrancyGuard.sol`，v5 是 `utils/ReentrancyGuard.sol`。自定义错误也可换成 OZ 的 `OwnableUnauthorizedAccount` 等，但**要先保证测试跟着更新**。

> 如果 `forge install` 因网络访问 GitHub 失败：跳过这一关，保留手写版本，不要卡住进度。可在能访问 GitHub 的环境（如 Codespaces）安装后再同步。

**完成标志**：`forge test` 全部通过；`import` 指向 OZ；删除自写重复实现。

### 关卡 2.8：格式检查 + 静态分析 + 文档（40 分钟）

```bash
forge fmt --check
forge test -vv
```
可选安装 Slither：
```bash
pipx install slither-analyzer
slither .
```
把每条告警读懂，记下“修复原因”或“接受原因”。

然后在 `docs/ContractTransfer_Guide.md` 增加一节“安全设计与注意事项”，写明：

- `FundSender` 为什么加 `onlyOwner`；
- `FundReceiver` 为什么加 `nonReentrant`；
- CEI 是什么，哪些函数遵循了它；
- 自定义错误的好处；
- 事件字段补齐了什么、为什么后端需要。

**完成标志**：清单全部打勾：权限、重入、自定义错误、测试、文档都完成；能脱稿讲清“重入怎么发生、`nonReentrant` 怎么防”。

---

## 阶段 3：测试进阶（5 关，约 3~5 天）

**目标**：把测试从“覆盖功能”做到“证明性质”。后端开发对这些概念会很熟悉（类似单元/集成/属性测试），重点是把它们映射到链上场景。

### 关卡 3.1：事件断言（40 分钟）

用 `vm.expectEmit(true, true, false, true)` 验证关键事件参数：

- `depositETH` 触发 `Received(from, amount)`；
- `sendETH` 触发 `ETHSent(to, amount)`；
- `depositERC20` 触发 `TokenReceived(token, from, amount)`；
- `withdrawETH` 触发 `Withdrawn(to, amount)`。

每加一个断言跑一次 `forge test -vv`。这些事件就是阶段 5 索引器的数据来源。

**完成标志**：至少 4 个事件断言测试通过；能说出每个事件字段和前端的哪个展示对应。

### 关卡 3.2：覆盖率与 Gas 报告（40 分钟）

```bash
forge coverage --report summary
forge test --gas-report
forge snapshot
```
打开覆盖率报告，找 `require` 失败分支中没被覆盖的，一条一条补测试。若 `forge coverage` 报 “stack too deep”，加 `--ir-minimum` 再试。

**完成标志**：能解释当前覆盖率；每条未覆盖分支都补了测试或写明了不测原因。

### 关卡 3.3：不变量测试入门（90 分钟）

不变量 = 无论怎么随机调用，永远成立的性质。先加一个最简单的 `totalETHReceived >= ethDeposits[任意地址]`：

1. 在 `test/` 下新建 `ContractTransfer.Invariant.t.sol`；
2. 继承 `forge-std/StdInvariant.sol`；
3. 写 Handler 合约，提供随机化的 `deposit`、`withdraw` 操作（持有 receiver owner 权限），并用 `targetContract(address(handler))` 指定；
4. 写 `invariant_...()` 断言。

```bash
forge test --match-path "test/ContractTransfer.Invariant.t.sol" -vv
```

### 关卡 3.4：破坏性验证 + 余额守恒不变量（60 分钟）

1. 在合约里增加 `uint256 public totalWithdrawn;`（阶段 2 文档同步），提现时累加；
2. 加入不变量：`address(receiver).balance == totalETHReceived - totalWithdrawn`；
3. 故意把某处 `+=` 改成 `= ` 或漏记一笔，确认不变量测试能抓出来；再改回去；
4. 跑 `forge test` 确认全部通过。

**完成标志**：不变量测试能抓出人为破坏；能解释“为什么余额和累计值要相等”。

### 关卡 3.5：Fork 冒烟测试（选做，需要 RPC，40 分钟）

Fork 测试是在本地“复制”一条真实链的状态：

```bash
export SEPOLIA_RPC_URL="https://..."   # 或用 foundry.toml 里的 sepolia 配置
forge test --fork-url $SEPOLIA_RPC_URL --match-test testFork -vv
```
写一个只读测试：fork 后调用某个主流 ERC20（如主网 USDC）的 `name()` / `decimals()`，确认 fork 可用。没有 RPC 就先跳过这一关。

**完成标志**：能说清“普通单元测试 / Fuzz / 不变量测试 / Fork 测试”各自解决什么问题；理解 Fork 在本地运行不花真钱。

---

## 阶段 4：Sepolia 测试网部署与验证（6 关，约 3~4 天）

**目标**：把同一套合约部署到以太坊 Sepolia 测试网，在 Etherscan 上完成源码验证。全程用免费测试币，不花真钱。

### 关卡 4.1：准备测试网钱包和测试币（40 分钟）

1. 准备一个**全新的测试网专用钱包**（不要用 Anvil 私钥，也不要用主钱包）；
2. 从 Sepolia 水龙头领测试 ETH（例如 Alchemy、Infura 或社区水龙头，具体以可用为准）；
3. 记下钱包地址，确认水龙头到账。

**完成标志**：Sepolia 浏览器上能看到你的测试余额。

### 关卡 4.2：配置环境变量并验证 RPC（30 分钟）

1. 在本地新建**不会提交**的环境文件（`.env` 已被 gitignore）：
   ```bash
   SEPOLIA_RPC_URL=https://sepolia.infura.io/v3/<你的key>
   PRIVATE_KEY=0x<测试网专用私钥>
   ETHERSCAN_API_KEY=<你的 Etherscan API Key>
   ```
2. 用 curl 验证 RPC 和链 ID：
   ```bash
   curl -s -X POST -H "Content-Type: application/json" \
     --data '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}' \
     "$SEPOLIA_RPC_URL"
   ```
   期望返回 `0xaa36a7`（11155111 的十六进制）；
3. 如果后面生成 `.env.contracttransfer.sepolia`，**先把它加进 `.gitignore`**（当前只忽略了 `.env.contracttransfer` 和 `.env.*.local`）。私钥永远不要提交。

**完成标志**：`eth_chainId` 返回 `0xaa36a7`；`git status` 里看不到任何密钥文件。

### 关卡 4.3：部署脚本支持多网络（60 分钟）

当前 `script/DeployContractTransfer.s.sol` 固定写入 `.env.contracttransfer`，直接部署到 Sepolia 会覆盖本地地址。**一次只改一处**：

1. 增加 `CONFIG_ENV_PATH` 环境变量：
   ```solidity
   string memory envPath = vm.envOr("CONFIG_ENV_PATH", string(".env.contracttransfer"));
   vm.writeFile(envPath, envContent);
   ```
2. 在配置内容里追加 `CONTRACT_TRANSFER_CHAIN_ID=...`（用 `block.chainid`）；
3. 给 `PRIVATE_KEY` 的默认值（Anvil #0 私钥）加保护：如果 `block.chainid != 31337` 且没显式传 `PRIVATE_KEY`，直接 revert 提醒，避免误用本地私钥；
4. 在本地重跑 `./deploy-contract-transfer.sh --ci`，确认回归不坏。

**完成标志**：本地部署仍正常；Sepolia 配置会写到单独文件；配置里有 chainId。

### 关卡 4.4：部署到 Sepolia（40 分钟）

```bash
CONFIG_ENV_PATH=.env.contracttransfer.sepolia \
forge script script/DeployContractTransfer.s.sol \
  --rpc-url $SEPOLIA_RPC_URL \
  --broadcast \
  --verify \
  --etherscan-api-key $ETHERSCAN_API_KEY
```
如果验证参数报错，先 `forge script --help` 看当前版本支持的参数（如 `--verifier etherscan`、`--verifier-url`、`--chain`）。失败时先确认：余额够不够、私钥是否正确、`CONTRACT_TRANSFER_*` 地址是否写入、RPC 是否可用。

**完成标志**：三个合约在 Sepolia 上部署成功；看到 3 个地址和部署交易哈希。

### 关卡 4.5：Etherscan 源码验证与记录（30 分钟）

1. 打开 Etherscan Sepolia 上 `FundReceiver` 地址，确认 `Contract` 标签页已显示源码和 ABI；
2. 把部署交易哈希、三个合约地址、区块号、chainId 写进 `docs/ContractTransfer_Guide.md`（**不要写私钥**）；
3. 在 Etherscan 上调用一次只读方法（如 `totalETHReceived`），对照 `cast call` 或 curl 的结果（可选）。

**完成标志**：Etherscan 验证通过；文档里有可复现的部署记录。

### 关卡 4.6：在 Sepolia 做一笔存款和提现（30 分钟）

1. 用部署者钱包在 Sepolia 调一次 `depositETH`（或后端脚本/现有页面适配后操作）；
2. 再调用一次 `withdrawETH` 提到 owner 地址；
3. 在 Etherscan 上观察两笔交易的 `logs`。

**完成标志**：Sepolia 上两笔交易都成功；能说出 `from`、`to`、`value` 与本地 Anvil 操作的区别。

---

## 阶段 5：后端与合约集成（12 关，约 14~18 天，核心阶段）

**目标**：用你熟悉的后端方式，把“链上数据”和“链上交易”封装成可靠的服务。**每关都能独立提交，不要一次写完整个服务。** 重点不是背 API，而是把**后端与合约之间的集成契约**理顺：合约地址和 ABI 从哪来、参数怎么编码、返回值怎么解码、事件怎么同步、交易怎么安全提交、失败怎么识别、怎么和 Anvil/Sepolia 联调。

> 技术选型建议（按你的习惯调整即可）：
> - **语言/框架**：Node.js + TypeScript + viem（示例代码最贴近前端/脚本生态）；如果你日常主力是 Java，可以用 web3j + Spring Boot，**下面的设计思路完全通用**；
> - **数据库**：先用 SQLite 快速跑通；想更接近生产用 PostgreSQL；
> - **目录**：新建 `services/contract-transfer-api/`，不要改动现有的教学脚本和页面；
> - **RPC**：本地 Anvil 或 Sepolia，通过环境变量配置。

### 5.0 先画一张“后端 ↔ 合约”集成地图（0.5 天）

把一次后端与合约的交互拆成 7 条链路，后面每一关都对应其中的一部分：

| 链路 | 后端做什么 | 合约侧依赖 | 本地怎么验证 |
| --- | --- | --- | --- |
| 1. 配置集成 | 读取 `chainId`、三个合约地址、RPC URL，启动时校验连通性和地址上是否有代码 | 部署脚本写入的 `.env.contracttransfer` | `eth_chainId`、`eth_getCode` |
| 2. ABI 绑定 | 从 Foundry 编译产物导出 ABI，生成类型/方法签名 | `out/FundReceiver.sol/FundReceiver.json` 等 | `forge inspect` 对比 |
| 3. 读路径 | `readContract` / `call` 读取状态 | `totalETHReceived`、`ethDeposits`、`tokenDeposits`、`owner`、`ethBalance` | curl API 与页面一致 |
| 4. 事件路径 | `getLogs` 拉取日志、按 ABI 解码、入库 | 6 类事件（见 5.6） | 本地做一笔交易后查库 |
| 5. 写路径 | 编码 calldata、估 gas、签名、广播、等回执 | payable 函数、ERC20 授权流程 | 服务端钱包发阶段 1/7 |
| 6. 错误路径 | 捕获 revert、用 ABI 解码自定义 error、映射成业务错误码 | 阶段 2 引入的自定义 error | 故意触发非 owner 等失败 |
| 7. 对账路径 | 用链上状态校验数据库聚合结果 | 链上状态是唯一事实来源 | 对账脚本零差异 |

**ABI 绑定的具体做法（防止“手写 ABI 写错”）**：

```bash
# 方式 A：直接使用 Foundry 编译产物中的 ABI
forge build
ls out/FundReceiver.sol/FundReceiver.json   # 内含 abi 字段

# 方式 B：导出 ABI 到独立目录，由后端读取（推荐，明确版本；--json 输出纯 JSON）
mkdir -p abi
forge inspect FundReceiver abi --json > abi/FundReceiver.json
forge inspect FundSender abi --json > abi/FundSender.json
forge inspect MockERC20 abi --json > abi/MockERC20.json
```

- Node/viem：把导出的 ABI JSON 作为 `as const` 或导入后 `parseAbi` 使用；
- Java/web3j：用 `web3j generate solidity` 或根据 ABI 生成合约 Wrapper 类；
- **集成原则**：ABI 跟合约一起版本管理，部署新合约时同步更新后端 ABI 和地址；后端启动时检查地址上是否有字节码，避免指到空地址。

### 关卡 5.1：导出 ABI + 独立脚本读一次合约（60 分钟）

**这一关不写服务端框架，只写一个脚本。** 新建 `services/contract-transfer-api/`：

```bash
mkdir -p services/contract-transfer-api
cd services/contract-transfer-api
npm init -y
npm install viem
```

写一个 `scripts/read-summary.mjs`（文件名随意），要求：

1. 从根目录 `.env.contracttransfer` 读取三个地址（先手写读取逻辑或用 dotenv）；
2. 用 viem `createPublicClient({ chain, transport: http(rpcUrl) })`；
3. 读 `FundReceiver.totalETHReceived()`、`owner()`、`ethBalance()`；读 `FundSender.ethBalance()`；
4. 打印结果。

运行：
```bash
node services/contract-transfer-api/scripts/read-summary.mjs
```
期望：打印的数字与页面一致。

**完成标志**：不启动前端，脚本就能读出合约状态；能说清“ABI + 地址 + RPC”三件事如何组成一次合约读取。

### 关卡 5.2：启动自检（配置集成）（40 分钟）

在同一脚本或新脚本里增加启动自检：

1. 调 `getChainId()`，确认等于 `.env.contracttransfer` 里的 `CONTRACT_TRANSFER_CHAIN_ID`（没有就补上）；
2. 调 `getCode(address)`，确认三个合约地址上都不是 `0x`；
3. 校验地址格式（用 viem 的 `getAddress`）；
4. 任何一项失败就打印清晰错误并退出，不要带着错误地址继续跑。

**完成标志**：故意把地址改错一位、改错 chainId，脚本能报出明确错误；改回来后正常。

### 关卡 5.3：只读 API 最小版（90 分钟）

用你熟悉的后端框架（Node 下可用 express / fastify / 原生 http 都行）只做 3 个接口：

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/api/health` | 服务存活、当前区块号、数据库是否可用 |
| GET | `/api/config` | 返回 chainId、三个合约地址、操作白名单 |
| GET | `/api/receiver/summary` | 读取 `totalETHReceived`、合约 ETH 余额、MTK 余额、owner |

动手要点：

- 只读接口只依赖 RPC，不依赖钱包私钥；
- 统一返回结构（如 `{ code, data, error }`）；
- 基础日志（请求路径、耗时、RPC 错误）；
- 先用 curl 自测：

```bash
curl -s http://127.0.0.1:3000/api/health
curl -s http://127.0.0.1:3000/api/receiver/summary
```

**完成标志**：3 个接口能用 curl 访问，结果与页面一致。

### 关卡 5.4：只读 API 扩展 + 输入校验（60 分钟）

1. 新增接口：
   - `GET /api/receiver/deposits/:address`：读 `ethDeposits(address)` 与 `tokenDeposits(token, address)`；
   - `GET /api/balance/:address`：查任意地址 ETH 余额（`getBalance`）；
2. 输入校验：地址格式、校验和（`getAddress`）、分页参数上限；
3. 加短 TTL 缓存（2~5 秒）和 RPC 超时，避免 RPC 被刷爆。

**完成标志**：传非法地址返回 400 和明确错误；合法请求有缓存效果（可打印命中日志验证）。

### 关卡 5.5：用脚本读事件日志（90 分钟，不建库）

先不写索引器，只写一个脚本 `scripts/list-events.mjs`：

1. 用 `publicClient.getLogs({ address: [sender, receiver, token], fromBlock, toBlock })`；
2. 用 ABI 解码 6 类事件：
   - `FundReceiver.Received(from, amount)`
   - `FundReceiver.TokenReceived(token, from, amount)`
   - `FundReceiver.Withdrawn(to, amount)`
   - `FundReceiver.TokenWithdrawn(token, to, amount)`
   - `FundSender.ETHSent(to, amount)`
   - `FundSender.ERC20Sent(token, to, amount)`
3. 打印每条日志的 `blockNumber`、`txHash`、`logIndex`、事件名和参数。

先在页面上做一笔阶段 1，再运行脚本，确认能看到 `Received`。

**完成标志**：脚本能正确解码并打印 6 类事件；能说出 `topics[0]` 是什么、为什么 `logIndex` 必须和 `txHash` 一起作为唯一键。

### 关卡 5.6：事件索引器 + SQLite（120~150 分钟）

把事件同步进数据库，这是后端最核心、最常被问的部分。

设计要点：

1. **游标表**：`indexer_cursor(chain_id, contract, last_block)`，每次处理完一批就更新；
2. **轮询循环**：`getBlockNumber()` → 计算 `到 latest - confirmations` 的安全区块（本地 Anvil 可设 0，Sepolia 建议 2~12）→ `getLogs({ address, fromBlock, toBlock })`；
3. **幂等落库**：事件表以 `(tx_hash, log_index)` 为唯一键，重复处理不能产生重复数据；
4. **字段落库**：`block_number`、`block_hash`、`tx_hash`、`log_index`、`event_name`、`from`、`to`、`token`、`amount`、原始 `data/topics`（便于排查）；
5. **重组处理**：记录处理过的 `block_hash`；下次轮询如果发现某块 hash 变了，回滚该块及之后的事件再重新拉取。至少要在文档里写清你的重组策略；
6. **进程入口**：先做成“跑一轮就退出”的命令（`node scripts/index-once.mjs`），跑通后再包成循环。

验证：
```bash
# 1. 在页面做一笔阶段 1，触发 Received 事件
# 2. 跑一轮索引
node services/contract-transfer-api/scripts/index-once.mjs
# 3. 查询 sqlite
sqlite3 services/contract-transfer-api/data/index.db "select event_name, from_addr, amount from events order by id desc limit 5;"
# 4. 再跑一轮，确认行数没增加
```

**完成标志**：事件已入库；重复运行不产生重复行；表结构里有 `(tx_hash, log_index)` 唯一约束。

### 关卡 5.7：事件查询接口（60 分钟）

1. 新增：
   - `GET /api/events?address=&event=&fromBlock=&toBlock=&page=&pageSize=`
   - `GET /api/tx/:hash/events`
2. 从数据库查，不走 RPC；
3. 分页参数有上限（比如 `pageSize <= 100`）。

```bash
curl -s 'http://127.0.0.1:3000/api/events?event=Received&pageSize=10'
```

**完成标志**：能用 curl 按地址/事件查到完整流水；能说出“直接查 RPC 日志”和“查本地索引库”各自的取舍。

### 关卡 5.8：事件索引器常驻 + 优雅退出（60 分钟）

1. 把“跑一轮”改成后台定时循环（如每 3~5 秒轮询一次）；
2. 支持 `SIGINT` / `SIGTERM` 优雅退出：停止轮询、保存游标、关闭数据库；
3. 记录轮询日志（上次处理区块、本次处理条数、错误）。

**完成标志**：`Ctrl+C` 后进程干净退出，下次启动从游标继续；重复启动不重复入库。

### 关卡 5.9：服务端交易提交最小版（120 分钟）

先只做“服务端发一笔 `depositETH`”，流程拆开理解：

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| POST | `/api/tx/deposit-eth` | 用服务端钱包调用 `depositETH`，请求体带 amount（wei） |
| GET | `/api/tx/:hash` | 查询交易状态：pending / confirmed / failed / reverted |

第一版要点：

1. **密钥管理**：服务端私钥只从环境变量或密钥管理服务读取，绝不写入代码、日志、接口返回；本地学习用 Anvil 测试私钥；生产必须是专门的、余额有限的热钱包；
2. **参数校验**：金额为非负整数、不超过上限；
3. **先模拟后发送**：用 `simulateContract` / `eth_call` 预估会不会 revert，再估算 gas 并加 buffer；
4. **发送并等回执**：`writeContract` → 拿 txHash → 入库 → `waitForTransactionReceipt` → 更新状态；
5. **状态查询接口**：从数据库或链上查状态。

```bash
curl -s -X POST http://127.0.0.1:3000/api/tx/deposit-eth \
  -H 'Content-Type: application/json' \
  -d '{"amountWei":"10000000000000000"}'
```

**完成标志**：接口返回 txHash；查状态最终是 confirmed；合约 `totalETHReceived` 增加；服务端日志与响应中搜不到私钥。

### 关卡 5.10：交易提交工程化（120 分钟）

在 5.9 的基础上逐项加能力，**一次加一项，每项都能单独测**：

1. **操作白名单**：后端只允许调用约定好的函数（如 `depositETH`、`sendETH`），不能透传任意 calldata；
2. **nonce 管理**：同一时间只允许一笔交易使用同一个 nonce；并发提交要串行化/加锁，否则会 nonce 冲突；
3. **幂等**：要求客户端传 `Idempotency-Key` 请求头，落库唯一约束，重复请求直接返回同一 txHash；
4. **错误解码**：捕获 revert，用 ABI 解码自定义 error，映射成可读业务错误；
5. **重试与替换**：确认超时先查交易是否还在 pending；不要盲目重发导致双花，替换交易要复用 same nonce 并提高 gas（文档写清策略，代码可只实现基础版）。

验证：

- 同 `Idempotency-Key` 调两次 → 返回同一 txHash，链上只多一笔；
- 非 owner 调 `withdrawETH` → 返回可读错误，不进入无限重试；
- 余额不足 → 发送前模拟就拦截，不广播。

**完成标志**：以上三个失败/幂等场景都能演示；能说清“服务端钱包和 MetaMask 钱包的职责差异”。

### 关卡 5.11：对账与一致性（60 分钟）

链是唯一事实来源，数据库只是链上数据的投影。写一个对账脚本：

- 重新读取关键链上状态（`totalETHReceived`、`ethDeposits`、`tokenDeposits`、合约余额）；
- 与数据库按事件聚合出来的数值比较；
- 不一致时输出差异区块范围，并触发重新索引；
- 在文档里写明：为什么要等确认数、重组窗口是什么、数据库要不要存“待确认”状态。

```bash
node services/contract-transfer-api/scripts/reconcile.mjs
```

**完成标志**：正常情况差值为 0；人为删掉一条事件后能报出差异。

### 关卡 5.12：测试分层 + 集成测试矩阵（120 分钟）

这是“后端与合约集成”最值得写进作品集的部分。

测试分层：

- **单元测试**：地址校验、参数校验、事件解码（用固定 logs 样本）、幂等键逻辑、重组回滚逻辑；
- **集成测试**：启动 Anvil + 部署合约 → 启动服务 → 调 API 或发链上交易 → 断言数据库与链上状态一致；
- **端到端脚本**：建议新增 `verify/backend/verify_api.cjs`，自动完成“部署 → 启服务 → 调接口 → 发交易 → 查流水 → 对账”，作为后续修改的回归保障；
- 保留现有 `verify/frontend/verify_web3_page.cjs` 不回归。

集成测试矩阵（尽量自动化）：

| 场景 | 后端入口 | 合约行为 | 断言 |
| --- | --- | --- | --- |
| 读取初始状态 | `GET /api/receiver/summary` | `totalETHReceived`、`owner` | 与链上调用结果一致 |
| 服务端存款 | `POST /api/tx/deposit-eth` | `depositETH{value}` | 交易 confirmed；事件入库；余额变化正确 |
| 重复提交 | 同 `Idempotency-Key` 再调一次 | 不应产生第二笔交易 | 返回同一 txHash，链上只多一笔 |
| 非 owner 提现 | `POST /api/tx/withdraw-eth`（用非 owner 钱包） | `NotOwner` revert | 返回可读错误，不进入无限重试 |
| 余额不足 | 发送超过合约余额的 `sendETH` | `insufficient ETH` revert | 发送前模拟就拦截，不广播 |
| ERC20 授权划转 | 服务端或测试调用 `depositERC20To` | `approve` + `transferFrom` | 事件与 `tokenDeposits` 一致 |
| 索引器重启 | 重启服务再拉取 | 相同日志 | 数据库无重复行 |
| 对账 | 跑对账任务 | 链上状态 | 差值应为 0 |

联调建议：

- 每次联调先用 `./deploy-contract-transfer.sh --persist-state` 起一个固定的本地链并记录合约地址，避免每次重启地址都变；
- 后端加载地址后，先调用 `eth_chainId` 和 `eth_getCode` 做启动自检；
- 用 `forge test` 验证合约行为，用后端集成测试验证“后端看到的合约行为”，两端互相印证；
- 失败场景要主动造（非 owner、余额不足、未授权、非法参数），不要只测成功路径。

**完成标志**：清单全部打勾：

- [ ] 集成地图中 7 条链路都能在代码里找到对应实现；
- [ ] ABI 从 Foundry 产物导出并有固定位置，后端启动时校验链 ID 与合约地址；
- [ ] 只读 API 可用，`curl` 返回与页面一致的链上状态；
- [ ] 索引器能把 6 类事件写入数据库，重复启动不重复写入，能按地址/事件查询；
- [ ] 交易提交接口有幂等、先模拟、nonce 串行化、状态查询；
- [ ] 对账脚本能比较链上与库内数据并给出差异；
- [ ] 集成测试矩阵中的场景都有对应测试或脚本，且全部通过；
- [ ] 后端单元/集成测试通过，端到端验证脚本通过；
- [ ] 文档中新增“后端服务设计”一节：架构图、接口表、表结构、失败场景、重组策略、密钥安全说明。

---

## 阶段 6：前端最小必要（3 关，约 2~3 天）

**目标**：作为后端开发，前端只学对工作有用的部分：能看懂现有页面怎么调合约、能把页面接上你的后端 API、能解释钱包和链的区别。**不要求重写 React/wagmi 工程。**

### 关卡 6.1：读懂现有页面（60 分钟）

1. 打开 `docs/ContractTransfer_Web3.html`，只读这几个部分：配置加载、`window.ethereum` 连接、读 RPC、发交易、轮询刷新、确认框；
2. 在笔记里画出“点击阶段 1 按钮 → 确认框 → 小狐狸 → 链 → 页面刷新”的时序；
3. 跑一次 `node verify/frontend/verify_web3_page.cjs`，确认 140 项通过。

**完成标志**：能说出页面里哪段代码对应“读”、哪段对应“写”。

### 关卡 6.2：给页面接一个后端视图（90 分钟）

1. 在现有页面上加一个“后端视图”小块（或另开一个极简 HTML）：调用 `/api/receiver/summary` 和 `/api/events`，把后端索引出的流水展示出来；
2. 处理 CORS 和接口报错（后端没启动时页面要提示，不要白屏）；
3. 理解并记录：哪些数据适合前端直接读 RPC、哪些适合走后端 API（历史流水、聚合统计、需要鉴权的操作）。

**完成标志**：页面能展示后端 API 的数据；后端未启动时有友好提示。

### 关卡 6.3：回归与记录（30 分钟）

1. 保持 `node verify/frontend/verify_web3_page.cjs` 140 项通过（如果改了页面，同步补验证项）；
2. 文档记录接口对接方式和跨域（CORS）配置；
3. 明确不用深入的部分：React/Vue 工程化、钱包连接聚合、重做折线图组件等，除非以后岗位明确要求。

**完成标志**：现有页面正常，验证脚本全部通过；能说清“前端直连 RPC”和“前端调后端 API”各自的适用场景。

---

## 阶段 7：协议标准与签名（按需选学，3 关）

**目标**：优先学与后端关系最密切的标准：签名验证、Permit、事件/索引；NFT 等标准了解即可。

| 优先级 | 主题 | 为什么对后端重要 | 练习 |
| --- | --- | --- | --- |
| 高 | EIP-712 签名登录/白名单 | 后端签发 nonce，用户钱包签名，后端验签，类似 Web3 登录 | 合约 `verify` + 后端验签接口 + nonce 防重放 |
| 高 | ERC20 Permit (EIP-2612) | 用户离线签名授权，由后端/中继者代提交，减少用户交易 | 合约 `permit` + 后端 relayer 调用 |
| 中 | 事件索引 / The Graph | 索引器方案的行业工具，了解子图与自建索引的取舍 | 写一个简单 subgraph 或对比文档 |
| 低（选学） | ERC721 / ERC1155 | 了解标准接口和安全转账即可，不必深挖 | 写一个最小 NFT 铸造合约 + 测试 |
| 低（选学） | Fork 上交互 DeFi | 了解授权、滑点、常见协议接口 | 在 fork 测试里调用一个 Router 或 Pool |

**完成标志**：

- [ ] 至少完成 EIP-712 练习（合约 + 后端验签 + 防重放测试）；
- [ ] 了解 Permit 的流程和适用场景；
- [ ] 文档中写清“签名不等于交易”“签名可以离线，广播才上链”的区别。

---

## 阶段 8：作品集与求职准备（3 关）

**目标**：把“合约 + 后端链上服务 + 最小前端”整理成能让面试官快速理解的作品，重点突出后端工程能力。

### 8.1 仓库整理（60 分钟）

- `README.md` 顶部用 5 行说明“这个项目是什么、怎么跑、演示方式”；
- 结构上明确两层：`教学示例（合约 + 单页前端）` 与 `后端服务（索引器 + API + 交易提交）`；
- 确保 `make test`、`./deploy-contract-transfer.sh --ci`、`forge test`、后端测试在干净环境可复现（CI 覆盖）；
- 不要把私钥、RPC Key、测试网密钥提交到仓库，`.env*` 文件只保留 `.example`。

### 8.2 演示与讲解（90 分钟）

录一段 3~5 分钟演示：部署 → 索引器同步 → `curl` 查 API → 提交一笔交易 → 查询交易状态和事件流水 → 对账 → 展示失败场景（非 owner、余额不足、幂等重复请求）。

准备 10 个能答得滚瓜烂熟的问题：

1. `msg.sender` 在合约调用合约时是谁？
2. 为什么推荐 `call{value}` 而不是 `transfer` / `send`？
3. 重入攻击的触发条件是什么？`nonReentrant` 怎么防？
4. `approve` + `transferFrom` 的两步分别验证什么？
5. 部署在合约里的余额和 `totalETHReceived` 为什么可能不相等？
6. MetaMask 的签名和链上交易是什么关系？
7. 交易失败（revert）时 gas 会退吗？为什么？
8. 后端索引器为什么要等待确认数？遇到区块重组（reorg）怎么处理？
9. 服务端提交交易时，nonce 冲突、重复提交、超时重试分别怎么处理？
10. 为什么后端不能信任前端传来的金额和地址？为什么不能把任意 calldata 透传给节点？

### 8.3 简历写法（30 分钟）

可写成类似：

> 基于 Foundry 的合约转账与链上服务项目：实现 `FundSender` / `FundReceiver` 两合约，覆盖 ETH/ERC20 转账、合约调用合约、授权划转与权限提现；使用 Node.js + viem 构建事件索引器、只读查询 API 与服务端交易提交服务，支持幂等、nonce 串行化、交易状态跟踪与链上对账；合约测试 26+ 项（含 Fuzz/不变量），后端单元/集成测试与一键部署验证脚本接入 CI。

（数字和组件按你实际完成情况修改，不要写没做过的。）

---

## 附录 A：常用命令速查

```bash
# 合约测试
forge test -vv
forge test --match-contract ContractTransferTest -vv
forge test --match-test testStage1_EOADepositETH -vvv   # 卡住时只跑一个测试
forge test --gas-report
forge coverage --report summary

# 前端独立验证（保持回归）
node verify/frontend/verify_web3_page.cjs

# 一键部署 + 验证（CI 模式，结束后关闭服务）
./deploy-contract-transfer.sh --ci

# 本地常驻（带状态持久化）
./deploy-contract-transfer.sh --persist-state
./deploy-contract-transfer.sh --reuse
./deploy-contract-transfer.sh --stop

# 格式与静态检查
forge fmt --check
slither .

# 查 RPC（本地 Anvil 示例）
curl -s -X POST -H "Content-Type: application/json" \
  --data '{"jsonrpc":"2.0","method":"eth_blockNumber","params":[],"id":1}' \
  http://127.0.0.1:8545

# Sepolia 部署（示例，变量需自己准备好）
forge script script/DeployContractTransfer.s.sol --rpc-url $SEPOLIA_RPC_URL --broadcast --verify

# 后端服务（阶段 5 新建后按你的项目实际脚本填写，示例）
# npm run dev          # 启动 API + 索引器
# npm test             # 单元测试
# npm run test:integration  # 基于 Anvil 的集成测试
# node verify/backend/verify_api.cjs
```

## 附录 B：常见坑

1. **私钥永远不进 Git、不进前端**：本地 Anvil 私钥只用于本地学习；测试网用独立钱包，密钥放本地 gitignored 文件；服务端钱包单独管理，最好用专门的小额热钱包。
2. **`file://` 打不开前端配置**：页面通过 `fetch` 读取 `.env.contracttransfer`，必须用 HTTP 服务（`./deploy-contract-transfer.sh` 已自动启动）。
3. **改了合约要重新部署**：地址会变，旧 `.env.contracttransfer`、后端数据库里的旧事件、浏览器里的 localStorage 折线图不会自动对应新合约，必要时清空重来。
4. **升级 solc 版本**：OpenZeppelin v5 需要 0.8.20+；升级后要重跑全部测试和部署脚本。
5. **测试里 `vm.deal` 与真实转账不同**：`vm.deal` 直接改余额，不走 `receive()`，涉及 `receive()` 的测试要用真实 `call` 或 `vm.prank` + 转账。
6. **Fork 测试依赖 RPC**：不要把 RPC key 写进仓库；在 CI 里可以选择跳过 Fork 测试，或使用 GitHub Secrets。
7. **索引器幂等**：必须用 `(txHash, logIndex)` 做唯一键；否则重启或重复拉取会翻倍。
8. **重组（reorg）**：不要一看到新区块就当成最终结果；等确认数，并保留根据 `blockHash` 回滚重拉的能力。
9. **nonce 并发**：后端同时发多笔交易必须串行化/加锁，或者自己维护 nonce 分配器，否则会互相覆盖或卡住。
10. **不要透传任意 calldata**：服务端签名钱包只能调用白名单函数并校验参数，否则等于把钱包交给调用方。
11. **不要在日志里打印私钥、助记词、完整签名原文或带 key 的 RPC URL**。
12. **卡住不要硬耗**：先只跑最小复现，30 分钟没结论就记录后跳过，回头再看往往更快。

## 附录 C：练习记录（每完成一关就补充）

> 记录时多写一列“我原本不清楚的点 / AI 出题答错的点”，方便回头复习。

| 日期 | 关卡 | 做了什么 | 验证命令与结果 | 我仍不清楚的点 | 文档位置 |
| --- | --- | --- | --- | --- | --- |
| | 阶段 0 | 环境与 curl 热身 | `forge test`；`eth_blockNumber` | | |
| | 阶段 1 | 复盘 7 个阶段并填表 | `forge test` 通过；前端 140 项通过 | | Guide 5.9 / 5.11 / 5.12 |
| | 2.1 | 审查清单 | | | |
| | 2.2 | 手写 Ownable | `forge test` | | |
| | 2.3 | FundSender 权限 | `forge test` | | |
| | 2.4 | 手写 ReentrancyGuard | `forge test` | | |
| | 2.5 | 重入攻击测试 | `forge test` | | |
| | 2.6 | 自定义错误 | `forge test` | | |
| | 2.7 | OpenZeppelin | `forge test` | | |
| | 2.8 | 静态分析 + 安全文档 | `forge fmt --check` | | |
| | 3.1 | 事件断言 | `forge test` | | |
| | 3.2 | 覆盖率与 Gas | `forge coverage` | | |
| | 3.3 | 不变量入门 | `forge test --match-path ...` | | |
| | 3.4 | 破坏性验证 + 余额守恒 | `forge test` | | |
| | 4.1~4.6 | Sepolia 部署、验证、实操 | Etherscan 链接 | | |
| | 5.1 | ABI + 独立读脚本 | `node read-summary.mjs` | | |
| | 5.2 | 启动自检 | 故意改错地址报错 | | |
| | 5.3~5.4 | 只读 API + 校验缓存 | `curl` | | |
| | 5.5 | 脚本读事件 | `node list-events.mjs` | | |
| | 5.6~5.8 | 索引器、查询接口、常驻 | 查库/重启验证 | | |
| | 5.9~5.10 | 交易提交 + 工程化 | 幂等/失败/状态 | | |
| | 5.11 | 对账 | `node reconcile.mjs` | | |
| | 5.12 | 测试分层 + 集成矩阵 | 测试全部通过 | | |
| | 6.1~6.3 | 前端最小对接与回归 | 140 项通过 | | |
| | 7 | 协议标准（选学） | | | |
| | 8 | README / 演示 / 简历 | | | |

---

## 附录 D：新会话接续手册（交接清单）

> 新开对话时，把这一节的内容和下面“给我自己的开场白”复制给 AI，就能快速接上。最后更新：2026-12-25。

### D.1 项目与分支状态

- 仓库根目录：`/Users/dulu/IdeaProjects/git5370/Foundry-Study`
- 当前分支：`feature/transaction`
- 最近已提交：`45d909c feat: add MetaMask frontend, deploy script and standalone verification for ContractTransfer`
- 工作区未提交的改动（不要误以为已经提交，也不要擅自 commit/push，先确认）：
  - 已修改：`.github/workflows/foundry.yml`、`.gitignore`、`Makefile`、`docs/ContractTransfer_Guide.md`、`docs/ContractTransfer_Web3.html`、`verify/frontend/verify_web3_page.cjs`
  - 未跟踪：`deploy-contract-transfer.sh`、`docs/ContractTransfer_NextSteps.md`、`docs/images/`、`.claude/`
- 提交信息如需署名，按当前会话系统提醒中的署名格式追加。

### D.2 本地运行状态（临时信息，重启后可能失效）

- 本地链：Anvil `http://127.0.0.1:8545`，Chain ID 31337（如果服务已停，按 D.3 重启）
- 静态页面：`http://127.0.0.1:8080/docs/ContractTransfer_Web3.html`
- 当前本地合约地址（来自 `.env.contracttransfer`，重新 `--fresh` 部署会变化）：

  | 合约 | 地址 |
  | --- | --- |
  | MockERC20 | `0x5FbDB2315678afecb367f032d93F642f64180aa3` |
  | FundSender | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` |
  | FundReceiver | `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0` |

- MetaMask 已导入 Anvil #0（owner）账户，页面上已手动完成过阶段 1/2/3；之后每次运行前端验证脚本也会真实产生交易并改变本地链余额。
- 前端验证现状：`node verify/frontend/verify_web3_page.cjs` 通过 **140 项，失败 0 项**。

### D.3 常用恢复命令

```bash
# 1. 查看自测是否仍然通过
forge test -vv
node verify/frontend/verify_web3_page.cjs

# 2. 启动本地链 + 部署合约 + 启动页面（保留链状态）
./deploy-contract-transfer.sh --persist-state

# 2b. 彻底重启：停止旧进程，启动全新的 Anvil（清空链上状态）并重新部署 + 验证
#     注意：重启后先在 MetaMask「设置 → 高级 → 清除活动标签页数据」，否则交易会因旧 nonce 卡在队列
./deploy-contract-transfer.sh --fresh

# 3. 已保存过状态时，复用同一批合约地址（不重复部署）
./deploy-contract-transfer.sh --persist-state --reuse

# 4. 停止本地服务
./deploy-contract-transfer.sh --stop

# 5. CI 模式（自动部署、验证、关闭服务）
./deploy-contract-transfer.sh --ci
```

### D.4 已完成的功能与文档位置

| 内容 | 文档位置 |
| --- | --- |
| 合约设计、7 个阶段调用方式 | `docs/ContractTransfer_Guide.md` 第 2~4 节 |
| 钱包 / 账户地址 / 合约地址 / FundSender 关系图（图解 + Mermaid + 术语表） | `docs/ContractTransfer_Guide.md` 2.1 节；网页顶部 `#interactionDiagramCard` |
| 按钮触发与点击折线图圆点的动态资金流向 / 数据流向渲染 | `docs/ContractTransfer_Guide.md` 5.3 节；网页 `#flowLive` |
| 前端页面使用、自动刷新、确认框、变化面板、三图折线图 | `docs/ContractTransfer_Guide.md` 5.2~5.4 |
| 无 MetaMask 的前端验证脚本 | `docs/ContractTransfer_Guide.md` 5.6 |
| 一键部署脚本与 GitHub Actions | `docs/ContractTransfer_Guide.md` 5.7 |
| 数据存在哪里 & 小狐狸如何与合约交互 | `docs/ContractTransfer_Guide.md` 5.8 |
| 阶段 1/2/3 实操与资金流向、截图 | `docs/ContractTransfer_Guide.md` 5.9~5.12、`docs/images/contract-transfer/` |
| 下一步学习路线图（细分关卡、后端优先） | 本文档 `docs/ContractTransfer_NextSteps.md` |

### D.5 新会话开场白（复制给 AI）

> 我在学习 Foundry/Solidity，目前是后端开发，编码很多是 AI 辅助，请把我当成初学者，讲解要一步一步、给可执行的命令和验收标准。先读 `docs/ContractTransfer_NextSteps.md`（尤其是 0.4 防假懂约定、附录 D 交接清单）和 `docs/ContractTransfer_Guide.md` 相关章节。我的长期要求：任何变更都要明确文档；测试链环境自测通过；前后端交互调用点要有完整注释和参数说明；文档先行。接下来我想从【关卡号】开始，请先用 3 个问题测试我是否理解，再讲步骤和验证方法。

### D.6 未决事项 / 下次可以继续的入口

- [ ] 用户尚未决定是否提交/推送上述未提交改动；如需提交，先重跑 `node verify/frontend/verify_web3_page.cjs` 确认 140 项通过。
- [ ] 用户尚未开始阶段 0 的任何关卡；下次可直接从阶段 0.1 开始。
- [ ] 本地服务如已停止，用 D.3 的命令恢复；如果 `.env.contracttransfer` 与页面不一致，重新部署并清空浏览器 localStorage 折线图记录。
- [ ] 如果点按钮后日志只显示“发送中...”而小狐狸没有弹窗：先看页面是否提示解锁 / 刷新页面重连（发交易前有 `checkMetaMaskReady` 预检）；仍未弹窗时，刷新页面（Cmd+Shift+R）后重新点「连接 MetaMask」；MetaMask 刚重装或长时间未用锁定时，先点小狐狸图标输入密码解锁。
- [ ] 如果重启 Anvil 后 MetaMask 交易卡在“队列中”：页面已自动把链上最新 nonce 传给交易；若 MetaMask 里仍有旧的“待处理”交易，在 MetaMask「设置 → 高级 → 清除活动标签页数据」清掉后刷新页面重新连接。
- [ ] 不要擅自部署到 Sepolia、不要提交私钥或真实资产密钥、不要在主网花钱。

---

> 建议：从**阶段 0** 开始，一关一关推进，不要跳关。每完成一关就提交一次 commit，并在提交信息里写清楚“改了什么 + 怎么验证的”。遇到不懂的先查 `docs/ContractTransfer_Guide.md` 对应章节，再动手。实在卡住超过 30 分钟，就记入练习记录后先跳过，保持推进节奏。新会话请先看**附录 D**，里面有项目现状、恢复命令和可直接复制的开场白。
