# 本地多签命令速查

从仓库根目录运行。首次使用见[快速开始](QUICK_START.md)，默认目标是本地 Anvil 31337。

| 任务 | 命令 | 注意 |
|---|---|---|
| 恢复节点 | `bash deploy.sh node` | 保留已有合约。没有快照且端口空闲时会启动空链 |
| 在线保存 | `bash deploy.sh snapshot` | 覆盖 .anvil/state.json，交易池非空时拒绝保存 |
| 部署新钱包 | `bash deploy.sh local` | 会重新部署并尝试停止已有 Python http.server，先看[部署指南](DEPLOY_GUIDE.md) |
| 同步直接广播的合约地址 | `bash deploy.sh sync` | 读取 DeployMultiSig 在 31337 的 run-latest.json，覆盖当前地址 |
| 查当前配置 | `bash tools/current-deployment.sh` | 读取本地文件，不验证链上合约 |
| 列出历史部署 | `bash tools/list-deployments.sh` | 记录和链快照各自独立 |
| 切换地址 | `bash tools/load-deployment.sh 20250109-143022.json` | 示例文件名，换成列表中实际的完整文件名，包括 .json |
| 全仓测试 | `forge test` | Solidity 测试 |
| 只跑多签 | `forge test --match-path 'test/*MultiSig*'` | 引号防止 shell 提前展开通配符 |
| 前端回归 | `node --test test/multisig-ui.test.cjs` | 使用模拟数据，不发交易 |
| 检查格式 | `forge fmt --check` | 只检查 Solidity 格式 |

## 浏览器操作

- 查看实时余额用顶部概览。查看某一步前后差额，点「全景」中的曲线节点。回看不会更改「确认与执行」的交易 ID。
- 重新部署后展开「账户、合约配置与诊断」，点「重新加载合约」。仅恢复同一条链时无需再次部署。
- 等待超过 30 秒时记录哈希，点「运行诊断」，到事件日志查看序号。[排队和回执排查](METAMASK_TROUBLESHOOTING.md#交易长时间未打包)
- 退出前确认本次节点是否启用了[状态持久化](PERSISTENT_DEPLOYMENT.md)。关闭网页不会保存链状态。
