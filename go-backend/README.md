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

## TDD 演示：启动 Go 并读取 FundReceiver.owner()

原有余额查询只能证明 RPC 可用。为验证 Go 能正确调用 Solidity 合约，增加可选的 `-owner` 开关。开启时 `-address` 必须是支持 `owner() returns (address)` 的合约地址，余额和 owner 都按同一区块哈希读取。普通地址返回空数据时应报错退出。默认查询、Solidity 和原节点数据不变。

### 一键启动和验收

在仓库根目录运行，需要 Bash、Go 1.25+、Forge 和 Anvil。

```sh
bash go-backend/demo.sh
```

脚本在随机本地端口启动临时 Anvil，用其解锁测试账户部署 FundReceiver，启动 Go 命令并校验返回值。成功打印 PASS 后退出并关闭临时节点。Go 程序是一次性命令，不监听 HTTP 端口。部署仅在临时链产生交易，Go 只执行读取。

### 手动分步运行

终端一启动独立测试链，确保 18545 端口空闲。

```sh
anvil --host 127.0.0.1 --port 18545
```

终端二从仓库根目录部署并启动。以下命令只用于上述默认 Anvil 测试链。

```sh
RPC=http://127.0.0.1:18545
DEPLOYER=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
forge create src/ContractTransfer.sol:FundReceiver --rpc-url "$RPC" --unlocked --from "$DEPLOYER" --broadcast
cd go-backend
# 将上一条部署输出中的 Deployed to 地址粘贴到提示处
read -r RECEIVER
go run ./cmd/server -rpc "$RPC" -address "$RECEIVER" -owner
```

预期链 ID 为 31337，新合约余额为 0，owner 与 DEPLOYER 相同。可再用普通账户运行下列反例，应返回非零状态。结束后在终端一按 Ctrl+C。

```sh
go run ./cmd/server -rpc "$RPC" -address "$DEPLOYER" -owner
```

### MVP 执行目录

```text
1   准备临时链
1.1 启动独立 Anvil
1.2 部署 FundReceiver
2   启动 Go 查询
2.1 读取账户余额快照
2.2 按需调用 owner()
2.2.1 按快照哈希发起 eth_call
2.2.2 校验并解码地址，失败则退出
2.3 输出查询结果
3   比对部署账户并验证普通地址反例
```

### TDD 测试命令

从仓库根目录执行。先写测试确认缺失行为，再实现并重跑，最后整理命名与职责并回归。单测用替身，不需要启动节点。

```sh
cd go-backend
go test -count=1 -run TestFetchOwner -v ./internal/blockchain
go test -count=1 ./...
go vet ./...
gofmt -l .
cd ..
bash go-backend/demo.sh
```

本次验证记录：先运行新测试，因缺少 fetchOwner 编译失败。实现后 7 个单测全部通过，go vet 和 gofmt 检查通过。临时 Anvil 实测在区块 1 读取到部署账户，原余额查询通过，普通地址调用 owner() 按预期失败。首次构建可能需要等待依赖下载和编译，脚本会显示当前阶段。
