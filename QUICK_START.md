# 多签钱包快速开始

只看流程时，直接双击 [静态模拟器](docs/MultiSigWallet_Simulator.html)。要在小狐狸里签名、检查回执或回看区块，请使用下面的 Web3 页面。所有命令均在仓库根目录运行。

> **仅限本机 Anvil 测试。** 部署脚本使用公开测试账户，MockERC20 允许公开铸币。请用独立的测试账户，不要转入真实资产。

## 1. 准备环境

安装 [Foundry](https://getfoundry.sh/introduction/installation/)、Git、Python 3、Bash 和 jq。完整启动脚本还用到 lsof。Node.js 20 或更新版本用于前端回归测试。

```bash
git submodule update --init --recursive
forge build
forge test --match-path 'test/*MultiSig*'
node --test test/multisig-ui.test.cjs
```

## 2. 选择启动方式

| 目标 | 命令 | 结果 |
|---|---|---|
| 首次部署新的演示钱包 | `bash deploy.sh local` | 编译、测试、启动或复用节点、部署、写地址、启动前端 |
| 继续上次演示 | `bash deploy.sh node` | 复用现有节点，或从快照启动。已有地址保留，前端需单独启动 |
| 给已经运行的临时节点留存进度 | `bash deploy.sh snapshot` | 保存当前链，详见[快照与恢复](PERSISTENT_DEPLOYMENT.md) |

**运行 local 前**检查 8545 上的服务确实是预期的本地 Anvil。脚本会尝试停止匹配 `http.server` 的旧进程，且默认从仓库根目录对外提供文件。在有其他服务或敏感配置的环境，优先用[分步部署](DEPLOY_GUIDE.md#分步部署)和[限定文件的本机前端](DEPLOY_GUIDE.md#只启动前端)。

完整脚本从 8080 开始寻找端口。以终端输出为准，默认页面是 [多签钱包](http://127.0.0.1:8080/docs/MultiSigWallet_Web3.html)。Web3 页面通过 HTTP 读取配置和配套脚本，需能加载 ethers.js。请勿双击打开该页面。

## 3. 连接 MetaMask

1. 在小狐狸中选择本地网络，RPC 为 `http://127.0.0.1:8545`，Chain ID 为 `31337`，货币符号为 `ETH`。
2. 选择 Anvil 测试账户，点击「连接 MetaMask」。已授权时页面会尝试自动连接。核对全景图的当前账户是否属于所有者。
3. 新部署应显示 3 位所有者、2 / 3 门槛、0 个提案和 1000 MTK 钱包余额。恢复旧链后应延续上次结果。

## 4. 完成一笔演示

用所有者 1 向所有者 3 提议转账 250 MTK。提交后记下提案 ID，再用所有者 1 确认一次。可先撤销，再重新确认。切换到已授权的所有者 2，核对当前账户后确认同一 ID。达到 2 票后，任意所有者都可执行。

每次在小狐狸中核对网络、账户和目标合约。**页面显示已广播时先等回执**。从新钱包开始且没有其他转账时，执行后钱包为 750 MTK，收款方增加 250 MTK。点折线图的撤销、确认、执行节点对比数据，再点「跟随最新」。

[角色与回放说明](docs/MultiSigWallet_Guide.md#多签交互全景) · [MetaMask 排障](METAMASK_TROUBLESHOOTING.md) · [命令速查](QUICK_REFERENCE.md)
