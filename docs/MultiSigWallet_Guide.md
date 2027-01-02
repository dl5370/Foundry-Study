# MultiSigWallet 多签钱包指南

本文档是根目录 [README](../README.md) 中多签钱包部分的完整展开：交互式模拟器、合约与测试文件说明、交易流程图、用例图 / 泳道图、验证方法、审核发现与漏洞清单。

> 一句话理解：**多签钱包 = 一个需要多人共同同意才能花钱的保险箱。** 本项目示例为 3 个 owner（Alice、Bob、Carol）、2/3 阈值：`submitTransaction` 发起提议 → owner 们 `confirmTransaction` 确认（发起人如要投票也需单独确认）→ 达到阈值后 `executeTransaction` 执行；执行前可 `revokeConfirmation` 撤销。

## 多签交互全景

按[快速开始](../QUICK_START.md)启动后，打开 [Web3 全景](http://127.0.0.1:8080/docs/MultiSigWallet_Web3.html#flow)。这是连接本地链的页面。下文的静态模拟器独立运行，模拟结果不会写入 Anvil。

### 谁在签名，谁在保管和转账

| 角色 | 在哪里核对 | 在这笔交易中做什么 |
|---|---|---|
| MetaMask 小狐狸 | 浏览器侧栏及全景的请求状态 | 管理账户、展示请求、签名并广播。插件本身没有单独的收款地址 |
| 当前账户 | 全景的完整外部账户地址 | 用自己的地址调用合约，支付 ETH 网络费。切换账户会改变发送者和该账户的 Nonce |
| 三名所有者 | 图左侧的地址和确认标记 | 每人对同一提案最多保留一票。撤销只移除调用者自己的确认 |
| 多签钱包 | MultiSigWallet 合约地址 | 该地址就是钱包地址。合约保存提案、确认集合和执行标记，达到门槛后允许所有者执行 |
| 代币合约 | MockERC20 合约地址 | 保存每个地址的 MTK 余额。执行时多签合约调用它的 transfer，实际划转由 Transfer 事件记录 |
| 收款方 | 图右侧的地址 | 接收 MTK。收款方也可以是所有者，收款身份不会增加确认票数 |

例如，Alice 在小狐狸里签名调用 confirmTransaction，链上增加一票，支付费用的是 Alice 的 ETH 账户。执行时，由发送执行请求的所有者支付 Gas，MTK 则从多签钱包地址对应的余额扣除。这里每一步确认都是独立的链上交易。

### 读懂图表

- **实时与回看**。顶部概览保持实时。图中选择提案或点交易列表行会同时设置操作 ID。自动刷新、提交成功和「跟随最新」不会改写操作 ID。点折线节点或下方步骤可回看历史，点「跟随最新」回到最新提案。回看不会重放交易，也不会修改实际操作表单的 ID。确认、撤销和执行前会显示网络 ID、账户、钱包、提案 ID、资产、收款方和金额。新提案编号由链上分配，提交后以回执为准。若账户或网络切换，请拒绝小狐狸里仍然打开的旧请求，核对后再操作。
- **横轴**按所选提案的事件顺序排列，间距不代表耗时。图下的 #19 等数字是区块号，顶部的 #0 是提案 ID。横轴以「提交前」为基准。
- **左轴**显示钱包与收款方的 MTK 余额，绿色代表钱包，蓝色代表收款方。**右轴**的橙色虚线表示确认人数。两条线重合时读各自的轴，精确数值见图下差额。
- **前后变化**按本笔交易的 Transfer 日志计算。其他提案或铸币也可能改变相邻节点之间的余额，因此核对单笔影响时看所选步骤的前后值。ETH 和其他代币的提案金额按各自单位展示，无法核实代币精度或符号时显示原始最小单位。非 MTK 提案不显示 MTK 余额曲线。默认曲线记录 MTK 和确认人数，其他指标通过图表右侧下拉框切换。
- **数据来源**。前台每 5 秒检查区块并监听合约事件。同一区块跳过合约刷新，有未结哈希时单独核对回执。即使没有新区块和待处理交易，前台也会约每 30 秒核对一次序号，面板显示上次核对时间。钱包与节点的差值不能当作排队笔数。隐藏标签页暂停定时刷新，重新显示后补查。全景按同一区块查询余额和确认状态，回看使用本地链事件。仅链 ID 31337 启用历史查询。若节点缺少历史日志，部分曲线或回放可能不可用。未上链的请求和回滚交易不会生成成功操作节点。

### 如何读交易进度与费用

- 进度栏跟踪本页发起的交易。钱包签名、广播和等待回执是浏览器能观测到的阶段。合约执行结果取自回执，无法直接观察节点内部执行的起止时刻。刷新后页面按链 ID、合约、发送账户恢复本浏览器保存的哈希，不会自动重发。每笔广播按链、钱包和哈希单独保存，待处理交易按发送账户隔离。同一浏览器、同一站点切换账户后仍能查询已记录的耗时。每个发送账户在该链和钱包下保留最近 100 条终态记录。浏览器禁用本地存储时仅在当前页面有效。
- 「Nonce 诊断」分别列出钱包返回的 pending 和本机节点的 pending。仅在本机页面、链 ID 和区块哈希匹配时对照 8545。「本页最近发送」是当前账户在此页面广播的序号。历史图里的 Nonce 属于对应步骤的发送者，切换发送人后不能把它当作同一账户的连续序列。
- 指标可切换为 Gas 用量、实际单价、单笔费用、累计费用、发送者 Nonce、观测耗时、钱包 ETH 和当前账户 ETH。点击「交易详情」可核对区块、发送者和完整哈希。单笔费用等于 Gas 用量乘实际单价。累计费用只统计该提案有对应成功事件的步骤，不含部署及失败交易。
- ETH 曲线取各步骤所在区块结束时的余额，同一区块的其他交易也会影响该值。观测耗时从浏览器收到广播哈希起算，到首次看到回执为止，关闭页面的时间也可能计入。没有观测记录或 RPC 不提供历史状态时显示缺失，不能解释为零。
- 历史回看会暂停操作区。点「跟随最新」后重新核对提案 ID。列表按每页 10 条倒序显示，日志保留最近 300 条，支持分类筛选。点击完整地址可复制，右上角可切换深浅主题。

### 一笔 250 MTK 提案的实测记录

以下来自本地 Web3 提案 #0。所有者 1 为 Alice，所有者 2 为 Bob，收款方是所有者 3 Carol。其他部署的区块号、交易 ID 和地址可能不同。下文的 100 MTK 流程图与独立脚本对账是其他示例。

| 区块 | 操作 | 确认票数 | 钱包 MTK | Carol MTK | 结果 |
|---|---|---|---|---|---|
| 19 | Alice 提交 | 0 → 0 | 1000 → 1000 | 0 → 0 | 提交不自动确认 |
| 20 | Alice 确认 | 0 → 1 | 1000 → 1000 | 0 → 0 | 还差一票 |
| 21 | Alice 撤销 | 1 → 0 | 1000 → 1000 | 0 → 0 | 提案仍保留 |
| 22 | Alice 再次确认 | 0 → 1 | 1000 → 1000 | 0 → 0 | 恢复一票 |
| 23 | Bob 确认 | 1 → 2 | 1000 → 1000 | 0 → 0 | 可执行，尚未划转 |
| 24 | Alice 执行 | 2 → 2 | 1000 → 750 | 0 → 250 | 已执行 |

本例中首次小狐狸请求因序号缺口未打包，移除排队请求后，提交、确认与撤销由 Anvil 测试账户完成，最终执行通过 MetaMask 完成。图中显示链上结果，不能仅凭事件判断使用了哪款签名工具。

### 等待、排障与代码入口

签名后出现哈希表示已广播。等待回执超过 30 秒时页面会提示核对 Nonce，继续等待原回执，不自动重发。见 [MetaMask 排障](../METAMASK_TROUBLESHOOTING.md)和[状态持久化](../PERSISTENT_DEPLOYMENT.md)。

| 文件 | 用途 |
|---|---|
| [Web3 页面](MultiSigWallet_Web3.html) | 连接账户、加载配置、轮询及操作表单 |
| [交易处理](multisig-transactions.js) | 发送前核对序号、等待提醒、识别回滚和替换 |
| [交互图](multisig-flow.js) 与 [样式](multisig-flow.css) | 查询链上状态、还原确认集合和余额、绘制联动曲线 |
| [前端回归测试](../test/multisig-ui.test.cjs) | 模拟等待和回放，使用 Node.js 内置测试运行器 |

## 🎮 交互式模拟器

在浏览器中实时体验多签钱包的完整流程：
- ✅ 模拟交易提交
- ✅ 多人签名确认
- ✅ 阈值达成事件通知
- ✅ 交易执行
- 📝 实时事件日志

### 如何打开模拟器

**方式 1：克隆到本地后双击文件**
```bash
# 克隆仓库
git clone --recurse-submodules https://github.com/dl5370/Foundry-Study.git
cd Foundry-Study

# 在 Finder 中找到 docs/MultiSigWallet_Simulator.html 文件，双击即可在浏览器中打开
```

**方式 2：使用命令行打开**
```bash
# macOS
open docs/MultiSigWallet_Simulator.html

# Linux
xdg-open docs/MultiSigWallet_Simulator.html

# Windows
start docs/MultiSigWallet_Simulator.html
```

**方式 3：拖放到浏览器**
- 直接将 `docs/MultiSigWallet_Simulator.html` 文件拖到浏览器窗口中

> **注意**：模拟器是纯静态 HTML 文件，无需安装依赖或启动服务器，下载后即可直接在浏览器中打开使用。

## 合约与测试文件说明（多签钱包）

### src/MultiSigWallet.sol
多签钱包智能合约，支持 ETH 和 ERC20：
- ✅ M-of-N 多签架构（可配置阈值）
- ✅ ETH 和 ERC20 代币转账支持
- ✅ 交易提交、确认、撤销、执行完整流程
- ✅ 透明的确认状态查询
- ✅ 阈值达成事件通知机制

### test/MultiSigWallet.t.sol
多签钱包核心功能测试：
- ✅ ETH 转账测试
- ✅ ERC20 转账测试
- ✅ 确认撤销测试
- ✅ 权限控制测试

### test/MultiSigWallet.demo.t.sol
完整的端对端演示测试，展示：
- ✅ 多签钱包的完整工作流程
- ✅ 从铸币到执行的全过程
- ✅ 通知机制的实际应用

### test/MultiSigWallet.Verification.t.sol
多签钱包验证测试套件（含 fuzz 与状态机不变量）：
- ✅ 构造函数参数校验、访问控制、确认/撤销/执行边界
- ✅ ETH / ERC20 成功与失败路径、重入测试
- ✅ 随机确认子集与随机确认/撤销序列的 fuzz 测试
- ✅ 资金守恒、确认计数一致等 6 条状态机不变量

### script/SimulateFullFlow.s.sol 与 script/VerifyFullFlow.s.sol
本地链上全流程验证脚本：
- ✅ `SimulateFullFlow`：在 Anvil 上广播完整多签流程（部署、存款、提交、确认、撤销、执行、异常预检）
- ✅ `VerifyFullFlow`：只读脚本，从 RPC 读取链上状态并逐项断言最终结果

## 多签钱包流程图

### 交易执行流程

下图展示了多签钱包的完整交易流程（GitHub 原生支持）：

```mermaid
sequenceDiagram
    participant Alice
    participant Bob
    participant Carol
    participant Wallet
    participant Token
    participant David

    rect rgb(200, 240, 200)
    Note over Alice,David: Init: Create Wallet (3 owners, 2-of-3)
    Alice->>Wallet: new MultiSigWallet([A,B,C], 2)
    end

    rect rgb(200, 240, 200)
    Note over Alice,Token: Step 1: Mint Token
    Alice->>Token: mint(wallet, 1000 MTK)
    Token->>Token: balanceOf[wallet] = 1000
    end

    rect rgb(200, 240, 200)
    Note over Alice,Wallet: Step 2: Alice Submit Transaction
    Alice->>Wallet: submitTransaction(token, David, 100e18, 0x)
    Note over Wallet: txId=0<br/>numConfirmations=0<br/>executed=false
    end

    rect rgb(200, 240, 200)
    Note over Bob,Wallet: Step 3: Bob Confirms (1/2)
    Bob->>Wallet: confirmTransaction(0)
    Note over Wallet: numConfirmations=1<br/>Need 1 more
    end

    rect rgb(240, 200, 200)
    Note over Carol,Wallet: Step 4: Carol Confirms (2/2) ⭐ THRESHOLD!
    Carol->>Wallet: confirmTransaction(0)
    Note over Wallet: numConfirmations=2<br/>Threshold Reached!<br/>Event: ConfirmationThresholdReached
    Wallet-->>Carol: ✅ Confirmed (2/2)
    end

    rect rgb(200, 200, 240)
    Note over Alice,Wallet: Step 5: Check If Ready
    Alice->>Wallet: isTransactionReady(0)
    Wallet-->>Alice: true
    end

    rect rgb(200, 240, 200)
    Note over Alice,David: Step 6: Execute Transaction
    Alice->>Wallet: executeTransaction(0)
    Wallet->>Token: transfer(David, 100e18)
    Token->>Token: Update balances and emit Transfer
    Note over Wallet: executed=true
    Wallet-->>Alice: ✅ Success
    end

    rect rgb(240, 240, 200)
    Note over Alice,David: Final State
    Note over Wallet: Wallet: 900 MTK
    Note over David: David: 100 MTK
    Note over Wallet: TX 0: executed ✓
    end
```

**流程说明：**
1. **初始化** - 创建 3 个所有者的钱包，设置 2/3 的签名阈值
2. **铸币** - 为钱包铸造 1000 MTK 代币
3. **提交交易** - Alice 提交转账 100 MTK 给 David 的交易（txId=0）
4. **Bob 确认** - 第一个确认者签名（1/2）
5. **Carol 确认** - 第二个确认者签名，达到阈值（2/2） ⭐ **触发通知事件**
6. **检查就绪状态** - `isTransactionReady()` 返回 `true`，交易已准备好执行
7. **执行交易** - Alice 执行交易，完成转账给 David
8. **最终状态** - 交易已执行，余额更新完成（Wallet: 900 MTK, David: 100 MTK）

## 🔍 验证指南（小白版）：用例图、泳道图与审核发现

> 这一节用**用例图**和**泳道图**讲清楚两件事：
> 1. 这个多签钱包项目到底是干什么的；
> 2. 如何检查权限、确认门槛和资金守恒，以及测试尚未覆盖的风险。
>
> 下面的图都是 Mermaid，在 GitHub 网页上可以直接渲染查看。

### 先用一句话理解这个项目

**多签钱包 = 一个需要多人共同同意才能花钱的保险箱。**

想象一家 3 个合伙人（Alice、Bob、Carol）的公司：

- 保险箱有 **3 把钥匙**，每人一把（`owners`）；
- 开保险箱要 **至少 2 个人**保留有效确认（可分别提交）（`required = 2`，即 2/3 多签）；
- 把钱花出去前要经过三步：**发起提议（submit）→ 别人确认（confirm）→ 达到人数后执行（execute）**；
- 确认之后、执行之前还可以**反悔撤销（revoke）**。

对应的合约、部署脚本和前端文件见上文「[合约与测试文件说明（多签钱包）](#合约与测试文件说明多签钱包)」以及 [README 项目文件说明](../README.md#项目文件说明)。

#### 关键名词速查

| 名词 | 含义 |
|---|---|
| `owner` | 有钥匙的人（钱包共有人） |
| `required` | 一笔交易至少需要几个 owner 确认才能执行（本项目是 2） |
| `txId` | 交易编号（第 0 笔、第 1 笔……） |
| `confirmTransaction` | 确认某笔交易；**提交交易本身不算确认**，发起人如要投票也需单独确认 |
| `revokeConfirmation` | 撤销自己的确认（执行前都可以撤） |
| `executeTransaction` | 达到确认数后真正把币转出去，每笔只能执行一次 |
| ETH / ERC20 | 两种钱：ETH 是链上原生币，ERC20 是代币（本项目用 MockERC20 演示） |

### 用例图：这个系统里有哪些角色、能做什么

```mermaid
flowchart LR
    subgraph Actors["👥 角色（谁在用）"]
        OWNER["🧑‍💼 钱包所有者 Owner<br/>Alice / Bob / Carol"]
        ANY["🙋 任何人（含收款人 Dave）"]
        DEV["🛠️ 部署者（开发者）"]
        VERIFIER["🔍 验证者 / 测试人员"]
    end

    subgraph SYSTEM["🏦 MultiSigWallet 多签钱包系统"]
        UC1(["存入 ETH（receive）"])
        UC2(["提交交易<br/>submitTransaction"])
        UC3(["确认交易<br/>confirmTransaction"])
        UC4(["撤销确认<br/>revokeConfirmation"])
        UC5(["执行交易<br/>executeTransaction"])
        UC6(["查询 owner / 交易 / 确认人"])
        UC7(["部署钱包与 MockERC20<br/>DeployMultiSig.s.sol"])
        UC8(["用 dApp 网页操作<br/>MultiSigWallet_Web3.html"])
        UC9(["运行自动化测试与链上模拟"])
        UC10(["校验资金守恒与访问控制"])
    end

    subgraph RULES["🔒 合约里内置的规则（每次操作都要满足）"]
        R1(["只有 owner 才能<br/>提交/确认/撤销/执行"])
        R2(["交易必须存在<br/>且尚未执行"])
        R3(["执行前确认数<br/>必须 ≥ required"])
        R4(["同一笔交易<br/>只能执行一次"])
    end

    OWNER --> UC2
    OWNER --> UC3
    OWNER --> UC4
    OWNER --> UC5
    OWNER --> UC6
    OWNER --> UC8
    ANY --> UC1
    ANY --> UC6
    DEV --> UC7
    VERIFIER --> UC9
    VERIFIER --> UC10

    UC2 -. "«include»" .-> R1
    UC3 -. "«include»" .-> R1
    UC3 -. "«include»" .-> R2
    UC4 -. "«include»" .-> R1
    UC5 -. "«include»" .-> R1
    UC5 -. "«include»" .-> R2
    UC5 -. "«include»" .-> R3
    UC5 -. "«include»" .-> R4
```

**看图要点（小白版）**
- 左边是"人"，中间是"系统能做的事"（椭圆），右边是合约里写死的规则；
- 只有 `owner` 才能动钱包里钱相关的操作；**任何人**都可以往钱包里存钱；
- `executeTransaction` 是最关键的一步，它必须同时满足 4 条规则：是 owner、交易存在且未执行、确认数够、且只执行一次——这也是本次验证的重点。

### 泳道图 A：一笔多签交易的一生（含撤销分支）

> 正常路径的详细时序请看上文「[多签钱包流程图](#多签钱包流程图)」；这张泳道图按"谁来做"划分角色，并补充了**撤销确认 / 重新确认**的分支。

每个框就是一条**泳道**，代表一个角色；箭头表示"这一步由谁做、做了什么"。

```mermaid
flowchart TB
    subgraph L_A["Alice · 提交并投票"]
        A1["提交提案，合约分配 ID 0"] --> A2["确认 #0，票数 0 → 1"]
    end
    subgraph L_B["Bob · 确认与撤销"]
        B1["确认 #0，票数 1 → 2"] --> B2{"执行前撤销吗？"}
        B2 -- "撤销" --> B3["撤销自己的票，票数 2 → 1"]
        B3 --> B4["Bob 重新确认，票数 1 → 2"]
    end
    subgraph L_C["Carol · 可补票或执行"]
        C0["Carol 首次确认，票数 1 → 2"]
        C1["调用 executeTransaction(0)"]
    end
    subgraph L_S["多签合约 · 执行检查"]
        S1{"调用者是所有者，提案存在、未执行且确认数足够？"}
        S1 -- "否" --> S2["拒绝执行，状态不变"]
        S1 -- "是" --> S3["标记 executed = true"]
        S3 --> S4{"ETH 调用或代币 transfer 成功？"}
        S4 -- "是" --> S5["发出 ExecuteTransaction 事件"]
        S4 -- "否" --> S6["整笔调用回滚，执行标记恢复"]
    end
    A2 --> B1
    B2 -- "保留确认" --> C1
    B3 -- "改由 Carol 补票" --> C0
    B4 --> C1
    C0 --> C1
    C1 --> S1
```

1. Alice 提交后确认一次，Bob 再确认一次，此时为 2 票。发起人没有自动获得一票，也可以由另外两人投票。
2. 若 Bob 在执行前撤销，只剩 Alice 的 1 票。Bob 可以重新确认，Carol 也可以首次确认。Alice 已有有效票，不能重复确认。
3. 达到门槛后任意所有者均可执行，图中选择 Carol。成功后无法继续确认、撤销或重复执行。外部转账失败时，执行标记随交易一起回滚。

### 泳道图 B：我们是怎么验证这个项目的

当前全仓 Forge 测试为 69 项，其中多签 36 项、ContractTransfer 26 项、Counter 7 项。另有七项 Node.js 前端回归测试。以下覆盖率和 18 笔广播是此前独立验证的一次记录，不代表每次运行 forge test 都会部署合约或重测覆盖率。

验证分四条泳道：**验证者负责设计和下结论**，**forge 负责自动化测试**，**Anvil 是真实的本地区块链**，**最后用完全独立的工具（Python + 裸 JSON-RPC）再核对一遍链上结果**。

```mermaid
flowchart TB
    subgraph V["🧑‍🔬 泳道 1：验证者"]
        direction LR
        V1["明确验证目标<br/>不变量 + 资金安全 + 权限"]
        V2["人工审查合约与部署脚本"]
        V3["设计验证方案<br/>（单元 / fuzz / 不变量 / 链上 E2E）"]
        V4["汇总结论与风险清单"]
    end

    subgraph F["⚒️ 泳道 2：forge 测试工具"]
        direction LR
        F1["forge build<br/>forge fmt --check"]
        F2["跑原有 12 个测试<br/>（建立基线）"]
        F3["新增 25 个验证用例<br/>+ 6 条状态机不变量"]
        F4["fuzz 200 次<br/>不变量 128 轮 × 深度 100"]
        F5["forge coverage<br/>检查覆盖率"]
    end

    subgraph N["⛓️ 泳道 3：Anvil 本地区块链"]
        direction LR
        N1["启动全新 Anvil<br/>127.0.0.1:8547"]
        N2["SimulateFullFlow 广播<br/>18 笔真实签名交易"]
        N3["部署 2/3 钱包 + MockERC20<br/>存入 5 ETH"]
        N4["tx0：1 ETH 给 Dave<br/>tx1：100 MTK 给 Dave"]
        N5["tx2：撤销后重新确认<br/>再次执行 0.5 ETH"]
        N6["异常预检：非 owner /<br/>重复执行 / 已执行后确认"]
    end

    subgraph R["🔍 泳道 4：独立核对（不依赖 forge 脚本）"]
        direction LR
        R1["VerifyFullFlow 只读脚本<br/>断言链上状态"]
        R2["Python + curl 裸 JSON-RPC<br/>查余额 / 回执 / 事件日志"]
        R3["得出结论<br/>核对测试与各项覆盖率<br/>18/18 交易成功"]
    end

    V1 --> V2 --> F1
    V2 --> V3 --> F3
    F1 --> F2 --> F3
    F3 --> F4 --> F5
    F5 --> N1
    N1 --> N2 --> N3 --> N4 --> N5 --> N6
    N6 --> R1 --> R2 --> R3
    R3 --> V4
    V3 --> V4
```

#### 每条泳道具体在干什么

| 泳道 | 做了什么 | 结果 |
|---|---|---|
| 验证者 | 先想清楚"什么算对"：只有 owner 能动钱、不到 2 人不能执行、每笔只能执行一次、钱包余额 = 存入 − 转出 | 形成 6 条不变量和 25 个测试点 |
| forge | 写测试、跑测试、随机 fuzz、状态机不变量、覆盖率 | 历史覆盖率记录为 `MultiSigWallet.sol` 行/语句/函数覆盖率 100%，分支 96.97% |
| Anvil | 起一条全新的本地链，用 4 个不同私钥真实发交易走完整流程 | 18 笔交易回执全部成功（status = 0x1），最终余额精确对账 |
| 独立核对 | 换一种工具（Python 直接调 JSON-RPC）读链上数据，避免"自己验证自己" | 钱包 3.5 ETH、Dave 净收 1.5 ETH、钱包 900 MTK、Dave 100 MTK、3 笔交易全部已执行 |

#### 链上模拟后的"对账表"

| 检查项 | 模拟前 | 模拟后 | 是否和预期一致 |
|---|---|---|---|
| 钱包 ETH | 0 | 3.5 ETH（存入 5 − 转出 1 − 0.5） | ✅ |
| Dave ETH | 10000 ETH（Anvil 默认） | 10001.5 ETH（+1.5） | ✅ |
| 钱包 MTK | 0 | 900（1000 − 100） | ✅ |
| Dave MTK | 0 | 100 | ✅ |
| 交易总数 | 0 | 3（全部 executed = true） | ✅ |
| 交易回执 | — | 18/18 成功 | ✅ |
| 事件日志 | — | 21 条，与操作一一对应 | ✅ |
| 异常操作 | — | 非 owner 提交、重复执行、执行后再确认均被合约拒绝 | ✅ |

### 审核发现与漏洞清单（按严重程度）

> 说明：本次验证**没有发现**能绕过 2/3 确认阈值、重复执行、非 owner 越权或余额错账的逻辑漏洞；下面列出的主要是"真实网络部署前必须处理的风险"和"设计取舍 / 代码小问题"。
>
> 等级定义：

| 等级 | 含义 |
|---|---|
| 🔴 高（High） | 可能导致资金被非预期的人转走，真实网络部署前必须修复或限制使用范围 |
| 🟠 中（Medium） | 功能受限或存在明确信任边界，需要知晓取舍并做防护 |
| 🟡 低（Low） | 不影响资金安全的小问题，建议后续改进 |
| 🔵 提示（Info） | 行为特征或工程事项，了解即可 |

#### 🔴 高

**H-1　部署脚本把 owner 硬编码成 Anvil 公开测试账户**
- 位置：`script/DeployMultiSig.s.sol` 第 17–20 行；`deploy.sh` 的 `deploy_sepolia()` 会优先选择这个脚本
- 问题：3 个 owner 写死为 Anvil 默认账户 #0/#1/#2，它们的私钥是全网公开的（本仓库和 Foundry 文档里都有）
- 小白解释：相当于保险箱的三把钥匙直接挂在网上，谁都能拿去开
- 证据：`deploy.sh` 中 `deploy_sepolia` 调用 `forge script script/DeployMultiSig.s.sol`，脚本里 owners 为常量
- 影响：在 Sepolia 或任何真实网络上部署后，任何人都能用公开私钥确认并转走钱包里的资产
- 建议：该脚本仅限本地 31337 链使用；真实网络部署前改为从环境变量读取 owner 地址，并在非 31337 链上禁止使用默认值

**H-2　`MockERC20.mint` 没有权限控制**
- 位置：`src/MockERC20.sol` 第 16 行
- 问题：任何人都能调用 `mint` 给自己增发任意数量的代币
- 小白解释：演示用的"假币"可以随便印
- 证据：测试 `test_MockERC20_OpenMintRisk` 固化了这一行为
- 影响：只适合本地演示；如果把它当作真实资产使用，代币价值可被任何人稀释
- 建议：需要"像真的"时改用 OpenZeppelin ERC20 + 仅部署者/owner 可 mint，或固定初始供应

#### 🟠 中

**M-1　只兼容标准 ERC20，不支持特殊代币**
- 位置：`src/MultiSigWallet.sol` 第 111–114 行（`IERC20(token).transfer(...)`）
- 问题：只调用 `transfer` 并检查返回值。USDT 这类"不返回 bool"的代币会解码失败而 revert；扣手续费（fee-on-transfer）代币会让收款方实际到账少于 `value`，而钱包账本仍按 `value` 记录
- 小白解释：钱包只会用"标准句式"命令代币转账，遇到说话不标准的代币就会失败或少转
- 建议：改用 `SafeERC20`；如果未来要支持扣费代币，需要按实际到账金额记账

**M-2　owner 名单部署后不可变，没有取消/暂停机制**
- 位置：`src/MultiSigWallet.sol` 构造函数第 55–66 行；合约中没有 addOwner / removeOwner / changeRequirement / cancel
- 问题：owner 私钥丢失或泄露时无法在合约内换人；已提交的交易没有"作废"操作，撤销只能减少当前票数，日后仍可能重新达到门槛
- 小白解释：钥匙丢了或出了内鬼，锁换不了；想撤回一笔提议只能大家都不去确认它
- 影响：属于固定委员会钱包的设计取舍；对长期管理的资金风险较高
- 建议：生产使用可参考 Gnosis Safe 的 owner 管理模块，或至少明确接受"owner 固定不变"这一前提

**M-3　ETH 分支可发起任意合约调用，且缺少目标/金额校验**
- 位置：`src/MultiSigWallet.sol` 第 72–83 行（提交）、第 107–110 行（执行时 `to.call{value}(data)`）
- 问题：达到 2/3 确认后可以对任意地址调用任意数据；提交时也不校验 `to != address(0)`、`value > 0`
- 小白解释：多签可以调用任何合约做任何事，包括把 ETH 转给零地址烧掉；安全完全依赖"2 个以上 owner 不会同时作恶或被盗"
- 影响：多签钱包的常规信任模型，但如果 owner 认知不足可能误操作
- 建议：如需更高保障，可加白名单/单笔限额/时间锁；前端和工具层可拦截零地址与零金额

**M-4　部署/同步脚本把网络硬编码为本地链**
- 位置：`deploy.sh` 的 `save_deployment_record()` 与 `sync_deployment_info()`（固定读取 `broadcast/DeployMultiSig.s.sol/31337/run-latest.json`，网络名固定为 `local`）
- 问题：Sepolia 流程不会自动同步前端配置。随后手动运行 sync 只会读取 31337 的广播记录，可能把本地地址写入前端配置
- 建议：把网络名和广播路径参数化，并在 sepolia 流程中单独校验

#### 🟡 低

| 编号 | 位置 | 问题 | 建议 |
|---|---|---|---|
| L-1 | `MultiSigWallet.sol:111-114` | ERC20 交易提交时填的 `data` 字段在执行时被静默忽略（只走 `transfer`） | 前端提示或合约层要求 ERC20 交易 `data` 为空 |
| L-2 | `MultiSigWallet.sol:12` | `ERC20Deposit` 事件声明了但从未 `emit`，钱包本身不发入账事件，需查看代币合约的 Transfer 日志 | 删除死代码或在收款/执行时补充事件 |
| L-3 | `MultiSigWallet.sol:125-130` | `getTransaction(txId)` 越界时抛 Panic（0x32），没有可读错误信息；`getConfirmations` 则有 `tx does not exist` | 统一加边界检查 |
| L-4 | `MultiSigWallet.sol:72-83` | 任一 owner 可无限提交交易（无上限/无押金），虽然达不到 2/3 就不会执行，但会让交易数组膨胀 | 治理层面约束，或加取消/清理机制 |
| L-5 | `MockERC20.sol:22-38` | `transfer`/`transferFrom` 允许转到零地址 | 仅演示用，无需修；真实代币应禁止零地址 |
| L-6 | 仓库配置 | 历史格式问题已复查，本地 `forge fmt --check` 通过 | 以当前工具链输出为准 |

#### 🔵 提示（行为特征，不是漏洞）

| 编号 | 说明 |
|---|---|
| I-1 | `submitTransaction` **不算一次确认**，发起人如要投票，需另外调用 `confirmTransaction` |
| I-2 | `ConfirmationThresholdReached` 事件在"撤销后重新凑够人数"时会再次触发：本次模拟 3 笔交易共触发 4 次（tx2 触发了 2 次）。前端监听应按"当前已达到阈值"处理，允许重复 |
| I-3 | `revokeConfirmation` 在执行前任何时刻都允许，包括已经达到阈值之后——这是刻意设计，用于给 owner 反悔空间 |
| I-4 | 已测试的重入场景中，合约先置 `executed = true` 再做外部调用（CEI 模式），恶意收款合约和恶意 owner 合约重入 `executeTransaction` 均被测试证明失败 |

#### 本次验证"没发现什么"（同样重要）

以下常见多签钱包漏洞类别均已用测试 + 不变量覆盖，未发现问题：

- 非 owner 提交 / 确认 / 撤销 / 执行（全部 `not owner`）
- 确认数不足时执行（`cannot execute tx`）
- 同一笔交易重复执行或执行后再次确认/撤销（`tx already executed`）
- 同一 owner 重复确认或撤销未确认的交易
- 交易失败（收款方拒收、余额不足、代币返回 false 或 revert）后状态是否脏掉——结论是整体回滚，`executed` 仍为 false、余额不变、确认记录保留
- 余额守恒：任意随机操作序列后"钱包余额 = 存入 − 已执行转出"恒成立
- 确认计数与确认者列表始终一致，且永远不超过 owner 人数

### 独立运行前端集成测试

在仓库根目录运行以下命令。测试需要 Node.js 20 或更新版本、Forge、Anvil 和 ethers v5。已有 ethers v5 时可直接用 ETHERS_PATH 指向它，跳过 npm 安装。

```bash
forge build
deps=$(mktemp -d)
npm install --prefix "$deps" --no-save ethers@5
ETHERS_PATH="$deps/node_modules/ethers" node verify/frontend/verify_multisig.cjs
```

[集成测试](../verify/frontend/verify_multisig.cjs)使用独立随机端口和临时节点，若存在本地快照则加载副本。它用模拟 DOM 调用真实页面函数，由临时节点的测试账户发送交易。覆盖并发提交时的操作 ID、签名前取消、账户切换、查询竞争、链回退、ETH 和两种代币精度、确认与撤销、余额、回执、图表、分页及空闲 RPC。测试会在临时节点上回退区块，重启临时进程并恢复广播前的状态，检查旧回执是否失效。此测试不操作浏览器扩展。

在上述命令末尾加 `--load` 可额外生成 100 和 1000 条链上提案，统计模拟 DOM 首屏耗时、Node 堆变化、日志查询和翻页请求数。翻页使用概览当前区块的快照，自动刷新时再同步到新块。

### 自己动手跑一遍验证

```bash
# 1. 编译 + 跑全部测试（含验证测试）
forge build
forge test
forge test --match-path 'test/*MultiSig*'
node --test test/multisig-ui.test.cjs

# 2. 查看覆盖率
forge coverage --report summary

# 3. 启动一条全新的本地链（另开一个终端）
anvil --host 127.0.0.1 --port 8547

# 4. 在新终端里广播完整业务流程（18 笔真实交易）
forge script script/SimulateFullFlow.s.sol --rpc-url http://127.0.0.1:8547 --broadcast

# 5. 只读校验链上最终状态（把部署脚本输出的两个地址填进去）
SIM_WALLET=0x5FbDB2315678afecb367f032d93F642f64180aa3 \
SIM_TOKEN=0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512 \
forge script script/VerifyFullFlow.s.sol --rpc-url http://127.0.0.1:8547
```

> 提示：步骤 4 的脚本使用的是 Anvil 自带的公开测试私钥，只能用于本地开发，**千万不要把真实资产打进这些账户**。
