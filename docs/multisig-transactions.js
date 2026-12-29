// MTK 有 18 位小数。用户输入和余额都转成最小单位，不能先用浮点数四舍五入。
function parseMtk(text) {
    if (!/^\d+(?:\.\d{1,18})?$/.test(text)) throw Error('请输入正数，最多 18 位小数');
    const units = ethers.utils.parseUnits(text, 18);
    if (units.isZero() || units.gt(ethers.constants.MaxUint256)) throw Error('金额超出有效范围');
    return units;
}
function presetMtk(balance, percent) {
    // 不足最小单位的一部分向下取整，100% 必须等于可用余额。
    return ethers.utils.formatUnits(balance.mul(percent).div(100), 18);
}
function proposalId(text) {
    return /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : NaN;
}
function submittedId(wallet, receipt) {
    // 多人可在同一区块提交，交易总数减一可能属于另一个人。只信任本次回执中的钱包事件。
    for (const entry of receipt.logs) {
        if (entry.address.toLowerCase() !== wallet.address.toLowerCase()) continue;
        try {
            const event = wallet.interface.parseLog(entry);
            if (event.name === 'SubmitTransaction') return event.args.txId.toNumber();
        } catch { /* 忽略同一合约的其他事件 */ }
    }
    return null;
}

// 已执行的提案不会再变化。未执行的只读取当前页，getTransaction 已含确认数。
function proposalPage(count, page, size = 10) {
    const pages = Math.max(1, Math.ceil(count / size));
    const index = Math.max(0, Math.min(page, pages - 1));
    const end = count - index * size;
    return {index, pages, ids:Array.from({length:Math.min(size,end)}, (_,i)=>end-1-i)};
}
function proposalReader() {
    let contract, finalized = new Map();
    return async (wallet, id, blockTag, reset = false) => {
        if (reset || contract !== wallet) {
            contract = wallet;
            finalized = new Map();
        }
        const cache = finalized;
        if (cache.has(id)) return cache.get(id);
        const tx = await wallet.getTransaction(id, {blockTag});
        if (tx.executed) cache.set(id, tx);
        return tx;
    };
}

// 只保存公开的广播信息。页面恢复后按原链、钱包和发送账户查询回执，绝不重新签名。
const monitor = (() => {
    const memory = new Map();
    const id = name => typeof document === 'undefined' ? null : document.getElementById(name);
    const put = (name,value) => { const node=id(name); if(node) node.textContent=value; };
    const methodNames = {submitTransaction:'提交',confirmTransaction:'确认',revokeConfirmation:'撤销',executeTransaction:'执行'};
    let activeKey, version=0, active;
    function read(key) {
        try { return JSON.parse(localStorage.getItem(key) || '[]'); }
        catch { return memory.get(key) || []; }
    }
    function save(record) {
        if(!record.hash) return;
        const all=[record,...read(record.key).filter(item=>item.hash!==record.hash)];
        const keep=all.filter(r=>!r.finished).concat(all.filter(r=>r.finished).slice(0,100));
        memory.set(record.key,keep);
        try { localStorage.setItem(record.key,JSON.stringify(keep)); } catch { /* 禁用存储时仍可跟踪当前页面 */ }
    }
    function show(record) {
        if(record.key!==activeKey) return;
        active=record;
        const {latest,pending,nonce,status,started,sent,finished}=record;
        const gap=nonce==null || finished?0:Math.max(0,nonce-pending);
        put('nextNonce',latest ?? '—');
        put('walletNonce',record.walletPending ?? '—');
        put('pendingNonce',record.verified?pending:'未核验');
        put('sentNonce',nonce ?? '—');
        put('nonceGap',gap ? '缺少 '+gap+' 个序号' : nonce==null?'—':'无前序缺口');
        put('nonceAdvice',gap?'节点还在等待更小的序号，请核对小狐狸活动，勿重复发送。':
            record.verified && record.walletPending!==pending?
                `小狐狸与节点相差 ${Math.abs(record.walletPending-pending)}。请在签名前核对序号，差值不代表排队笔数。`:
            pending>latest?'pending 高于 latest，请核对交易活动。':'序号由小狐狸分配，页面只读核对。');
        const name=methodNames[record.method] || '';
        put('lifeText',[name,status,record.block!=null?'区块 '+record.block:''].filter(Boolean).join(' · '));
        put('liveHash',record.hash || '');
        put('liveFee',record.gas?record.gas+' Gas · '+record.fee+' ETH':'');
        const durations=[started && sent ? '请求至广播 '+((sent-started)/1000).toFixed(1)+' 秒':'',
            finished && sent ? '广播至观测回执 '+((finished-sent)/1000).toFixed(1)+' 秒':''];
        put('lifeTime',durations.filter(Boolean).join(' · '));
        const bar=id('life');
        if(bar) [...bar.children].forEach((node,i)=>{
            node.className=i<record.stage?'done':i===record.stage?(record.failed?'failed':'now'):'';
        });
        if(record.method) flow.request(record.method,status,record.hash?record:null);
        else put('request','等待操作');
        const list=id('openTransactions');
        if(list) {
            const pendingItems=read(record.key).filter(r=>!r.finished);
            list.replaceChildren(...pendingItems.map(r=>{
                const line=document.createElement('div');
                line.textContent=`${methodNames[r.method]} · Nonce ${r.nonce} · ${r.hash}`;
                return line;
            }));
        }
    }
    async function start(contract,account,method,counts) {
        const network=await contract.provider.getNetwork?.();
        const key=['multisig-v1',network?.chainId,contract.address,account.toLowerCase()].join(':');
        if(method || !activeKey) activeKey=key;
        return {key,method,...counts,stage:0,started:Date.now()};
    }
    function update(r,stage,status,extra={}) {
        Object.assign(r,{stage,status},extra);
        save(r);
        if(r.key===activeKey && (!active || active.started<=r.started)) show(r);
    }
    function finish(r,receipt) {
        const gas=receipt.gasUsed;
        const price=receipt.effectiveGasPrice;
        const failed=receipt.status===0;
        update(r,failed?4:5,failed?'已打包，执行回滚':'执行成功，已收到回执',{
            block:receipt.blockNumber,failed,finished:Date.now(),gas:gas?.toString(),
            fee:gas && price ? ethers.utils.formatEther(gas.mul(price)):'—'
        });
    }
    async function sync(contract,account,block) {
        const ticket=++version;
        try {
            const rpc=contract.provider;
            const ctx=await start(contract,account);
            const [counts,eth]=await Promise.all([
                nonceSnapshot(rpc,account),
                rpc.getBalance(account,block)
            ]);
            if(ticket!==version) return;
            activeKey=ctx.key;
            put('ethBalance',ethers.utils.formatEther(eth));
            const all=read(ctx.key);
            for(const item of all.filter(r=>!r.finished)) {
                const receipt=await rpc.getTransactionReceipt(item.hash);
                if(ticket!==version) return;
                if(receipt) finish(item,receipt);
                else if(Date.now()-item.sent>=30000) {
                    item.status=counts.latest>item.nonce?'序号已使用，请核对替换交易':'等待超过 30 秒，尚无回执';
                    save(item);
                }
            }
            const saved=read(ctx.key).sort((a,b)=>b.started-a.started)[0];
            const local=active?.key===ctx.key && !active.hash ? active:null;
            const record=local && local.started>(saved?.started||0)?local:saved;
            show({...record,key:ctx.key,...counts,started:record?.started||0,status:record?.status||'等待操作',stage:record?.stage??-1});
        } catch(error) { if(ticket===version) put('nonceAdvice','诊断暂不可用：'+error.message); }
    }
    function elapsed(hash) {
        const r=activeKey && read(activeKey).find(t=>t.hash===hash);
        return r?.finished ? (r.finished-r.sent)/1000:null;
    }
    function synced(height) {
        if(active?.stage===5 && active.block<=height && !active.failed) {
            show({...active,stage:6,status:'已同步至区块 '+height});
        }
    }
    function waiting() { return !!activeKey && read(activeKey).some(r=>!r.finished); }
    return {start,show,update,finish,sync,elapsed,synced,waiting};
})();

// MetaMask 对 pending 的回答可能包含其本地记录。只有本机页面且两端最新区块
// 哈希一致时，才可把 8545 视为当前链的对照节点。无法核验时只展示钱包读数。
async function nonceSnapshot(rpc,account) {
    const [latest,pending]=await Promise.all([
        rpc.getTransactionCount(account,'latest'),rpc.getTransactionCount(account,'pending')
    ]);
    const result={latest,pending,walletPending:pending,verified:false};
    if(typeof location==='undefined' || !['127.0.0.1','localhost'].includes(location.hostname)) return result;
    try {
        if((await rpc.getNetwork()).chainId!==31337) return result;
        const head=await rpc.getBlock('latest');
        const response=await fetch('http://127.0.0.1:8545',{
            method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(2000),
            body:JSON.stringify([['eth_chainId',[]],['eth_getBlockByNumber',['latest',false]],
                ['eth_getTransactionCount',[account,'latest']],['eth_getTransactionCount',[account,'pending']]]
                .map(([method,params],id)=>({jsonrpc:'2.0',id,method,params})))
        });
        const values=Object.fromEntries((await response.json()).map(r=>[r.id,r.result]));
        if(Number(values[0])===31337 && head.hash && head.hash===values[1]?.hash &&
            Number(values[2])===latest && Number.isSafeInteger(Number(values[3]))) {
            result.pending=Number(values[3]);
            result.verified=true;
        }
    } catch { /* 跨域限制或其他端口不能阻断签名和只读查询 */ }
    return result;
}
async function diagnoseNonce(rpc,account,log,tx) {
    const counts=await nonceSnapshot(rpc,account);
    const {latest,pending,walletPending,verified}=counts;
    log('诊断', `${account} · 链上下一序号 ${latest}，钱包 pending ${walletPending}，节点 pending ${verified?pending:'未核验'}`);
    if(verified && walletPending!==pending) {
        log('警告',`小狐狸 pending ${walletPending} 与节点 ${pending} 不一致。请在签名前核对序号。`);
    }
    if(tx && tx.nonce>pending) log('警告',`交易序号 ${tx.nonce} 高于预期 ${pending}，可能有序号缺口。`);
    else if(tx && tx.nonce<latest) log('提示','该序号已被使用，请按哈希核对回执或替换交易。');
    else if(pending>latest) log('提示','pending 高于 latest，请核对交易活动，避免重复提交。');
    return counts;
}

async function sendAndWait(contract, method, args, log) {
    const rpc = contract.provider;
    const account = await contract.signer.getAddress();
    const counts = await diagnoseNonce(rpc, account, log);
    if (account.toLowerCase() !== (await contract.signer.getAddress()).toLowerCase()) {
        throw Error('发送账户已切换，请重新核对');
    }
    const record = await monitor.start(contract, account, method, counts);
    monitor.show(record);
    monitor.update(record,1,'等待小狐狸签名');
    let tx;
    try {
        tx = await contract[method](...args);
    } catch (error) {
        monitor.update(record,1,error.code===4001?'签名已取消':'发送失败',{failed:true});
        throw error;
    }
    monitor.update(record,3,'已广播，等待打包',{hash:tx.hash,nonce:tx.nonce,sent:Date.now()});
    log('已发送', `${tx.hash} · Nonce ${tx.nonce}，等待打包`);

    // 发出哈希只表示已广播。30 秒是提醒时间，不是失败判据。
    // 不取消原来的回执监听，不自动重发，避免同一笔提案被提交两次。
    const timer = setTimeout(async () => {
        monitor.update(record,3,'等待超过 30 秒，请检查序号');
        log('等待中', `${tx.hash} 已等待 30 秒，尚未收到回执。请检查 MetaMask 活动或点击“运行诊断”，不要重复发送。`);
        try {
            const counts = await diagnoseNonce(rpc, tx.from, log, tx);
            if (!record.finished) monitor.update(record,3,record.status,counts);
        } catch (error) {
            log('诊断', `暂时无法查询交易序号：${error.message}`);
        }
    }, 30000);
    try {
        const receipt = await tx.wait();
        monitor.finish(record,receipt);
        log('已上链', `${receipt.transactionHash} · 区块 ${receipt.blockNumber}`);
        return receipt;
    } catch (error) {
        // ethers 在链上执行回滚时抛出带回执的异常，网络中断则无法断言交易失败。
        if (error.code === 'TRANSACTION_REPLACED' && !error.cancelled && error.receipt?.status === 1) {
            monitor.update(record,5,'已替换',{finished:Date.now()});
            monitor.finish({...record,hash:error.receipt.transactionHash},error.receipt);
            log('已上链', `加速后的交易已确认：${error.receipt.transactionHash}`);
            return error.receipt;
        }
        if (error.receipt?.status === 0) {
            monitor.finish(record,error.receipt);
            log('执行失败', `交易已上链但执行回滚：${error.receipt.transactionHash}`);
        } else if (error.code === 'TRANSACTION_REPLACED') {
            monitor.update(record,3,'已取消或替换',{failed:true,finished:Date.now()});
            log('已替换', `原交易已取消或替换，请核对 ${error.replacement?.hash || tx.hash}`);
        } else {
            monitor.update(record,3,'回执未知，刷新后继续核对');
            log('状态未知', `无法获取回执，请按哈希核对，勿重复提交：${tx.hash}`);
        }
        return null;
    } finally {
        clearTimeout(timer);
    }
}
