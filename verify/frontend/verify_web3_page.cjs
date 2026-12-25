#!/usr/bin/env node
/**
 * ContractTransfer_Web3.html 独立验证脚本
 *
 * 目标：在不安装/不操作 MetaMask 的情况下，尽可能完整地验证前端页面。
 * 独立性：不导入任何业务合约源码（src/*.sol），只通过
 *   1) 读取页面 HTML 与 .env.contracttransfer
 *   2) 读取 forge 编译产物 out/**\/*.json 的 ABI 做静态签名比对
 *   3) 通过 JSON-RPC 与本地 Anvil（http://127.0.0.1:8545）交互
 * 完成验证。
 *
 * 验证内容：
 *   A. 静态检查：内联脚本语法、onclick 绑定的函数存在、getElementById 的 id 都存在、
 *      页面 ABI 与编译产物 ABI 的名称/参数/可变性一致、ethers CDN 已引入。
 *   B. 只读流程（无需钱包）：读取配置、网络徽标、refreshState 填充状态面板。
 *   C. 连接流程（mock window.ethereum）：未连接时提示、切换链 31337、
 *      4902 时 wallet_addEthereumChain、连接后回填输入框。
 *   D. 阶段 1~7 + mint 全流程：真实发交易到 Anvil，用独立 provider 断言链上状态。
 *   E. 失败路径：0 金额、非法地址、余额不足、未 approve、非 owner。
 *   F. 自动刷新：在页面之外用小狐狸同款私钥直接发一笔交易（模拟在 MetaMask 里点“发送”），
 *      验证页面自动检测新区块、刷新余额，并把外部交易写进日志。
 *
 * 前置条件：
 *   - Anvil 运行在 127.0.0.1:8545（Chain ID 31337）
 *   - 已执行 forge script script/DeployContractTransfer.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
 *   - 已执行 forge build（生成 out/ 产物）
 *   - 可 require 到 ethers v5：设置环境变量 ETHERS_PATH，或安装到 /tmp/ethers-verify
 *
 * 用法：
 *   node verify/frontend/verify_web3_page.cjs
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '../..');
const RPC_URL = 'http://127.0.0.1:8545';
const HTML_PATH = path.join(ROOT, 'docs/ContractTransfer_Web3.html');
const ENV_PATH = path.join(ROOT, '.env.contracttransfer');

function loadEthers() {
    const candidates = [
        process.env.ETHERS_PATH,
        '/tmp/ethers-verify/node_modules/ethers',
        'ethers'
    ].filter(Boolean);
    for (const c of candidates) {
        try {
            return require(c);
        } catch (_) { /* try next */ }
    }
    throw new Error('未找到 ethers v5，请设置 ETHERS_PATH 或 npm install ethers@5');
}

const ethers = loadEthers();

async function main() {

// ==================== 断言工具 ====================

let passed = 0;
const failures = [];

function check(cond, msg) {
    if (cond) {
        passed++;
        console.log('  ✅ ' + msg);
    } else {
        failures.push(msg);
        console.log('  ❌ ' + msg);
    }
}

function section(title) {
    console.log('\n=== ' + title + ' ===');
}

// ==================== JSON-RPC 转发 ====================

async function rpcForward(method, params) {
    const res = await fetch(RPC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params || [] })
    });
    const json = await res.json();
    if (json.error) {
        const err = new Error(json.error.message);
        err.code = json.error.code;
        err.data = json.error.data;
        throw err;
    }
    return json.result;
}

// ==================== 页面运行环境（mock DOM / fetch / window.ethereum） ====================

const envText = fs.readFileSync(ENV_PATH, 'utf8');
const env = {};
for (const line of envText.split('\n')) {
    const i = line.indexOf('=');
    if (i > 0) env[line.slice(0, i)] = line.slice(i + 1).trim();
}

const ACCOUNT0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266'; // Anvil #0，部署者/owner
const ACCOUNT1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'; // Anvil #1，非 owner
const ANVIL_KEY0 = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'; // Anvil #0 私钥（仅本地测试链）
const ALICE = ethers.utils.getAddress('0x000000000000000000000000000000000000beef');

function makeElement(id) {
    return {
        id,
        value: '',
        textContent: '',
        innerHTML: '',
        className: '',
        style: {},
        scrollTop: 0,
        scrollHeight: 0,
        children: [],
        appendChild(child) { this.children.push(child); },
        addEventListener() {}
    };
}

const elements = new Map();
function getElementById(id) {
    if (!elements.has(id)) elements.set(id, makeElement(id));
    return elements.get(id);
}

const alerts = [];
const ethereumCalls = [];
const listeners = {};
let reloads = 0;

const mockEthereum = {
    chainId: '0x7a69',
    account: ACCOUNT0,
    switchError4902Once: false,
    async request({ method, params }) {
        ethereumCalls.push({ method, params });
        switch (method) {
            case 'eth_chainId':
                return this.chainId;
            case 'eth_accounts':
            case 'eth_requestAccounts':
                return [this.account];
            case 'wallet_switchEthereumChain':
                if (this.switchError4902Once) {
                    this.switchError4902Once = false;
                    const err = new Error('Unrecognized chain ID');
                    err.code = 4902;
                    throw err;
                }
                this.chainId = params[0].chainId;
                return null;
            case 'wallet_addEthereumChain':
                this.chainId = params[0].chainId;
                return null;
            case 'eth_sendTransaction': {
                const tx = Object.assign({}, params[0]);
                if (!tx.from) tx.from = this.account;
                return rpcForward(method, [tx]);
            }
            default:
                return rpcForward(method, params);
        }
    },
    on(event, cb) { listeners[event] = cb; }
};

let loadHandler = null;

const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    URL,
    ethers,
    fetch: async (url) => {
        if (String(url).includes('.env.contracttransfer')) {
            return { ok: true, status: 200, text: async () => envText };
        }
        return { ok: false, status: 404, text: async () => '' };
    },
    alert: (msg) => alerts.push(msg),
    document: {
        getElementById,
        createElement: (tag) => makeElement(tag)
    },
    location: { reload: () => { reloads++; } },
    window: {
        ethereum: mockEthereum,
        addEventListener(event, cb) { if (event === 'load') loadHandler = cb; }
    }
};

const ctx = vm.createContext(sandbox);
const html = fs.readFileSync(HTML_PATH, 'utf8');

// ==================== A. 静态检查 ====================

section('A. 静态检查');

const scriptMatch = html.match(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/);
check(!!scriptMatch, '页面存在内联 <script>');
const pageScript = scriptMatch[1];

let syntaxOk = true;
try {
    new vm.Script(pageScript, { filename: 'ContractTransfer_Web3.html' });
} catch (e) {
    syntaxOk = false;
    console.log('    语法错误：' + e.message);
}
check(syntaxOk, '内联脚本语法正确（vm.Script 编译通过）');
check(/ethers[^"']*\.min\.js/i.test(html), '页面引入了 ethers CDN 脚本');

const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
const referencedIds = [...new Set([...pageScript.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]))];
const missingIds = referencedIds.filter((id) => !htmlIds.has(id));
check(missingIds.length === 0, '脚本引用的所有元素 id 都存在于 HTML 中（缺失：' + (missingIds.join(',') || '无') + '）');

const onclickFns = [...new Set([...html.matchAll(/onclick="([A-Za-z0-9_]+)\(/g)].map((m) => m[1]))];

vm.runInContext(pageScript, ctx, { filename: 'ContractTransfer_Web3.html' });

const missingFns = onclickFns.filter((fn) => vm.runInContext(`typeof ${fn}`, ctx) !== 'function');
check(missingFns.length === 0, '所有 onclick 绑定的函数都存在（共 ' + onclickFns.length + ' 个，缺失：' + (missingFns.join(',') || '无') + '）');

// 页面 ABI 与编译产物 ABI 比对
function loadArtifactAbi(rel) {
    const json = JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    return json.abi;
}
const artifacts = {
    SENDER_ABI: loadArtifactAbi('out/ContractTransfer.sol/FundSender.json'),
    RECEIVER_ABI: loadArtifactAbi('out/ContractTransfer.sol/FundReceiver.json'),
    ERC20_ABI: loadArtifactAbi('out/MockERC20.sol/MockERC20.json')
};

for (const [abiName, artifactAbi] of Object.entries(artifacts)) {
    const pageAbi = vm.runInContext(abiName, ctx);
    let allMatch = true;
    for (const fragStr of pageAbi) {
        const frag = ethers.utils.FunctionFragment.from(fragStr.replace(/^function\s+/, ''));
        const sig = frag.format('sighash');
        const hit = artifactAbi.find((item) => {
            if (item.type !== 'function' || item.name !== frag.name) return false;
            const types = (item.inputs || []).map((i) => i.type).join(',');
            const expectedTypes = frag.inputs.map((i) => i.type).join(',');
            return types === expectedTypes && item.stateMutability === frag.stateMutability;
        });
        if (!hit) {
            allMatch = false;
            console.log(`    ${abiName} 中的 ${sig} 与编译产物不一致`);
        }
    }
    check(allMatch, `${abiName} 全部 ${pageAbi.length} 个函数与编译产物 ABI 一致（名称/参数/可变性）`);
}

// ==================== B. 只读流程（无钱包） ====================

section('B. 只读流程（不依赖 MetaMask）');

check(typeof loadHandler === 'function', 'window load 事件已注册 init');
await loadHandler();

check(vm.runInContext('config.sender', ctx) === env.CONTRACT_TRANSFER_SENDER, '从 .env.contracttransfer 读取 sender');
check(vm.runInContext('config.receiver', ctx) === env.CONTRACT_TRANSFER_RECEIVER, '从 .env.contracttransfer 读取 receiver');
check(vm.runInContext('config.token', ctx) === env.CONTRACT_TRANSFER_TOKEN, '从 .env.contracttransfer 读取 token');
check(getElementById('senderAddress').value === env.CONTRACT_TRANSFER_SENDER, 'sender 地址回填到输入框');
check(getElementById('networkStatus').textContent === '本地链 31337', '网络徽标显示 本地链 31337');

const readProvider = new ethers.providers.JsonRpcProvider(RPC_URL);
const senderContract = new ethers.Contract(env.CONTRACT_TRANSFER_SENDER, artifacts.SENDER_ABI, readProvider);
const receiverContract = new ethers.Contract(env.CONTRACT_TRANSFER_RECEIVER, artifacts.RECEIVER_ABI, readProvider);
const tokenContract = new ethers.Contract(env.CONTRACT_TRANSFER_TOKEN, artifacts.ERC20_ABI, readProvider);

check((await receiverContract.owner()) === ACCOUNT0, '链上 FundReceiver.owner 是 Anvil 账户 #0');
check(getElementById('stOwner').textContent === ACCOUNT0, '状态面板 stOwner 已填充');
check(getElementById('stSenderEth').textContent === ethers.utils.formatEther(await readProvider.getBalance(env.CONTRACT_TRANSFER_SENDER)) + ' ETH', '状态面板 stSenderEth 与链上一致');
check(getElementById('stSenderToken').textContent === ethers.utils.formatEther(await tokenContract.balanceOf(env.CONTRACT_TRANSFER_SENDER)) + ' MTK', '状态面板 stSenderToken 与链上一致');

// ==================== C. 连接流程（mock MetaMask） ====================

section('C. 连接流程（mock window.ethereum）');

getElementById('s1Amount').value = '1';
alerts.length = 0;
await vm.runInContext('stage1DepositEth()', ctx);
check(alerts.includes('请先连接 MetaMask'), '未连接钱包时发起交易会提示"请先连接 MetaMask"');

// 测试 4902 分支：切换失败后走 wallet_addEthereumChain
mockEthereum.chainId = '0x1';
mockEthereum.switchError4902Once = true;
ethereumCalls.length = 0;
await vm.runInContext('ensureLocalNetwork()', ctx);
const addCall = ethereumCalls.find((c) => c.method === 'wallet_addEthereumChain');
check(!!addCall && addCall.params[0].chainId === '0x7a69' && addCall.params[0].rpcUrls[0] === RPC_URL, '网络不存在(4902)时调用 wallet_addEthereumChain 添加本地链');
mockEthereum.chainId = '0x7a69';

// 正常连接：先切链，再请求账户
mockEthereum.chainId = '0x1';
ethereumCalls.length = 0;
await vm.runInContext('connectWallet()', ctx);
const switchCall = ethereumCalls.find((c) => c.method === 'wallet_switchEthereumChain');
check(!!switchCall && switchCall.params[0].chainId === '0x7a69', '连接前调用 wallet_switchEthereumChain 切到 31337');
check(vm.runInContext('account', ctx) === ACCOUNT0, '连接后 account 为当前账户');
check(getElementById('s2To').value === ACCOUNT0 && getElementById('s5To').value === ACCOUNT0 && getElementById('s7To').value === ACCOUNT0 && getElementById('mintTo').value === ACCOUNT0, '连接后回填 s2To / s5To / s7To / mintTo');
check(getElementById('walletStatus').textContent === '已连接 ' + ACCOUNT0.slice(0, 6) + '...' + ACCOUNT0.slice(-4), '钱包状态徽标显示已连接');

// ==================== D. 阶段 1~7 + mint 全流程 ====================

section('D. 阶段 1~7 + mint 全流程（真实交易）');

function logLines() {
    return getElementById('log').children.map((c) => c.textContent);
}

async function runStage(fnName, expectOk, expectedError) {
    const before = logLines().length;
    const pending = vm.runInContext(fnName + '()', ctx);
    // 页面点击操作按钮会先弹出确认框；这里自动点「确认」继续发交易
    await new Promise((r) => setTimeout(r, 0));
    if (getElementById('confirmMask').style.display === 'flex') {
        vm.runInContext('modalChoice(true)', ctx);
    }
    await pending;
    const added = logLines().slice(before).join('\n');
    if (expectOk) {
        check(added.includes('✅'), `${fnName} 执行成功并输出 ✅ 日志`);
        check(!added.includes('❌'), `${fnName} 无失败日志`);
    } else {
        check(added.includes('❌'), `${fnName} 失败路径输出 ❌ 日志`);
        if (expectedError) check(added.includes(expectedError), `${fnName} 错误信息包含 "${expectedError}"`);
    }
    return added;
}

const beforeReceiverEth = await readProvider.getBalance(env.CONTRACT_TRANSFER_RECEIVER);
const beforeSenderEth = await readProvider.getBalance(env.CONTRACT_TRANSFER_SENDER);
const beforeAliceEth = await readProvider.getBalance(ALICE);
const beforeAliceToken = await tokenContract.balanceOf(ALICE);
const beforeSenderToken = await tokenContract.balanceOf(env.CONTRACT_TRANSFER_SENDER);
const beforeReceiverToken = await tokenContract.balanceOf(env.CONTRACT_TRANSFER_RECEIVER);
const beforeAccountToken = await tokenContract.balanceOf(ACCOUNT0);
const beforeAccountDeposit = await receiverContract.ethDeposits(ACCOUNT0);
const beforeSenderDeposit = await receiverContract.ethDeposits(env.CONTRACT_TRANSFER_SENDER);
const beforeTotalEth = await receiverContract.totalETHReceived();
const beforeSenderTokenDeposit = await receiverContract.tokenDeposits(env.CONTRACT_TRANSFER_TOKEN, env.CONTRACT_TRANSFER_SENDER);
const beforeAccountTokenDeposit = await receiverContract.tokenDeposits(env.CONTRACT_TRANSFER_TOKEN, ACCOUNT0);

// 操作确认框：点击按钮先弹出说明，选「取消」不发送任何交易
getElementById('s1Amount').value = '1';
const cancelBeforeLogs = logLines().length;
const cancelPending = vm.runInContext('stage1DepositEth()', ctx);
await new Promise((r) => setTimeout(r, 0));
check(getElementById('confirmMask').style.display === 'flex', '点击操作按钮先弹出确认框');
const modalBodyText = getElementById('confirmBody').textContent;
check(
    modalBodyText.includes('资金/权限流向') && modalBodyText.includes('预期结果') && modalBodyText.includes('→'),
    '确认框说明操作、资金流向与预期结果'
);
vm.runInContext('modalChoice(false)', ctx);
await cancelPending;
check(
    getElementById('confirmMask').style.display === 'none' &&
    logLines().slice(cancelBeforeLogs).join('\n').includes('已取消'),
    '点击取消关闭确认框且不发送交易'
);

// 阶段 1：存入 1 ETH
getElementById('s1Amount').value = '1';
await runStage('stage1DepositEth', true);
check((await readProvider.getBalance(env.CONTRACT_TRANSFER_RECEIVER)).eq(beforeReceiverEth.add(ethers.utils.parseEther('1'))), '阶段1：FundReceiver ETH 余额 +1');
check((await receiverContract.ethDeposits(ACCOUNT0)).eq(beforeAccountDeposit.add(ethers.utils.parseEther('1'))), '阶段1：ethDeposits[账户0] +1 ETH');
check((await receiverContract.totalETHReceived()).eq(beforeTotalEth.add(ethers.utils.parseEther('1'))), '阶段1：totalETHReceived +1 ETH');
check(getElementById('stMyEthDeposit').textContent === ethers.utils.formatEther(beforeAccountDeposit.add(ethers.utils.parseEther('1'))) + ' ETH', '阶段1：状态面板 stMyEthDeposit 与链上一致');

// 阶段 2：FundSender → Alice 0.5 ETH
getElementById('s2To').value = ALICE;
getElementById('s2Amount').value = '0.5';
await runStage('stage2SendEth', true);
check((await readProvider.getBalance(ALICE)).eq(beforeAliceEth.add(ethers.utils.parseEther('0.5'))), '阶段2：Alice ETH 余额 +0.5');
check((await readProvider.getBalance(env.CONTRACT_TRANSFER_SENDER)).eq(beforeSenderEth.sub(ethers.utils.parseEther('0.5'))), '阶段2：FundSender ETH 余额 -0.5');

// 阶段 3：depositTo 0.4 ETH
getElementById('s3Amount').value = '0.4';
await runStage('stage3DepositTo', true);
check((await receiverContract.ethDeposits(env.CONTRACT_TRANSFER_SENDER)).eq(beforeSenderDeposit.add(ethers.utils.parseEther('0.4'))), '阶段3：ethDeposits[FundSender] +0.4 ETH');

// 阶段 4：裸转账 0.3 ETH（触发 receive）
getElementById('s4Amount').value = '0.3';
await runStage('stage4BareTransfer', true);
check((await receiverContract.ethDeposits(env.CONTRACT_TRANSFER_SENDER)).eq(beforeSenderDeposit.add(ethers.utils.parseEther('0.7'))), '阶段4：ethDeposits[FundSender] 累计 +0.7 ETH');
check((await receiverContract.totalETHReceived()).eq(beforeTotalEth.add(ethers.utils.parseEther('1.7'))), '阶段4：totalETHReceived +1.7 ETH');

// 阶段 5：sendERC20 10 MTK → Alice
getElementById('s5To').value = ALICE;
getElementById('s5Amount').value = '10';
await runStage('stage5SendErc20', true);
check((await tokenContract.balanceOf(ALICE)).eq(beforeAliceToken.add(ethers.utils.parseEther('10'))), '阶段5：Alice MTK +10');
check((await tokenContract.balanceOf(env.CONTRACT_TRANSFER_SENDER)).eq(beforeSenderToken.sub(ethers.utils.parseEther('10'))), '阶段5：FundSender MTK -10');

// 阶段 6（合约路径）：depositERC20To 20 MTK
getElementById('s6Amount').value = '20';
await runStage('stage6ContractPull', true);
check((await tokenContract.balanceOf(env.CONTRACT_TRANSFER_RECEIVER)).eq(beforeReceiverToken.add(ethers.utils.parseEther('20'))), '阶段6合约路径：FundReceiver MTK +20');
check((await receiverContract.tokenDeposits(env.CONTRACT_TRANSFER_TOKEN, env.CONTRACT_TRANSFER_SENDER)).eq(beforeSenderTokenDeposit.add(ethers.utils.parseEther('20'))), '阶段6合约路径：tokenDeposits[FundSender] +20');
check((await tokenContract.allowance(env.CONTRACT_TRANSFER_SENDER, env.CONTRACT_TRANSFER_RECEIVER)).eq(0), '阶段6合约路径：授权额度已消耗为 0');

// 测试代币工具：mint 100 MTK 给账户 0
getElementById('mintTo').value = ACCOUNT0;
getElementById('mintAmount').value = '100';
await runStage('mintToken', true);
check((await tokenContract.balanceOf(ACCOUNT0)).eq(beforeAccountToken.add(ethers.utils.parseEther('100'))), 'mint：账户0 MTK +100');

// 阶段 6（EOA 路径）：approve + depositERC20 5 MTK
getElementById('s6Amount').value = '5';
await runStage('stage6EoaApprove', true);
check((await tokenContract.allowance(ACCOUNT0, env.CONTRACT_TRANSFER_RECEIVER)).eq(ethers.utils.parseEther('5')), '阶段6 EOA：allowance = 5');
await runStage('stage6EoaDeposit', true);
check((await tokenContract.balanceOf(ACCOUNT0)).eq(beforeAccountToken.add(ethers.utils.parseEther('95'))), '阶段6 EOA：账户0 MTK 净 +95');
check((await receiverContract.tokenDeposits(env.CONTRACT_TRANSFER_TOKEN, ACCOUNT0)).eq(beforeAccountTokenDeposit.add(ethers.utils.parseEther('5'))), '阶段6 EOA：tokenDeposits[账户0] +5');
check((await tokenContract.allowance(ACCOUNT0, env.CONTRACT_TRANSFER_RECEIVER)).eq(0), '阶段6 EOA：allowance 消耗为 0');

// 阶段 7：owner 提现
getElementById('s7To').value = ACCOUNT0;
getElementById('s7EthAmount').value = '0.2';
const beforeWithdrawReceiverEth = await readProvider.getBalance(env.CONTRACT_TRANSFER_RECEIVER);
await runStage('stage7WithdrawEth', true);
check((await readProvider.getBalance(env.CONTRACT_TRANSFER_RECEIVER)).eq(beforeWithdrawReceiverEth.sub(ethers.utils.parseEther('0.2'))), '阶段7 ETH：FundReceiver 余额 -0.2');

getElementById('s7TokenAmount').value = '3';
await runStage('stage7WithdrawErc20', true);
check((await tokenContract.balanceOf(ACCOUNT0)).eq(beforeAccountToken.add(ethers.utils.parseEther('98'))), '阶段7 ERC20：账户0 MTK 净 +98');
check((await tokenContract.balanceOf(env.CONTRACT_TRANSFER_RECEIVER)).eq(beforeReceiverToken.add(ethers.utils.parseEther('22'))), '阶段7 ERC20：FundReceiver MTK 净 +22');

// ==================== E. 失败路径 ====================

section('E. 失败路径');

// 阶段 1：金额为 0
getElementById('s1Amount').value = '0';
await runStage('stage1DepositEth', false, 'zero value');

// 阶段 2：非法地址 → alert
getElementById('s2To').value = 'not-an-address';
alerts.length = 0;
await vm.runInContext('stage2SendEth()', ctx);
check(alerts.includes('接收地址无效'), '非法接收地址会 alert "接收地址无效"');
getElementById('s2To').value = ALICE;

// 阶段 5：余额不足
getElementById('s5Amount').value = '999999';
await runStage('stage5SendErc20', false, 'insufficient token');

// 阶段 6 EOA：未 approve 直接划转
getElementById('s6Amount').value = '7';
await runStage('stage6EoaDeposit', false, 'not allowed');

// 阶段 7：切换为非 owner 账户
mockEthereum.account = ACCOUNT1;
listeners.accountsChanged([ACCOUNT1]);
await new Promise((r) => setTimeout(r, 500));
check(vm.runInContext('account', ctx) === ACCOUNT1, 'accountsChanged 事件更新当前账户为账户 #1');
getElementById('s7EthAmount').value = '0.1';
await runStage('stage7WithdrawEth', false, 'not owner');

// 切回 owner 账户
mockEthereum.account = ACCOUNT0;
listeners.accountsChanged([ACCOUNT0]);
await new Promise((r) => setTimeout(r, 500));

// 阶段 7 ERC20：余额不足
getElementById('s7TokenAmount').value = '999999';
await runStage('stage7WithdrawErc20', false, 'insufficient balance');

// ==================== F. 小狐狸外部操作自动反映到页面 ====================

section('F. 小狐狸外部操作自动反映到页面（区块自动刷新）');

// 重置基线，等待自动刷新记录当前区块号
vm.runInContext('lastSeenBlock = null;', ctx);
await new Promise((r) => setTimeout(r, 3500));

const logsBeforeExternal = logLines().length;
const accountEthBefore = getElementById('accountEth').textContent;
const externalWallet = new ethers.Wallet(ANVIL_KEY0, readProvider);
const extTx = await externalWallet.sendTransaction({
    to: ALICE,
    value: ethers.utils.parseEther('0.05')
});
await extTx.wait();
const extHashShort = extTx.hash.slice(0, 6) + '...' + extTx.hash.slice(-4);

let externalSeen = false;
for (let i = 0; i < 16; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const added = logLines().slice(logsBeforeExternal).join('\n');
    if (added.includes(extHashShort) && added.includes('检测到新区块')) {
        externalSeen = true;
        break;
    }
}
const addedExternalLogs = logLines().slice(logsBeforeExternal).join('\n');
check(externalSeen && addedExternalLogs.includes('检测到 MetaMask/外部交易'), '外部交易被自动发现并写入页面日志');
check(addedExternalLogs.includes('检测到新区块'), '新区块触发页面自动刷新');
check(getElementById('accountEth').textContent !== accountEthBefore, '外部交易后页面账户 ETH 余额自动变化');
check(
    getElementById('accountEth').textContent === ethers.utils.formatEther(await readProvider.getBalance(ACCOUNT0)) + ' ETH',
    '自动刷新后的账户 ETH 与最新链上余额一致'
);

// ==================== G. 变化明细与全局折线图 ====================

section('G. 变化明细与全局折线图');

const chartSvg = getElementById('chartBox').innerHTML || '';
check(chartSvg.includes('<svg') && chartSvg.includes('<polyline'), '全局折线图已生成 SVG 折线与数据点');
const legendHtml = getElementById('chartLegend').innerHTML || '';
check(legendHtml.includes('FundSender ETH') && legendHtml.includes('FundReceiver ETH'), '折线图显示系列图例');
const opsHtml = getElementById('chartOps').innerHTML || '';
check(opsHtml.includes('depositETH') && opsHtml.includes('sendETH'), '折线图时间线标记了执行过的操作');
const changeText = getElementById('changeBox').textContent || '';
check(changeText.includes('你的账户 ETH') && changeText.includes('→'), '最近一次变化面板显示余额前后对比');

// 停止页面定时器，避免验证脚本无法退出
vm.runInContext('stopAutoRefresh()', ctx);

// ==================== 结果汇总 ====================

console.log('\n========================================');
console.log(`通过 ${passed} 项，失败 ${failures.length} 项`);
if (failures.length > 0) {
    console.log('失败项：');
    for (const f of failures) console.log('  - ' + f);
    process.exitCode = 1;
} else {
    console.log('全部验证通过 ✅');
}

}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
