"""给未使用 --state 启动的本地节点做一次在线快照，不中断浏览器连接。"""
import gzip
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import Request, urlopen


def rpc(method):
    payload = json.dumps(dict(jsonrpc="2.0", id=1, method=method, params=[])).encode()
    request = Request("http://127.0.0.1:8545", payload, {"Content-Type": "application/json"})
    with urlopen(request, timeout=30) as response:
        reply = json.load(response)
    if "error" in reply:
        raise RuntimeError(reply["error"])
    return reply["result"]


# 同一端口可能运行其他节点，不能用错误网络的状态覆盖多签测试链。
if not rpc("web3_clientVersion").lower().startswith("anvil/") or int(rpc("eth_chainId"), 16) != 31337:
    raise SystemExit("仅支持本地 Anvil 31337")
if any(int(n, 16) for n in rpc("txpool_status").values()):
    raise SystemExit("快照不保留交易池，请先处理待打包和排队的交易")

# dumpState 返回十六进制编码的压缩数据，--state 启动时需要 JSON 文件。
raw = bytes.fromhex(rpc("anvil_dumpState")[2:])
data = gzip.decompress(raw) if raw.startswith(b"\x1f\x8b") else raw
state = json.loads(data)
if not state.get("accounts") or "block" not in state:
    raise SystemExit("快照格式异常，未覆盖已有文件")
target = Path(__file__).resolve().parents[1] / ".anvil" / "state.json"
target.parent.mkdir(exist_ok=True)
# 写完再替换，避免中途退出留下半个 JSON，导致下一次启动失败。
with NamedTemporaryFile(dir=target.parent, delete=False) as tmp:
    tmp.write(data)
    tmp.flush()
    os.fsync(tmp.fileno())
os.replace(tmp.name, target)
print(f"已保存本地链快照 {target}，区块 {state.get('best_block_number')}")
