# Foundry Web3 Development Environment

这是一个完整的 Foundry Web3 开发环境，用于智能合约的开发、测试和部署。

开发前请先阅读[项目编码与协作规范](AGENTS.md)，其中包含变更说明模板、方法命名要求和 MVP 执行链路编号示例。

## 本地多签钱包

[快速开始](QUICK_START.md) · [部署指南](DEPLOY_GUIDE.md) · [保存与恢复](PERSISTENT_DEPLOYMENT.md) · [命令速查](QUICK_REFERENCE.md) · [稳定性待办](TODO.md) · [MetaMask 排障](METAMASK_TROUBLESHOOTING.md)

**仅限本机测试。** 多签部署脚本使用 Anvil 公开测试账户作为所有者。不要向这些地址转入真实资产，也不要用当前脚本部署公网多签钱包。

首次使用请按[分步部署](DEPLOY_GUIDE.md#分步部署)创建钱包。继续已有演示用 `bash deploy.sh node` 恢复节点，再[启动前端](DEPLOY_GUIDE.md#只启动前端)。`bash deploy.sh local` 会部署新合约。

[多签交互全景](docs/MultiSigWallet_Guide.md#多签交互全景)展示小狐狸、所有者、多签合约、代币合约和收款方。点选折线图可回看每笔交易如何改变确认数和余额。顶部概览保持实时。

## 🎮 交互式模拟器（多签钱包）

在浏览器中实时体验多签钱包的完整流程（提交交易 → 多人确认 → 阈值通知 → 撤销 → 执行）：

- 🧪 [MultiSigWallet_Simulator.html](docs/MultiSigWallet_Simulator.html)：纯静态模拟器，无需安装依赖或启动服务器，克隆后直接双击打开（或运行 `open docs/MultiSigWallet_Simulator.html`）。
- 🦊 [MultiSigWallet_Web3.html](docs/MultiSigWallet_Web3.html)：连接 MetaMask 实时操作合约的 dApp。

> 多签钱包的原理、流程图、验证指南与审核发现见独立文档：[docs/MultiSigWallet_Guide.md](docs/MultiSigWallet_Guide.md)。

另一个独立示例见 [ContractTransfer 学习指南](docs/ContractTransfer_Guide.md) 和[进阶路线](docs/ContractTransfer_NextSteps.md)。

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
├── scripts/save-anvil.py          # 在线保存本地 Anvil 快照
├── lib/                           # 依赖库
├── docs/                          # 文档和前端
│   ├── MultiSigWallet_Guide.md            # 多签钱包完整指南（流程图、验证、审核发现）
│   ├── MultiSigWallet_Simulator.html      # 多签模拟器
│   ├── MultiSigWallet_Web3.html           # 多签 Web3 dApp（实时合约交互）
│   ├── multisig-flow.js / .css          # 交互全景与折线图
│   ├── multisig-transactions.js         # 交易回执与 Nonce 诊断
│   ├── MultiSigWallet_Flow.puml           # PlantUML 交易流程图源码
│   └── ContractTransfer_Guide.md          # 合约间转账学习指南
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
3. 选择目标分支并创建 Codespace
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
docker compose run foundry-dev bash

# 选项 B：同时启动开发容器和 Anvil 区块链节点
docker compose up
```

Compose 中的 Anvil 从容器内访问使用 `http://anvil:8545`，从宿主机访问使用 `http://127.0.0.1:8546`。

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

安装 Foundry 预编译版本即可，只有从源码编译时才需要 Rust。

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

#### 5. 本地运行和验证

```bash
# Solidity 多签测试和前端模拟测试相互独立
forge test --match-path 'test/*MultiSig*'
node --test test/multisig-ui.test.cjs
```

查看[部署指南](DEPLOY_GUIDE.md)选择首次部署或复用已有合约。自行启动的临时 Anvil 可用 `bash deploy.sh snapshot` 保存。节点启动时才会读取快照，详情见[持久化说明](PERSISTENT_DEPLOYMENT.md)。

## CI/CD 自动化

[GitHub Actions 工作流](.github/workflows/foundry.yml)针对 main 和 feature/* 的推送，以及目标为这些分支的 PR，执行 Foundry 编译、测试、格式检查和后续任务。当前工作流的前端端到端任务针对 ContractTransfer。多签页面的 Node.js 测试需单独运行。

## 项目文件说明

### src/Counter.sol
示例智能合约，演示基本的合约编写：
- ✅ 状态变量管理
- ✅ 事件触发
- ✅ 计数器为零时禁止继续递减
- ✅ 函数实现最佳实践

### test/Counter.t.sol
完整的测试套件，包括：
- ✅ 单元测试
- ✅ 异常处理测试
- ✅ Fuzz 测试（模糊测试）

### src/MultiSigWallet.sol
多签钱包智能合约，支持 ETH 和 ERC20：M-of-N 架构、提交/确认/撤销/执行完整流程、阈值达成事件通知。详细说明见 [docs/MultiSigWallet_Guide.md](docs/MultiSigWallet_Guide.md#合约与测试文件说明多签钱包)。

### test/MultiSigWallet*.t.sol 与 script/SimulateFullFlow.s.sol / VerifyFullFlow.s.sol
多签钱包的核心功能测试、端到端演示测试、验证测试（fuzz + 状态机不变量），以及本地链上全流程模拟与只读校验脚本，详见 [docs/MultiSigWallet_Guide.md](docs/MultiSigWallet_Guide.md#合约与测试文件说明多签钱包)。

### script/Deploy.s.sol
部署示例脚本，**只部署示例合约 `Counter`，与多签钱包无关**：
- ✅ 从环境变量 `PRIVATE_KEY` 读取部署私钥
- ✅ 不包含任何网络分支逻辑，搭配 `--rpc-url` 可用于本地 Anvil / 测试网 / 主网（需自行指定 RPC）

> 多签钱包的部署脚本是 `script/DeployMultiSig.s.sol`；在真实网络部署前请先阅读上文 [审核发现与漏洞清单](docs/MultiSigWallet_Guide.md#审核发现与漏洞清单按严重程度) 中的 H-1。

## 🏦 MultiSigWallet 多签钱包

**多签钱包 = 需要多人共同同意才能花钱的保险箱。** 本项目示例为 3 个 owner、2/3 阈值：

1. `submitTransaction` 发起提议（**发起人如要投票也需单独调用 `confirmTransaction`**）
2. owner 确认或 `revokeConfirmation` 撤销确认（执行前随时可撤销）
3. 确认数达到阈值后 `executeTransaction` 执行，支持 ETH 与 ERC20
4. 同一笔交易只能执行一次，执行后不可再确认/撤销

- 合约与测试：`src/MultiSigWallet.sol`、`test/MultiSigWallet*.t.sol`
- 脚本：`script/DeployMultiSig.s.sol`、`script/SimulateFullFlow.s.sol`、`script/VerifyFullFlow.s.sol`
- 完整文档：[docs/MultiSigWallet_Guide.md](docs/MultiSigWallet_Guide.md)（模拟器、文件说明、交易流程图、用例图/泳道图、验证与对账、审核发现与漏洞清单）
- ⚠️ 真实网络部署前必读 [审核发现 H-1](docs/MultiSigWallet_Guide.md#审核发现与漏洞清单按严重程度)：部署脚本把 owner 硬编码为 Anvil 公开测试账户，仅限本地 31337 链演示。

## 常用命令

```bash
# 编译
forge build

# 测试
forge test
forge test -v                    # 详细输出
forge test --gas-report         # 显示气体使用情况

# 查看 Counter 接口
forge inspect Counter methodIdentifiers

# 格式化代码
forge fmt

# 查看合约 ABI
forge inspect Counter abi

# 本地开发
bash deploy.sh node              # 启动或复用持久化本地节点
# 在另一个终端中用 Cast 读取当前多签门槛（需已部署）
wallet=$(sed -n 's/^MULTISIG_ADDRESS=//p' .env.deployed)
cast call "$wallet" 'required()(uint256)' --rpc-url http://127.0.0.1:8545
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
- 部署前进行代码审计（本项目的验证结论、风险分级与已知问题见 [MultiSigWallet 指南 · 审核发现与漏洞清单](docs/MultiSigWallet_Guide.md#审核发现与漏洞清单按严重程度)）

## 许可证

MIT
