# 保存与恢复本地多签环境

要在明天继续今天的提案，需要同时保留**链上状态**和**前端合约地址**。例如钱包从 1000 MTK 转出 250 MTK 后，只有恢复包含这笔交易的快照，并指向相同合约，才能继续看到 750 MTK。

## 哪些数据保存在哪里

| 文件或位置 | 内容 | 写入时机 |
|---|---|---|
| `.anvil/state.json` | Anvil 的区块环境、账户 nonce、合约代码及存储等 | 持久节点定期写盘和正常退出，或手动 snapshot |
| `.env.deployed` | 前端读取的 MULTISIG_ADDRESS、TOKEN_ADDRESS 等 | local、sync、切换部署记录 |
| `deployments/local/latest.json` | 当前选中的部署记录 | local、sync、加载历史记录 |
| `deployments/local/history/*.json` | 带时间戳的部署记录 | local、sync |
| `broadcast/DeployMultiSig.s.sol/31337/run-latest.json` | Forge 最近一次本地部署广播记录 | DeployMultiSig 广播 |
| MetaMask 扩展 | 本地账户活动和交易记录 | 由浏览器单独维护 |

切换地址不会回滚余额、签名数、交易或 nonce。快照也不会重置小狐狸的活动记录。上述本地运行文件不随 Git 分支同步。不要提交或公开快照和环境文件。

## 新启动的节点

在仓库根目录执行 `bash deploy.sh node`。端口空闲时，脚本使用以下参数启动节点。

```bash
mkdir -p .anvil
anvil --host 127.0.0.1 --port 8545 --chain-id 31337 \
  --state .anvil/state.json --state-interval 30
```

这是脚本所用命令的说明，无需同时启动第二个进程。首次没有文件时会创建空链。之后每 30 秒写盘一次，正常退出时再保存。强制退出可能丢失最近的操作。用 Ctrl+C 停止后等待退出完成，再启动下一次。

`bash deploy.sh local` 自行启动节点时也使用这些参数，但随后**另外部署一套新合约**。只需恢复时选择 node，然后按[只启动前端](DEPLOY_GUIDE.md#只启动前端)打开页面。

## 已运行的临时节点

已有进程占用 8545 时，脚本不会为它追加启动参数。此时按下面步骤迁移。

1. 确认当前链正是要保存的测试环境。若需保留旧快照，先把它复制到独立位置。
2. 等待所有交易打包，暂停新的操作。在仓库根目录运行 `bash deploy.sh snapshot`。脚本检查客户端、链 ID 和交易池，再解压并原子替换快照。记下输出的区块高度。
3. 此后若临时节点上又发生交易，停机前重新保存。手动快照只记录执行命令那一刻的数据。
4. 正常停止原节点，用 `bash deploy.sh node` 启动。核对区块高度、钱包地址、余额、确认数和下一笔 nonce。

交易池中的排队请求不随快照恢复。遇到拒绝保存时，按[交易排障](METAMASK_TROUBLESHOOTING.md#交易长时间未打包)核对待处理请求。快照并不保证提供所有历史区块的任意状态查询，前端回看依赖可读取的事件日志。

## 切换已部署的合约

```bash
bash tools/current-deployment.sh
bash tools/list-deployments.sh
# 把示例替换为实际存在的历史文件名
bash tools/load-deployment.sh 20250109-143022.json
```

最后一条命令更新 latest.json 和 .env.deployed。若原 latest.json 存在，会先备份到 history/.latest.backup.json。回到页面重新加载合约。当前链必须仍有对应的合约代码。空链上即使地址相同，也不能据此认定历史状态相同。

如果刚用 Forge 直接广播了 DeployMultiSig，可用 `bash deploy.sh sync` 从最新广播生成配置。切换历史地址后再运行 sync 会切回最近广播的地址。执行 `bash deploy.sh clean` 会删除 broadcast 目录，保留的快照和部署记录用途不同。

ContractTransfer 的 `--persist-state` 使用自己的状态目录。两个脚本复用同一个 RPC 时，以实际启动该节点的进程参数为准。
