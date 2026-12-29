# 多签钱包本地部署指南

本指南面向本机 Anvil，链 ID 31337。部署会创建 MultiSigWallet、MockERC20，并给钱包铸造 1000 MTK。脚本将三个所有者固定为 Anvil 的前三个公开测试账户，门槛为 2。

> **不要用这个多签部署脚本向 Sepolia 或主网广播。** 更换部署者不会更换所有者。公开测试账户无法保护有价值的资产。项目中的 `deploy.sh sepolia` 和 `make deploy-sepolia` 也有这一限制。详见[多签指南](docs/MultiSigWallet_Guide.md#审核发现与漏洞清单按严重程度)。

## 选择入口

- 已有钱包并希望保留提案，按[恢复指南](PERSISTENT_DEPLOYMENT.md)启动节点，再只启动前端。
- 新建演示环境，先按[快速开始](QUICK_START.md)准备依赖。可选择分步部署或一键脚本。
- 无需连接链时，使用[静态模拟器](docs/MultiSigWallet_Simulator.html)。

## 分步部署

在仓库根目录运行。终端 A 启动节点，若端口已被占用，请确认现有服务身份。仅凭端口开放不能确认是 Anvil。

```bash
bash deploy.sh node
```

终端 B 检查节点。应看到 Anvil 版本和 `0x7a69`（31337）。确认本地项目的环境变量只用于测试，DeployMultiSig 会优先读取 PRIVATE_KEY，否则使用 Anvil 默认测试账户。

```bash
curl -sS -H 'Content-Type: application/json' \
  -d '[{"jsonrpc":"2.0","id":1,"method":"web3_clientVersion","params":[]},{"jsonrpc":"2.0","id":2,"method":"eth_chainId","params":[]}]' \
  http://127.0.0.1:8545
```

核对无误后再广播。每次运行下面的 forge script 都会创建新钱包。

```bash
forge script script/DeployMultiSig.s.sol:DeployMultiSig \
  --rpc-url http://127.0.0.1:8545 --chain 31337 --broadcast --slow
bash deploy.sh sync
bash tools/current-deployment.sh
```

将输出中的两个地址与部署摘要对照。脚本 `script/Deploy.s.sol` 和 `npm run deploy:local` 对应 Counter，不能代替上述多签部署。

## 只启动前端

下面的方式把页面、配套资源和两个公开合约地址复制到临时目录，只监听本机。这样不会把仓库根目录、.env 或链快照放进静态站点。

```bash
(
  set -e
  site=$(mktemp -d)
  mkdir -p "$site/docs"
  cp docs/MultiSigWallet_Web3.html docs/multisig-flow.css \
     docs/multisig-flow.js docs/multisig-transactions.js "$site/docs/"
  grep -E '^(MULTISIG_ADDRESS|TOKEN_ADDRESS)=0x[[:xdigit:]]{40}$' .env.deployed > "$site/.env.deployed"
  test "$(wc -l < "$site/.env.deployed")" -eq 2
  python3 -m http.server 8080 --bind 127.0.0.1 --directory "$site"
)
```

打开 [Web3 页面](http://127.0.0.1:8080/docs/MultiSigWallet_Web3.html)。如果 8080 被占用，换一个空闲端口并同步修改网址。此方法提供的是副本，更新源码或地址后，先 Ctrl+C 停止该服务，再重新运行上面的命令。

## 一键脚本

`bash deploy.sh local`、`make deploy` 和 `make deploy-local` 都会执行完整本地部署。脚本会尝试停止匹配 http.server 的旧进程、编译并测试、启动或复用节点、部署合约、保存地址并启动 Web 服务。网页端口从 8080 到 8089 中选择。

脚本默认以仓库根目录作为静态站点且未限制到回环接口。若目录有敏感文件、网络不可信或同时运行其他 Web 服务，请使用上面的分步方式。停止脚本时，复用的外部节点继续由原启动者管理。

## 验收

1. 比较页面当前网络与 RPC 链 ID，核对多签钱包和代币合约两个不同地址。
2. 首次部署应显示 3 位所有者、2 票门槛、钱包 1000 MTK、0 个提案。余额为横线或出现 CALL_EXCEPTION 时先检查地址和网络。
3. 运行 `node --test test/multisig-ui.test.cjs` 验证模拟回执与回放逻辑。实际签名流程见[交互全景](docs/MultiSigWallet_Guide.md#多签交互全景)。

## Docker 和常用工具

[Compose 配置](docker-compose.yml)中，容器内访问 Anvil 使用 `http://anvil:8545`，宿主机访问该服务使用 `http://127.0.0.1:8546`。它与默认本机 8545 的快照流程独立。`make docker-deploy` 启动 Compose 服务，不会自动部署多签或启动 Web3 页面。

`make build`、`make test`、`make gas-report` 和 `make coverage` 分别用于构建、测试、Gas 报告和覆盖率。其他命令见[速查表](QUICK_REFERENCE.md)。
