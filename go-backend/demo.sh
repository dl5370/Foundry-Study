#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
cleanup() {
    if [[ -n ${pid:-} ]]; then
        kill "$pid" 2>/dev/null || true
        wait "$pid" 2>/dev/null || true
    fi
    rm -f "$tmp/anvil.log" "$tmp/query"
    rmdir "$tmp"
}
trap cleanup EXIT
# [MVP 1] 准备临时链
# [MVP 1.1] 只从本进程的启动日志读取随机端口，不复用已有节点。
echo "[1] 启动临时 Anvil 并部署 FundReceiver"
anvil --host 127.0.0.1 --port 0 >"$tmp/anvil.log" 2>&1 &
pid=$!
for ((i=0;i<100;i++)); do
    port=$(sed -n 's/.*Listening on 127\.0\.0\.1:\([0-9]*\).*/\1/p' "$tmp/anvil.log")
    [[ -n $port ]] && break
    sleep 0.1
done
[[ -n $port ]] || { echo 'Anvil 启动失败' >&2; exit 1; }
rpc=http://127.0.0.1:$port
deployer=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
# [MVP 1.2] 用临时测试账户部署合约。
deployment=$(forge create src/ContractTransfer.sol:FundReceiver --rpc-url "$rpc" --unlocked --from "$deployer" --broadcast --color never)
receiver=$(printf '%s\n' "$deployment" | awk '/^Deployed to:/ {print $3}')
[[ $receiver =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo '无法读取部署地址' >&2; exit 1; }
# [MVP 2] 编译并运行 Go 入口。
cd go-backend
echo "[2] 编译并启动 Go 查询，首次构建可能需要几分钟"
go build -o "$tmp/query" ./cmd/server
result=$("$tmp/query" -rpc "$rpc" -address "$receiver" -owner)
printf '%s\n' "$result"
# [MVP 3] 验证合约、普通查询和普通账户误用 -owner。
echo "[3] 校验 owner 和普通账户行为"
grep -Fxiq "owner(): $deployer" <<< "$result"
regular=$("$tmp/query" -rpc "$rpc" -address "$deployer")
grep -Fq '余额:' <<< "$regular"
if failure=$("$tmp/query" -rpc "$rpc" -address "$deployer" -owner 2>&1); then
    echo '普通地址不应返回 owner' >&2
    exit 1
fi
grep -Fq 'owner() 返回长度错误' <<< "$failure"
echo 'PASS 合约 owner 与部署账户一致，普通余额查询和错误地址处理通过'
