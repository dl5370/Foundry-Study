#!/usr/bin/env bash
# =============================================================================
# deploy-contract-transfer.sh
# ContractTransfer 一键自动部署脚本（本地 Anvil + 合约 + 静态前端 + 自动化验证）
#
# 流程：
#   1. 检查依赖（forge / anvil / python3 / curl）
#   2. 确保本地 Anvil 运行在 http://127.0.0.1:8545（Chain ID 31337）
#   3. 执行 script/DeployContractTransfer.s.sol --broadcast，生成 .env.contracttransfer
#   4. 启动静态文件服务器（仓库根目录为 HTTP 根），供 docs/ContractTransfer_Web3.html 访问
#   5. 把本次部署信息保存到 deployments/contract-transfer/local/（latest.json + history/）
#   6. 运行 verify/frontend/verify_web3_page.cjs 做无 MetaMask 的端到端验证
#
# 用法：
#   ./deploy-contract-transfer.sh                 # 本地一键部署，服务保持运行
#   ./deploy-contract-transfer.sh --ci            # CI 模式：结束后自动停止本次启动的服务
#   ./deploy-contract-transfer.sh --stop          # 停止本脚本启动的 Anvil 与静态服务器
#   ./deploy-contract-transfer.sh --persist-state # 用 Anvil --state 保存/恢复链状态
#   ./deploy-contract-transfer.sh --persist-state --reuse  # 重启后复用同一批合约地址
#   ./deploy-contract-transfer.sh --fresh         # 停止旧进程，启动全新 Anvil（清空链上状态）并重新部署
#
# 参数说明：
#   --ci              无交互 CI 模式；退出时自动停止本次启动的 Anvil 与静态服务器
#   --no-serve        不启动静态文件服务器（只部署合约 + 验证）
#   --no-verify       跳过 verify/frontend/verify_web3_page.cjs
#   --fresh           先停止本脚本启动的旧进程，再启动全新的 Anvil（清空链上状态）
#   --persist-state   启动 Anvil 时加 --state .contract-transfer/anvil-state.json，
#                     退出时把链状态写盘，下次启动自动加载
#   --reuse           如果 .env.contracttransfer 中的三个地址在当前链上仍有代码，
#                     则跳过重复部署（配合 --persist-state 可在重启后保留同一批地址）
#   --stop            停止本脚本启动的 Anvil 与静态服务器后退出
#   -h, --help        显示本帮助
#
# 环境变量：
#   RPC_HOST           Anvil 监听地址，默认 127.0.0.1
#   RPC_PORT           Anvil 监听端口，默认 8545（前端页面内置 RPC_URL 为 8545）
#   WEB_HOST           静态服务器监听地址，默认 127.0.0.1
#   WEB_PORT           静态服务器端口，默认 8080
#   PRIVATE_KEY        部署私钥；不设置时使用 Anvil 第 0 个测试账户（仅限本地链）
#   ETHERS_PATH        verify_web3_page.cjs 查找 ethers v5 的路径（默认 /tmp/ethers-verify）
# =============================================================================

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$REPO_ROOT"

RPC_HOST="${RPC_HOST:-127.0.0.1}"
RPC_PORT="${RPC_PORT:-8545}"
WEB_HOST="${WEB_HOST:-127.0.0.1}"
WEB_PORT="${WEB_PORT:-8080}"
RPC_URL="${RPC_URL:-http://${RPC_HOST}:${RPC_PORT}}"

STATE_DIR="${STATE_DIR:-${REPO_ROOT}/.contract-transfer}"
DEPLOY_RECORD_DIR="${DEPLOY_RECORD_DIR:-${REPO_ROOT}/deployments/contract-transfer/local}"
ENV_FILE=".env.contracttransfer"
PAGE_PATH="docs/ContractTransfer_Web3.html"
EXPECTED_CHAIN_ID="0x7a69" # 31337

CI_MODE=0
NO_SERVE=0
NO_VERIFY=0
FRESH=0
PERSIST_STATE=0
REUSE=0
STOP_ONLY=0

RPC_CHAIN_ID=""

# -----------------------------------------------------------------------------
# 日志工具
# -----------------------------------------------------------------------------
info() { printf '\033[0;34m[INFO]\033[0m %s\n' "$*"; }
ok()   { printf '\033[0;32m[OK]\033[0m   %s\n' "$*"; }
warn() { printf '\033[0;33m[WARN]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[0;31m[ERR]\033[0m  %s\n' "$*" >&2; exit 1; }

usage() {
  # 打印脚本头部注释（第 2 条分隔线之前的全部说明），避免新增参数后行号范围失效
  awk 'NR>2 && /^# =====/{exit} NR>2{sub(/^# ?/,""); print}' "$0"
}

# -----------------------------------------------------------------------------
# 参数解析
# -----------------------------------------------------------------------------
parse_args() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --ci) CI_MODE=1 ;;
      --no-serve) NO_SERVE=1 ;;
      --no-verify) NO_VERIFY=1 ;;
      --fresh) FRESH=1 ;;
      --persist-state) PERSIST_STATE=1 ;;
      --reuse) REUSE=1 ;;
      --stop) STOP_ONLY=1 ;;
      -h|--help) usage; exit 0 ;;
      *) die "未知参数: $1（使用 --help 查看用法）" ;;
    esac
    shift
  done
}

# -----------------------------------------------------------------------------
# JSON-RPC / 端口工具
# -----------------------------------------------------------------------------
rpc_call() {
  # 参数：$1 = JSON-RPC 方法名；$2 = params 数组的 JSON 字符串（默认 []）
  local method="$1"
  local params="${2:-[]}"
  curl -sS --max-time 5 -X POST -H 'Content-Type: application/json' \
    --data "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"${method}\",\"params\":${params}}" \
    "$RPC_URL" 2>/dev/null || true
}

rpc_result() {
  # 从 stdin 的 JSON-RPC 响应中取出 result 字段
  python3 -c 'import sys, json
try:
    print(json.load(sys.stdin).get("result", ""))
except Exception:
    print("")'
}

rpc_chain_id() {
  rpc_call eth_chainId '[]' | rpc_result
}

port_open() {
  # 参数：$1 = host，$2 = port；端口可连接返回 0
  python3 - "$1" "$2" <<'PY'
import socket, sys
host, port = sys.argv[1], int(sys.argv[2])
s = socket.socket()
s.settimeout(0.5)
try:
    s.connect((host, port))
    sys.exit(0)
except OSError:
    sys.exit(1)
finally:
    s.close()
PY
}

wait_for_rpc() {
  # 参数：$1 = 最大等待秒数；成功时把 chainId 写入全局 RPC_CHAIN_ID
  local attempts="${1:-30}" i
  for ((i = 1; i <= attempts; i++)); do
    RPC_CHAIN_ID="$(rpc_chain_id)"
    if [ -n "$RPC_CHAIN_ID" ]; then
      return 0
    fi
    sleep 1
  done
  return 1
}

# -----------------------------------------------------------------------------
# 进程管理
# -----------------------------------------------------------------------------
stop_pidfile() {
  # 参数：$1 = pid 文件；$2 = 预期进程命令行关键字（防止误杀复用 PID 的其他进程）
  local file="$1"
  local pattern="$2"
  local pid cmd i
  [ -f "$file" ] || return 0
  pid="$(cat "$file" 2>/dev/null || true)"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    cmd="$(ps -p "$pid" -o command= 2>/dev/null || true)"
    case "$cmd" in
      *"$pattern"*)
        info "停止进程 PID ${pid} (${pattern})"
        kill "$pid" 2>/dev/null || true
        for ((i = 0; i < 25; i++)); do
          kill -0 "$pid" 2>/dev/null || break
          sleep 0.2
        done
        if kill -0 "$pid" 2>/dev/null; then
          kill -9 "$pid" 2>/dev/null || true
        fi
        wait "$pid" 2>/dev/null || true
        ;;
      *)
        warn "PID ${pid} 当前命令不是 ${pattern}，跳过停止"
        ;;
    esac
  fi
  rm -f "$file"
}

stop_services() {
  stop_pidfile "$STATE_DIR/web.pid" "http.server"
  stop_pidfile "$STATE_DIR/anvil.pid" "anvil"
}

cleanup_on_exit() {
  if [ "$CI_MODE" = 1 ]; then
    info "CI 模式：停止本次启动的服务"
    stop_services
  fi
}

# -----------------------------------------------------------------------------
# 依赖检查
# -----------------------------------------------------------------------------
check_dependencies() {
  command -v forge >/dev/null 2>&1 || die "未找到 forge，请先安装 Foundry"
  command -v anvil >/dev/null 2>&1 || die "未找到 anvil，请先安装 Foundry"
  command -v python3 >/dev/null 2>&1 || die "未找到 python3（脚本用于 JSON 解析与静态服务器）"
  command -v curl >/dev/null 2>&1 || die "未找到 curl"
}

# -----------------------------------------------------------------------------
# 1. 启动 / 复用 Anvil
# -----------------------------------------------------------------------------
start_anvil() {
  mkdir -p "$STATE_DIR"

  if port_open "$RPC_HOST" "$RPC_PORT"; then
    if [ "$FRESH" = 1 ]; then
      if [ -f "$STATE_DIR/anvil.pid" ]; then
        stop_pidfile "$STATE_DIR/anvil.pid" "anvil"
        sleep 1
      else
        die "端口 ${RPC_PORT} 已被非本脚本启动的进程占用，无法 --fresh；请手动停止或更换 RPC_PORT"
      fi
    fi
  fi

  if port_open "$RPC_HOST" "$RPC_PORT"; then
    if wait_for_rpc 3; then
      if [ "$RPC_CHAIN_ID" != "$EXPECTED_CHAIN_ID" ]; then
        die "RPC ${RPC_URL} 的 Chain ID 为 ${RPC_CHAIN_ID}，预期 ${EXPECTED_CHAIN_ID}（本地 Anvil）"
      fi
      ok "复用已运行的 Anvil: ${RPC_URL} (Chain ID 31337)"
      return 0
    fi
    die "端口 ${RPC_PORT} 已被占用，但无法作为 Anvil JSON-RPC 访问"
  fi

  local args=(--host "$RPC_HOST" --port "$RPC_PORT")
  if [ "$PERSIST_STATE" = 1 ]; then
    args+=(--state "$STATE_DIR/anvil-state.json")
  fi

  info "启动 Anvil: anvil ${args[*]}"
  nohup anvil "${args[@]}" >"$STATE_DIR/anvil.log" 2>&1 &
  local pid=$!
  echo "$pid" >"$STATE_DIR/anvil.pid"

  if ! wait_for_rpc 30; then
    cat "$STATE_DIR/anvil.log" >&2 || true
    die "Anvil 启动超时，日志见 $STATE_DIR/anvil.log"
  fi
  if [ "$RPC_CHAIN_ID" != "$EXPECTED_CHAIN_ID" ]; then
    die "Anvil Chain ID 异常: ${RPC_CHAIN_ID}，预期 ${EXPECTED_CHAIN_ID}"
  fi
  ok "Anvil 已启动 (PID ${pid}, ${RPC_URL}, Chain ID 31337)"
}

# -----------------------------------------------------------------------------
# 2. 部署合约
# -----------------------------------------------------------------------------
contracts_have_code() {
  # 校验 .env.contracttransfer 中三个地址在当前链上都有合约代码
  [ -f "$ENV_FILE" ] || return 1
  local addrs a code
  addrs="$(python3 - "$ENV_FILE" <<'PY'
import sys
keys = {"CONTRACT_TRANSFER_TOKEN", "CONTRACT_TRANSFER_SENDER", "CONTRACT_TRANSFER_RECEIVER"}
vals = []
for line in open(sys.argv[1]):
    line = line.strip()
    if not line or line.startswith("#") or "=" not in line:
        continue
    k, v = line.split("=", 1)
    if k in keys:
        vals.append(v.strip())
print(" ".join(vals))
PY
)"
  [ -n "$addrs" ] || return 1
  for a in $addrs; do
    code="$(rpc_call eth_getCode "[\"${a}\",\"latest\"]" | rpc_result)"
    case "$code" in
      0x|"") return 1 ;;
    esac
  done
  return 0
}

deploy_contracts() {
  if [ "$REUSE" = 1 ] && contracts_have_code; then
    ok "复用当前链上的已有部署（${ENV_FILE} 中地址均有代码）"
    return 0
  fi

  info "部署合约: forge script script/DeployContractTransfer.s.sol --rpc-url ${RPC_URL} --broadcast"
  if ! forge script script/DeployContractTransfer.s.sol \
      --rpc-url "$RPC_URL" --broadcast 2>&1 | tee "$STATE_DIR/deploy.log"; then
    die "合约部署失败，日志见 $STATE_DIR/deploy.log"
  fi

  [ -f "$ENV_FILE" ] || die "部署后未生成 ${ENV_FILE}"
  if ! contracts_have_code; then
    die "${ENV_FILE} 中的合约地址在链上没有代码，部署可能失败"
  fi
  ok "合约部署完成（地址已写入 ${ENV_FILE}）"
}

# -----------------------------------------------------------------------------
# 3. 启动静态服务器（必须以仓库根目录为 HTTP 根，页面才能 fetch 到 .env.contracttransfer）
# -----------------------------------------------------------------------------
start_web() {
  if [ "$NO_SERVE" = 1 ]; then
    info "已指定 --no-serve，跳过静态服务器"
    return 0
  fi

  local page_url="http://${WEB_HOST}:${WEB_PORT}/${PAGE_PATH}"
  local env_url="http://${WEB_HOST}:${WEB_PORT}/${ENV_FILE}"

  if curl -fsS --max-time 2 -o /dev/null "$page_url" 2>/dev/null \
     && curl -fsS --max-time 2 -o /dev/null "$env_url" 2>/dev/null; then
    ok "复用已运行的静态服务器: ${page_url}"
    return 0
  fi

  if port_open "$WEB_HOST" "$WEB_PORT"; then
    die "端口 ${WEB_PORT} 已被占用，但不是本项目的静态服务器；请停止占用进程或设置 WEB_PORT"
  fi

  info "启动静态服务器: python3 -m http.server ${WEB_PORT} --bind ${WEB_HOST}"
  nohup python3 -m http.server "$WEB_PORT" --bind "$WEB_HOST" >"$STATE_DIR/web.log" 2>&1 &
  local pid=$!
  echo "$pid" >"$STATE_DIR/web.pid"

  local i
  for ((i = 0; i < 20; i++)); do
    if curl -fsS --max-time 2 -o /dev/null "$page_url" 2>/dev/null \
       && curl -fsS --max-time 2 -o /dev/null "$env_url" 2>/dev/null; then
      ok "静态服务器已启动 (PID ${pid}): ${page_url}"
      return 0
    fi
    sleep 0.5
  done
  cat "$STATE_DIR/web.log" >&2 || true
  die "静态服务器启动失败，日志见 $STATE_DIR/web.log"
}

# -----------------------------------------------------------------------------
# 4. 保存部署记录（本地持久化 + 供 CI artifact 上传）
# -----------------------------------------------------------------------------
write_record() {
  mkdir -p "$DEPLOY_RECORD_DIR/history"
  local block_hex
  block_hex="$(rpc_call eth_blockNumber '[]' | rpc_result)"
  python3 - "$ENV_FILE" "$DEPLOY_RECORD_DIR" "$RPC_URL" "$WEB_HOST" "$WEB_PORT" "$NO_SERVE" "$block_hex" <<'PY'
import datetime, json, os, sys

env_file, out_dir, rpc_url, web_host, web_port, no_serve, block_hex = sys.argv[1:8]

name_map = {
    "CONTRACT_TRANSFER_TOKEN": "MockERC20",
    "CONTRACT_TRANSFER_SENDER": "FundSender",
    "CONTRACT_TRANSFER_RECEIVER": "FundReceiver",
}
contracts = {}
for line in open(env_file):
    line = line.strip()
    if not line or line.startswith("#") or "=" not in line:
        continue
    k, v = line.split("=", 1)
    if k in name_map:
        contracts[name_map[k]] = v.strip()

deployer = None
block_number = None
broadcast = os.path.join("broadcast", "DeployContractTransfer.s.sol", "31337", "run-latest.json")
if os.path.exists(broadcast):
    try:
        txs = json.load(open(broadcast)).get("transactions", [])
        if txs:
            deployer = txs[0].get("transaction", {}).get("from")
            block_number = txs[0].get("blockNumber")
            if isinstance(block_number, str) and block_number.startswith("0x"):
                block_number = int(block_number, 16)
    except Exception:
        pass

if block_number is None and block_hex:
    try:
        block_number = int(block_hex, 16) if block_hex.startswith("0x") else int(block_hex)
    except ValueError:
        pass

now = datetime.datetime.now(datetime.timezone.utc)
record = {
    "network": "local-anvil",
    "chainId": 31337,
    "rpcUrl": rpc_url,
    "deployer": deployer,
    "blockNumber": block_number,
    "deployedAt": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
    "contracts": contracts,
    "envFile": env_file,
    "frontend": None if no_serve == "1" else f"http://{web_host}:{web_port}/docs/ContractTransfer_Web3.html",
}

text = json.dumps(record, indent=2, ensure_ascii=False) + "\n"
with open(os.path.join(out_dir, "latest.json"), "w") as f:
    f.write(text)
with open(os.path.join(out_dir, "history", now.strftime("%Y%m%d-%H%M%S") + ".json"), "w") as f:
    f.write(text)
PY
  ok "部署记录已保存: ${DEPLOY_RECORD_DIR}/latest.json"
}

# -----------------------------------------------------------------------------
# 5. 前端自动化验证
# -----------------------------------------------------------------------------
run_verification() {
  if [ "$NO_VERIFY" = 1 ]; then
    info "已指定 --no-verify，跳过前端自动化验证"
    return 0
  fi

  if ! command -v node >/dev/null 2>&1; then
    if [ "$CI_MODE" = 1 ]; then
      die "CI 模式下需要 node 才能运行前端验证"
    fi
    warn "未找到 node，跳过前端自动化验证"
    return 0
  fi

  if [ -z "${ETHERS_PATH:-}" ] \
     && [ ! -d "/tmp/ethers-verify/node_modules/ethers" ] \
     && [ ! -d "${REPO_ROOT}/node_modules/ethers" ] \
     && ! node -e "require.resolve('ethers')" >/dev/null 2>&1; then
    if [ "$CI_MODE" = 1 ]; then
      die "CI 模式下缺少 ethers v5；请先执行 npm install --prefix /tmp/ethers-verify ethers@5"
    fi
    warn "未找到 ethers v5（设置 ETHERS_PATH 或安装到 /tmp/ethers-verify），跳过前端自动化验证"
    return 0
  fi

  info "运行前端自动化验证: node verify/frontend/verify_web3_page.cjs"
  if ! node verify/frontend/verify_web3_page.cjs 2>&1 | tee "$STATE_DIR/verify.log"; then
    die "前端自动化验证失败，日志见 $STATE_DIR/verify.log"
  fi
  ok "前端自动化验证通过"
}

# -----------------------------------------------------------------------------
# 汇总输出
# -----------------------------------------------------------------------------
print_summary() {
  local page_url="http://${WEB_HOST}:${WEB_PORT}/${PAGE_PATH}"
  echo ""
  echo "=================================================="
  echo " ContractTransfer 本地部署完成"
  echo "=================================================="
  if [ -f "$ENV_FILE" ]; then
    sed 's/^/  /' "$ENV_FILE"
  fi
  if [ "$NO_SERVE" = 0 ]; then
    echo "  前端页面: ${page_url}"
  fi
  echo "  部署记录: ${DEPLOY_RECORD_DIR}/latest.json"
  echo "  停止服务: ./deploy-contract-transfer.sh --stop"
  echo "=================================================="
}

main() {
  parse_args "$@"

  if [ "$STOP_ONLY" = 1 ]; then
    stop_services
    ok "已停止本脚本启动的服务"
    exit 0
  fi

  trap cleanup_on_exit EXIT

  check_dependencies
  start_anvil
  deploy_contracts
  start_web
  write_record
  run_verification
  print_summary
}

main "$@"
