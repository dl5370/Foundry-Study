# Foundry Web3 Development Environment

这是一个完整的 Foundry Web3 开发环境，用于智能合约的开发、测试和部署。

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
git clone <your-repo-url>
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

## 目录结构

```
Foundry-Study/
├── src/                           # 智能合约源代码
├── test/                          # 测试文件
│   └── MultiSigWallet.Verification.t.sol  # 多签钱包验证测试（单元 + fuzz + 不变量）
├── script/                        # 部署与验证脚本
│   ├── DeployMultiSig.s.sol      # 多签钱包部署脚本
│   ├── SimulateFullFlow.s.sol     # 本地完整流程模拟（真实交易）
│   └── VerifyFullFlow.s.sol       # 链上状态只读校验
├── lib/                           # 依赖库
├── docs/                          # 文档和前端
│   ├── MultiSigWallet_Simulator.html      # 模拟器
│   ├── MultiSigWallet_Web3.html           # Web3 dApp（实时合约交互）
│   └── MultiSigWallet_Flow.puml           # PlantUML 交易流程图源码
├── .github/
│   └── workflows/
│       └── foundry.yml            # GitHub Actions CI/CD 配置
├── Dockerfile                     # Docker 开发环境
├── docker-compose.yml             # Docker Compose 编排
├── foundry.toml                   # Foundry 配置文件
├── package.json                   # Node.js 项目配置
└── README.md                      # 项目文档
```

## 🚀 快速开始（三种方式）

选择最适合你的方式开始开发：

### 方式 1️⃣：GitHub Codespaces（推荐新人，零配置）

最简单的方式，无需安装任何东西！

1. 在本仓库首页点击 `Code` 按钮
2. 点击 `Codespaces` 选项卡
3. 点击 `Create codespace on feature/transaction`
4. 等待环境初始化（约 2 分钟）
5. 在终端中运行：

```bash
# 编译合约
forge build

# 运行测试
forge test

# 启动本地区块链
anvil
```

**优点**：✅ 零配置 | ✅ 浏览器中开发 | ✅ 免费额度充足

---

### 方式 2️⃣：Docker（推荐团队开发）

需要安装 Docker 和 Docker Compose，但完全避免本地环境配置。

**安装 Docker**（如果还没有）：
- [Docker Desktop - macOS/Windows](https://www.docker.com/products/docker-desktop)
- [Docker - Linux](https://docs.docker.com/engine/install/)

**启动开发环境**：

```bash
# 选项 A：仅启动开发容器
docker-compose run foundry-dev bash

# 选项 B：同时启动开发容器和 Anvil 区块链节点
docker-compose up
```

**在容器中运行命令**：

```bash
# 编译合约
forge build

# 运行测试
forge test

# 部署到 Anvil（如果启用了 anvil 服务）
forge script script/DeployMultiSig.s.sol --rpc-url http://anvil:8545 --broadcast
```

**优点**：✅ 一致的开发环境 | ✅ 适合团队 | ✅ 易于扩展

---

### 方式 3️⃣：本地安装（高级开发者）

需要在本地安装 Rust 和 Foundry。

#### 1. 安装 Foundry

如果还没有安装 Foundry，请运行：

```bash
curl -L https://foundry.paradigm.xyz | bash
foundryup
```

#### 2. 安装依赖

```bash
# 依赖已作为 git submodule 放在 lib/ 目录中
git submodule update --init --recursive
```

#### 3. 编译合约

```bash
forge build
```

#### 4. 运行测试

```bash
# 运行所有测试
forge test

# 运行特定测试文件
forge test --match-path test/Counter.t.sol

# 显示气体报告
forge test --gas-report

# Fuzz 测试（模糊测试）
forge test --match-test testFuzz
```

#### 5. 本地开发（可选）

启动本地 Anvil 节点：

```bash
anvil
```

在另一个终端部署合约：

```bash
forge script script/DeployMultiSig.s.sol --rpc-url localhost --broadcast
```

#### 6. 部署到测试网

> ⚠️ **安全警告（审核发现 H-1）**：`./deploy.sh sepolia` 当前会调用 `script/DeployMultiSig.s.sol`，该脚本把 3 个 owner 硬编码为 Anvil 的公开测试账户（私钥全网公开）。部署到 Sepolia 或任何真实网络后，任何人都能用公开私钥确认交易并转走钱包资产。**在部署脚本改为从环境变量读取 owner 地址之前，请勿在真实网络上使用该部署流程**，仅限本地 31337 链演示。详见 [审核发现与漏洞清单](#审核发现与漏洞清单按严重程度)。

首先配置环境变量：

```bash
# 第一次需要创建 .env 文件
cp .env.example .env

# 编辑配置文件（填入你的实际值）
nano .env
```

### 💾 持久部署（新功能！）

合约部署现在会自动保存到 `deployments/` 目录，支持历史管理和快速切换：

```bash
# 1. 部署合约（自动保存）
./deploy.sh local

# 输出会显示：
# ✅ 已保存部署到: deployments/local/latest.json
# ✅ 已创建历史记录: deployments/local/history/20250109-143022.json

# 2. 查看当前部署信息
./tools/current-deployment.sh

# 3. 查看部署历史
./tools/list-deployments.sh

# 4. 加载历史部署（如需恢复旧合约）
./tools/load-deployment.sh 20250109-140015.json
```

**快速参考**：
- ✅ 部署后自动保存合约地址到 `.env.deployed`
- ✅ 网页自动读取最新的合约地址
- ✅ 支持无缝切换历史部署版本

详见：[`PERSISTENT_DEPLOYMENT.md`](./PERSISTENT_DEPLOYMENT.md) 和 [`QUICK_REFERENCE.md`](./QUICK_REFERENCE.md)

---

使用一键部署脚本（推荐）：

```bash
# 部署到 Sepolia（自动检查 .env 配置）
./deploy.sh sepolia

# 脚本会自动：
# 1. 检查 .env 文件
# 2. 验证必需的环境变量
# 3. 运行测试
# 4. 部署合约
# 5. 验证合约（如果配置了 Etherscan API Key）
```

或使用 Makefile：

```bash
make deploy-sepolia
```

---

## 📋 CI/CD 自动化

本项目配置了 **GitHub Actions**，会自动在以下情况运行：

- 💾 **推送代码** - 自动运行测试和编译
- 📝 **提交 PR** - 自动验证代码质量
- ✅ **检查内容**：
  - 编译合约
  - 运行测试
  - 检查代码格式
  - 验证部署脚本

> ⚠️ **已知问题**：`forge fmt --check` 目前对 5 个历史文件（`src/MultiSigWallet.sol`、两个测试文件、两个部署脚本）报格式差异，因此"检查代码格式"步骤目前会失败。执行一次 `forge fmt` 即可修复（只影响格式，不改变逻辑）。

你可以在 **Actions** 标签页查看执行结果。

## 项目文件说明

### src/Counter.sol
示例智能合约，演示基本的合约编写：
- ✅ 状态变量管理
- ✅ 事件触发
- ✅ 访问控制修饰符示例
- ✅ 函数实现最佳实践

### test/Counter.t.sol
完整的测试套件，包括：
- ✅ 单元测试
- ✅ 异常处理测试
- ✅ Fuzz 测试（模糊测试）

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

### script/Deploy.s.sol
部署示例脚本，**只部署示例合约 `Counter`，与多签钱包无关**：
- ✅ 从环境变量 `PRIVATE_KEY` 读取部署私钥
- ✅ 不包含任何网络分支逻辑，搭配 `--rpc-url` 可用于本地 Anvil / 测试网 / 主网（需自行指定 RPC）

> 多签钱包的部署脚本是 `script/DeployMultiSig.s.sol`；在真实网络部署前请先阅读上文 [审核发现与漏洞清单](#审核发现与漏洞清单按严重程度) 中的 H-1。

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
    Alice->>Wallet: submitTransaction(MTK, David, 100)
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
    Wallet->>Token: transfer(100 to David)
    Token->>David: Receive 100 MTK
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
> 2. 我们是怎么一步步验证它"代码是对的、钱不会丢"的，以及审核发现了哪些分级风险。
>
> 下面的图都是 Mermaid，在 GitHub 网页上可以直接渲染查看。

### 先用一句话理解这个项目

**多签钱包 = 一个需要多人共同同意才能花钱的保险箱。**

想象一家 3 个合伙人（Alice、Bob、Carol）的公司：

- 保险箱有 **3 把钥匙**，每人一把（`owners`）；
- 开保险箱要 **至少 2 个人**同时同意（`required = 2`，即 2/3 多签）；
- 把钱花出去前要经过三步：**发起提议（submit）→ 别人确认（confirm）→ 达到人数后执行（execute）**；
- 确认之后、执行之前还可以**反悔撤销（revoke）**。

对应的合约、部署脚本和前端文件见上文「[项目文件说明](#项目文件说明)」。

#### 关键名词速查

| 名词 | 含义 |
|---|---|
| `owner` | 有钥匙的人（钱包共有人） |
| `required` | 一笔交易至少需要几个 owner 确认才能执行（本项目是 2） |
| `txId` | 交易编号（第 0 笔、第 1 笔……） |
| `confirmTransaction` | 确认某笔交易；**提交交易本身不算确认**，发起人也要单独确认 |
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
    subgraph L_A["🅰️ 泳道 1：Alice（owner / 提议人）"]
        direction LR
        A1["① 提交交易<br/>submitTransaction(txId=0)"]
        A2["② 确认交易<br/>confirmTransaction(0)"]
        A3["⑥ 重新确认交易<br/>confirmTransaction(0)"]
    end

    subgraph L_B["🅱️ 泳道 2：Bob（owner / 确认人）"]
        direction LR
        B1["③ 确认交易<br/>confirmTransaction(0)"]
        B2{"④ 是否反悔？"}
        B3["⑤ 撤销确认<br/>revokeConfirmation(0)"]
    end

    subgraph L_C["🅾️ 泳道 3：Carol（owner / 执行人）"]
        direction LR
        C1["⑦ 执行交易<br/>executeTransaction(0)"]
    end

    subgraph L_S["🏦 泳道 4：MultiSigWallet 合约 + 链上状态"]
        direction LR
        S1{"检查：调用者是 owner？"}
        S2{"交易已存在<br/>且未执行？"}
        S3{"确认数 ≥ required？"}
        S4["先标记 executed = true<br/>再转账（防重入）"]
        S5["ETH：to.call{value}<br/>ERC20：token.transfer"]
        S6["确认数 -1，回到 1/3"]
        S7["失败则整体回滚<br/>executed 仍为 false"]
    end

    A1 --> B1
    B1 --> A2
    A2 --> B2
    B2 -- "不撤销，2/3 达成" --> C1
    B2 -- "撤销" --> B3
    B3 --> S6
    S6 --> A3
    A3 --> C1

    A1 -.-> S1
    B1 -.-> S1
    A2 -.-> S1
    B3 -.-> S1
    C1 -.-> S1
    S1 --> S2 --> S3 --> S4 --> S5
    S4 -. "转账失败" .-> S7
```

**用文字讲一遍流程**

1. Alice 提议"把这笔钱转给 Dave"（交易编号 0），此时确认数 = 0；
2. Alice 自己也要点一次确认；Bob 再确认一次 → 确认数 = 2，达到 2/3 阈值；
3. Carol 执行交易 → 合约检查通过后把币转给 Dave，并把交易标记为"已执行"；
4. 如果 Bob 在执行前反悔了，可以撤销确认 → 确认数掉回 1，此时谁都不能执行；Alice 或 Carol 可以再重新确认凑够 2 人；
5. 交易一旦执行，就再也不能被确认、撤销或二次执行（重复执行会报 `tx already executed`）。

### 泳道图 B：我们是怎么验证这个项目的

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
        R3["得出结论<br/>43 测试全过 · 覆盖率 100%<br/>18/18 交易成功"]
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
| forge | 写测试、跑测试、随机 fuzz、状态机不变量、覆盖率 | 43 个测试全过；`MultiSigWallet.sol` 行/语句/函数覆盖率 100%，分支 96.97% |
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
- 问题：owner 私钥丢失或泄露时无法在合约内换人；已提交的交易没有"作废"操作，只能靠 owner 撤销确认让它永远达不到阈值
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
- 问题：Sepolia 模式下部署记录与 `.env.deployed` 同步仍按本地链路径/网络处理，可能把本地部署记录写进前端配置，导致前端连到错误的合约地址
- 建议：把网络名和广播路径参数化，并在 sepolia 流程中单独校验

#### 🟡 低

| 编号 | 位置 | 问题 | 建议 |
|---|---|---|---|
| L-1 | `MultiSigWallet.sol:111-114` | ERC20 交易提交时填的 `data` 字段在执行时被静默忽略（只走 `transfer`） | 前端提示或合约层要求 ERC20 交易 `data` 为空 |
| L-2 | `MultiSigWallet.sol:12` | `ERC20Deposit` 事件声明了但从未 `emit`，向钱包转入 ERC20 没有事件 | 删除死代码或在收款/执行时补充事件 |
| L-3 | `MultiSigWallet.sol:125-130` | `getTransaction(txId)` 越界时抛 Panic（0x32），没有可读错误信息；`getConfirmations` 则有 `tx does not exist` | 统一加边界检查 |
| L-4 | `MultiSigWallet.sol:72-83` | 任一 owner 可无限提交交易（无上限/无押金），虽然达不到 2/3 就不会执行，但会让交易数组膨胀 | 治理层面约束，或加取消/清理机制 |
| L-5 | `MockERC20.sol:22-38` | `transfer`/`transferFrom` 允许转到零地址 | 仅演示用，无需修；真实代币应禁止零地址 |
| L-6 | 仓库配置 | `forge fmt --check` 对原有文件失败，CI 的格式检查步骤会报错（与合约逻辑无关） | 统一执行一次 `forge fmt` |

#### 🔵 提示（行为特征，不是漏洞）

| 编号 | 说明 |
|---|---|
| I-1 | `submitTransaction` **不算一次确认**，发起人也要自己调用 `confirmTransaction`（与原版 Gnosis MultiSigWallet 一致） |
| I-2 | `ConfirmationThresholdReached` 事件在"撤销后重新凑够人数"时会再次触发：本次模拟 3 笔交易共触发 4 次（tx2 触发了 2 次）。前端监听应按"当前已达到阈值"处理，允许重复 |
| I-3 | `revokeConfirmation` 在执行前任何时刻都允许，包括已经达到阈值之后——这是刻意设计，用于给 owner 反悔空间 |
| I-4 | 重入风险已验证安全：合约先置 `executed = true` 再做外部调用（CEI 模式），恶意收款合约和恶意 owner 合约重入 `executeTransaction` 均被测试证明失败 |

#### 本次验证"没发现什么"（同样重要）

以下常见多签钱包漏洞类别均已用测试 + 不变量覆盖，未发现问题：

- 非 owner 提交 / 确认 / 撤销 / 执行（全部 `not owner`）
- 确认数不足时执行（`cannot execute tx`）
- 同一笔交易重复执行或执行后再次确认/撤销（`tx already executed`）
- 同一 owner 重复确认或撤销未确认的交易
- 交易失败（收款方拒收、余额不足、代币返回 false 或 revert）后状态是否脏掉——结论是整体回滚，`executed` 仍为 false、余额不变、确认记录保留
- 余额守恒：任意随机操作序列后"钱包余额 = 存入 − 已执行转出"恒成立
- 确认计数与确认者列表始终一致，且永远不超过 owner 人数

### 自己动手跑一遍验证

```bash
# 1. 编译 + 跑全部测试（含验证测试）
forge build
forge test

# 2. 查看覆盖率
forge coverage --report summary

# 3. 启动一条全新的本地链（另开一个终端）
anvil --port 8547

# 4. 在新终端里广播完整业务流程（18 笔真实交易）
forge script script/SimulateFullFlow.s.sol --rpc-url http://127.0.0.1:8547 --broadcast

# 5. 只读校验链上最终状态（把部署脚本输出的两个地址填进去）
SIM_WALLET=0x5FbDB2315678afecb367f032d93F642f64180aa3 \
SIM_TOKEN=0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512 \
forge script script/VerifyFullFlow.s.sol --rpc-url http://127.0.0.1:8547
```

> 提示：步骤 4 的脚本使用的是 Anvil 自带的公开测试私钥，只能用于本地开发，**千万不要把真实资产打进这些账户**。

## 常用命令

```bash
# 编译
forge build

# 测试
forge test
forge test -v                    # 详细输出
forge test --gas-report         # 显示气体使用情况

# 部署
forge create src/Counter.sol:Counter --rpc-url <RPC_URL> --private-key <PRIVATE_KEY>

# 格式化代码
forge fmt

# 查看合约 ABI
forge inspect Counter abi

# 本地开发
anvil                            # 启动本地节点
cast send <ADDRESS> <FUNCTION>   # 调用函数
cast call <ADDRESS> <FUNCTION>   # 读取状态
```

## Foundry 特性

- 🔥 **Solidity 原生开发** - 用 Solidity 编写测试
- ⚡ **快速编译** - 极快的编译速度
- 🧪 **强大的测试框架** - 支持单元测试、集成测试、Fuzz 测试
- 📊 **气体分析** - 详细的气体使用报告
- 🚀 **脚本和模拟** - 灵活的部署和交互脚本
- 📝 **Cheatcodes** - 强大的测试 cheatcodes

## 有用的资源

- [Foundry 官方文档](https://book.getfoundry.sh/)
- [Forge-std 库](https://github.com/foundry-rs/forge-std)
- [OpenZeppelin Contracts](https://github.com/OpenZeppelin/openzeppelin-contracts)
- [Solidity 文档](https://docs.soliditylang.org/)

## 注意事项

⚠️ **安全提示**：
- 永远不要在版本控制中提交私钥
- 在主网部署前充分测试
- 使用 `.env` 文件管理敏感信息
- 部署前进行代码审计（本项目的验证结论、风险分级与已知问题见上文「[审核发现与漏洞清单](#审核发现与漏洞清单按严重程度)」）

## 许可证

MIT
