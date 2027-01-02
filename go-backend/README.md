# Go 只读链上查询

从仓库根目录进入 `go-backend`。需要 Go 1.25+、Foundry 的 Anvil。工具只读取链 ID、最新区块头和该区块的 ETH 余额，无需部署合约或提供私钥。

终端一在本地启动测试链。已有 Anvil 可直接复用。

```sh
anvil --host 127.0.0.1 --port 8545
```

终端二执行查询。示例使用 Anvil 默认首个测试地址，可换成任意账户或合约地址。

```sh
cd go-backend
go run ./cmd/server -rpc http://127.0.0.1:8545 -address 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
go test ./...
go vet ./...
```

默认链 ID 为 31337。程序打印实际连接的链 ID、区块高度、哈希和余额后退出。RPC 需支持按区块哈希查询余额。连接失败请检查节点端口。查询共享 10 秒超时，失败时以非零状态退出。

## 从 Java 后端迁移到 Go

- 从 cmd/server/main.go 开始读。context 将请求的取消信号和剩余时间传到下游，defer 在函数退出时释放资源。
- internal/blockchain/query.go 的 reader 类似 Java 接口，客户端按方法集合自动满足接口。测试替身无需启动节点。
- 先读取最新区块头，再按哈希查询余额，避免连续两次读取 latest 时跨区块。金额用 big.Int 保存 Wei，类似 BigInteger。
- 独立练习：让模拟节点在余额查询时返回超时，验证 errors.Is 能识别原始错误。再用 net/http 暴露查询接口，测试非法地址、上游超时和并发请求。不要在接口中接收私钥。
