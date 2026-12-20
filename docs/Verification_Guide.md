# MultiSigWallet 验证说明（小白版）

> 这份文档用**用例图**和**泳道图**讲清楚两件事：
> 1. 这个多签钱包项目到底是干什么的；
> 2. 我是怎么一步步验证它"代码是对的、钱不会丢"的。
>
> 图中所有图都可以在 GitHub 网页或 VSCode 的 Markdown 预览里直接渲染（Mermaid）。

---

## 一、先用一句话理解这个项目

**多签钱包 = 一个需要多人共同同意才能花钱的保险箱。**

想象一家 3 个合伙人（Alice、Bob、Carol）的公司：

- 保险箱有 **3 把钥匙**，每人一把（`owners`）；
- 开保险箱要 **至少 2 个人**同时同意（`required = 2`，即 2/3 多签）；
- 把钱花出去前要经过三步：**发起提议（submit）→ 别人确认（confirm）→ 达到人数后执行（execute）**；
- 确认之后、执行之前还可以**反悔撤销（revoke）**。

对应到代码里的文件：

| 文件 | 作用（大白话） |
|---|---|
| `src/MultiSigWallet.sol` | 保险箱本体：管 owner、记录每笔提议、统计确认数、达到阈值才放款（支持 ETH 和 ERC20 两种钱） |
| `src/MockERC20.sol` | 演示用的"假代币"，用来测试 ERC20 转账，**只能用于本地演示** |
| `script/DeployMultiSig.s.sol` | 一键部署：创建 2/3 钱包 + 假代币，并给钱包打 1000 个代币 |
| `deploy.sh` | 部署脚本（起 Anvil、部署合约、起网页服务等） |
| `docs/MultiSigWallet_Web3.html` | 网页版操作界面（连 MetaMask 点按钮就能用） |
| `test/*.t.sol`、`script/SimulateFullFlow.s.sol`、`script/VerifyFullFlow.s.sol` | 自动化测试和验证脚本（本次验证新增/使用的部分） |

### 关键名词速查

| 名词 | 含义 |
|---|---|
| `owner` | 有钥匙的人（钱包共有人） |
| `required` | 一笔交易至少需要几个 owner 确认才能执行（本项目是 2） |
| `txId` | 交易编号（第 0 笔、第 1 笔……） |
| `confirmTransaction` | 确认某笔交易；**提交交易本身不算确认**，发起人也要单独确认 |
| `revokeConfirmation` | 撤销自己的确认（执行前都可以撤） |
| `executeTransaction` | 达到确认数后真正把币转出去，每笔只能执行一次 |
| ETH / ERC20 | 两种钱：ETH 是链上原生币，ERC20 是代币（本项目用 MockERC20 演示） |

---

## 二、用例图：这个系统里有哪些角色、能做什么

```mermaid
flowchart LR
    subgraph Actors["👥 角色（谁在用）"]
        OWNER["🧑‍💼 钱包所有者 Owner<br/>Alice / Bob / Carol"]
        ANY["🙋 任何人（含收款人 Dave）"]
        DEV["🛠️ 部署者（开发者）"]
        VERIFIER["🔍 验证者 / 测试人员"]
    end

    subgraph SYSTEM["🏦 MultiSigWallet 多签钱包系统"]
        UC1(["存入 ETH（receive）"])
        UC2(["提交交易<br/>submitTransaction"])
        UC3(["确认交易<br/>confirmTransaction"])
        UC4(["撤销确认<br/>revokeConfirmation"])
        UC5(["执行交易<br/>executeTransaction"])
        UC6(["查询 owner / 交易 / 确认人"])
        UC7(["部署钱包与 MockERC20<br/>DeployMultiSig.s.sol"])
        UC8(["用 dApp 网页操作<br/>MultiSigWallet_Web3.html"])
        UC9(["运行自动化测试与链上模拟"])
        UC10(["校验资金守恒与访问控制"])
    end

    subgraph RULES["🔒 合约里内置的规则（每次操作都要满足）"]
        R1(["只有 owner 才能<br/>提交/确认/撤销/执行"])
        R2(["交易必须存在<br/>且尚未执行"])
        R3(["执行前确认数<br/>必须 ≥ required"])
        R4(["同一笔交易<br/>只能执行一次"])
    end

    OWNER --> UC2
    OWNER --> UC3
    OWNER --> UC4
    OWNER --> UC5
    OWNER --> UC6
    OWNER --> UC8
    ANY --> UC1
    ANY --> UC6
    DEV --> UC7
    VERIFIER --> UC9
    VERIFIER --> UC10

    UC2 -. "«include»" .-> R1
    UC3 -. "«include»" .-> R1
    UC3 -. "«include»" .-> R2
    UC4 -. "«include»" .-> R1
    UC5 -. "«include»" .-> R1
    UC5 -. "«include»" .-> R2
    UC5 -. "«include»" .-> R3
    UC5 -. "«include»" .-> R4
```

**看图要点（小白版）**
- 左边是"人"，中间是"系统能做的事"（椭圆），右边是合约里写死的规则；
- 只有 `owner` 才能动钱包里钱相关的操作；**任何人**都可以往钱包里存钱；
- `executeTransaction` 是最关键的一步，它必须同时满足 4 条规则：是 owner、交易存在且未执行、确认数够、且只执行一次——这也是本次验证的重点。

---

## 三、泳道图 A：一笔多签交易的一生

每个竖框（这里横向排列）就是一条**泳道**，代表一个角色；箭头表示"这一步由谁做、做了什么"。

```mermaid
flowchart TB
    subgraph L_A["🅰️ 泳道 1：Alice（owner / 提议人）"]
        direction LR
        A1["① 提交交易<br/>submitTransaction(txId=0)"]
        A2["② 确认交易<br/>confirmTransaction(0)"]
        A3["⑥ 重新确认交易<br/>confirmTransaction(0)"]
    end

    subgraph L_B["🅱️ 泳道 2：Bob（owner / 确认人）"]
        direction LR
        B1["③ 确认交易<br/>confirmTransaction(0)"]
        B2{"④ 是否反悔？"}
        B3["⑤ 撤销确认<br/>revokeConfirmation(0)"]
    end

    subgraph L_C["🅾️ 泳道 3：Carol（owner / 执行人）"]
        direction LR
        C1["⑦ 执行交易<br/>executeTransaction(0)"]
    end

    subgraph L_S["🏦 泳道 4：MultiSigWallet 合约 + 链上状态"]
        direction LR
        S1{"检查：调用者是 owner？"}
        S2{"交易已存在<br/>且未执行？"}
        S3{"确认数 ≥ required？"}
        S4["先标记 executed = true<br/>再转账（防重入）"]
        S5["ETH：to.call{value}<br/>ERC20：token.transfer"]
        S6["确认数 -1，回到 1/3"]
        S7["失败则整体回滚<br/>executed 仍为 false"]
    end

    A1 --> B1
    B1 --> A2
    A2 --> B2
    B2 -- "不撤销，2/3 达成" --> C1
    B2 -- "撤销" --> B3
    B3 --> S6
    S6 --> A3
    A3 --> C1

    A1 -.-> S1
    B1 -.-> S1
    A2 -.-> S1
    B3 -.-> S1
    C1 -.-> S1
    S1 --> S2 --> S3 --> S4 --> S5
    S4 -. "转账失败" .-> S7
```

**用文字讲一遍流程**

1. Alice 提议"把这笔钱转给 Dave"（交易编号 0），此时确认数 = 0；
2. Alice 自己也要点一次确认；Bob 再确认一次 → 确认数 = 2，达到 2/3 阈值；
3. Carol 执行交易 → 合约检查通过后把币转给 Dave，并把交易标记为"已执行"；
4. 如果 Bob 在执行前反悔了，可以撤销确认 → 确认数掉回 1，此时谁都不能执行；Alice 或 Carol 可以再重新确认凑够 2 人；
5. 交易一旦执行，就再也不能被确认、撤销或二次执行（重复执行会报 `tx already executed`）。

---

## 四、泳道图 B：我是怎么验证这个项目的

验证分四条泳道：**我负责设计和下结论**，**forge 负责自动化测试**，**Anvil 是真实的本地区块链**，**最后用完全独立的工具（Python + 裸 JSON-RPC）再核对一遍链上结果**。

```mermaid
flowchart TB
    subgraph V["🧑‍🔬 泳道 1：验证者（我）"]
        direction LR
        V1["明确验证目标<br/>不变量 + 资金安全 + 权限"]
        V2["人工审查合约与部署脚本"]
        V3["设计验证方案<br/>（单元 / fuzz / 不变量 / 链上 E2E）"]
        V4["汇总结论与风险清单"]
    end

    subgraph F["⚒️ 泳道 2：forge 测试工具"]
        direction LR
        F1["forge build<br/>forge fmt --check"]
        F2["跑原有 12 个测试<br/>（建立基线）"]
        F3["新增 25 个验证用例<br/>+ 6 条状态机不变量"]
        F4["fuzz 200 次<br/>不变量 128 轮 × 深度 100"]
        F5["forge coverage<br/>检查覆盖率"]
    end

    subgraph N["⛓️ 泳道 3：Anvil 本地区块链"]
        direction LR
        N1["启动全新 Anvil<br/>127.0.0.1:8547"]
        N2["SimulateFullFlow 广播<br/>18 笔真实签名交易"]
        N3["部署 2/3 钱包 + MockERC20<br/>存入 5 ETH"]
        N4["tx0：1 ETH 给 Dave<br/>tx1：100 MTK 给 Dave"]
        N5["tx2：撤销后重新确认<br/>再次执行 0.5 ETH"]
        N6["异常预检：非 owner /<br/>重复执行 / 已执行后确认"]
    end

    subgraph R["🔍 泳道 4：独立核对（不依赖 forge 脚本）"]
        direction LR
        R1["VerifyFullFlow 只读脚本<br/>断言链上状态"]
        R2["Python + curl 裸 JSON-RPC<br/>查余额 / 回执 / 事件日志"]
        R3["得出结论<br/>43 测试全过 · 覆盖率 100%<br/>18/18 交易成功"]
    end

    V1 --> V2 --> F1
    V2 --> V3 --> F3
    F1 --> F2 --> F3
    F3 --> F4 --> F5
    F5 --> N1
    N1 --> N2 --> N3 --> N4 --> N5 --> N6
    N6 --> R1 --> R2 --> R3
    R3 --> V4
    V3 --> V4
```

### 每条泳道具体在干什么

| 泳道 | 做了什么 | 结果 |
|---|---|---|
| 验证者 | 先想清楚"什么算对"：只有 owner 能动钱、不到 2 人不能执行、每笔只能执行一次、钱包余额 = 存入 − 转出 | 形成 6 条不变量和 25 个测试点 |
| forge | 写测试、跑测试、随机 fuzz、状态机不变量、覆盖率 | 43 个测试全过；`MultiSigWallet.sol` 行/语句/函数覆盖率 100%，分支 96.97% |
| Anvil | 起一条全新的本地链，用 4 个不同私钥真实发交易走完整流程 | 18 笔交易回执全部成功（status = 0x1），最终余额精确对账 |
| 独立核对 | 换一种工具（Python 直接调 JSON-RPC）读链上数据，避免"自己验证自己" | 钱包 3.5 ETH、Dave 净收 1.5 ETH、钱包 900 MTK、Dave 100 MTK、3 笔交易全部已执行 |

### 链上模拟后的"对账表"

| 检查项 | 模拟前 | 模拟后 | 是否和预期一致 |
|---|---|---|---|
| 钱包 ETH | 0 | 3.5 ETH（存入 5 − 转出 1 − 0.5） | ✅ |
| Dave ETH | 10000 ETH（Anvil 默认） | 10001.5 ETH（+1.5） | ✅ |
| 钱包 MTK | 0 | 900（1000 − 100） | ✅ |
| Dave MTK | 0 | 100 | ✅ |
| 交易总数 | 0 | 3（全部 executed = true） | ✅ |
| 交易回执 | — | 18/18 成功 | ✅ |
| 事件日志 | — | 21 条，与操作一一对应 | ✅ |
| 异常操作 | — | 非 owner 提交、重复执行、执行后再确认均被合约拒绝 | ✅ |

### 验证里暴露的"不完美之处"（给初学者看的提醒）

| 发现 | 小白解释 | 影响 |
|---|---|---|
| `MockERC20.mint` 谁都能调用 | 假代币可以随便增发 | 只能本地演示用，不能当真实资产 |
| owner 名单部署后不能改 | 钥匙丢了/泄露了没法在合约里换人 | 真实使用前要考虑好钥匙保管 |
| 只支持标准 ERC20 的 `transfer` | 有些特殊代币（不返回值、扣手续费）会不兼容 | 支持真实代币前要适配和测试 |
| 撤销后重新凑够 2 人，阈值事件会再发一次 | 同一条"已达成"通知可能收到两次 | 前端监听时要能容忍重复通知 |

---

## 五、想自己动手跑一遍？按顺序执行这些命令

```bash
# 1. 编译 + 跑全部测试（含新增验证测试）
forge build
forge test

# 2. 查看覆盖率
forge coverage --report summary

# 3. 启动一条全新的本地链（另开一个终端）
anvil --port 8547

# 4. 在新终端里广播完整业务流程（18 笔真实交易）
forge script script/SimulateFullFlow.s.sol --rpc-url http://127.0.0.1:8547 --broadcast

# 5. 只读校验链上最终状态（把部署脚本输出的两个地址填进去）
SIM_WALLET=0x5FbDB2315678afecb367f032d93F642f64180aa3 \
SIM_TOKEN=0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512 \
forge script script/VerifyFullFlow.s.sol --rpc-url http://127.0.0.1:8547
```

> 提示：步骤 4 的脚本使用的是 Anvil 自带的公开测试私钥，只能用于本地开发，**千万不要把真实资产打进这些账户**。
