// node verify/frontend/verify_multisig.cjs。只在本脚本新建的临时 Anvil 上交易。
// 通过真实 ethers v5 调用页面函数，用轻量 DOM 替身记录渲染结果，不依赖浏览器私钥。
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
const ethers=require(process.env.ETHERS_PATH || (fs.existsSync('/tmp/ethers-verify/node_modules/ethers')?'/tmp/ethers-verify/node_modules/ethers':'ethers'));
const root=path.resolve(__dirname,'../..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ms-check-'));
const args=['--host','127.0.0.1','--port','0','--chain-id','31337'];
if(fs.existsSync(path.join(root,'.anvil/state.json'))){
    const copy=path.join(temp,'copy.json');
    fs.copyFileSync(path.join(root,'.anvil/state.json'),copy);
    args.push('--load-state',copy);
}
let child=spawn('anvil',args,{stdio:['ignore','pipe','inherit']});
async function start(){
    let output='';
    child.stdout.on('data',chunk=>output+=chunk);
    for(let n=0;n<100;n++){
        const match=output.match(/Listening on 127\.0\.0\.1:(\d+)/);
        if(match) return new ethers.providers.JsonRpcProvider('http://127.0.0.1:'+match[1]);
        if(child.exitCode!=null) break;
        await delay(50);
    }
    throw Error('临时节点未能启动');
}
async function main(){
    const rpc=await start();
    rpc.pollingInterval=100;
    assert.equal((await rpc.getNetwork()).chainId,31337);
    const [alice,bob,carol]=await rpc.listAccounts();
    async function deploy(name,...params){
        const artifact=JSON.parse(read('out/'+name+'.sol/'+name+'.json'));
        const factory=new ethers.ContractFactory(artifact.abi,artifact.bytecode.object,rpc.getSigner(alice));
        return (await factory.deploy(...params)).deployed();
    }
    const wallet=await deploy('MultiSigWallet',[alice,bob,carol],2);
    const token=await deploy('MockERC20');
    const funds=ethers.utils.parseEther('1000.000000000000000001');
    await (await token.mint(wallet.address,funds)).wait();
    const elements={},html=read('docs/MultiSigWallet_Web3.html');
    function element(){
        return {style:{},dataset:{},children:[],classList:{add(){},remove(){}},get value(){return this._v??'';},set value(v){this._v=String(v);},
            append(...nodes){this.children.push(...nodes);},appendChild(n){this.append(n);},
            replaceChildren(...nodes){this.children=nodes;},setAttribute(k,v){this[k]=v;},focus(){},addEventListener(){}};
    }
    for(const [,id] of html.matchAll(/\bid="([^"]+)"/g)) elements[id]=element();
    const get=id=>{assert.ok(elements[id],id);return elements[id];};
    const store=new Map(),alerts=[];
    const env=vm.createContext({ethers,rpc,wallet,token,alice,bob,carol,console:{log(){},warn(){},error:console.error},
        window:{addEventListener(){},confirm:()=>true},document:{getElementById:get,createElement:element,createElementNS:element,addEventListener(){}},
        Option:function(){},setTimeout,clearTimeout,queueMicrotask,alert:m=>alerts.push(m),
        localStorage:{get length(){return store.size;},key:i=>[...store.keys()][i],removeItem:k=>store.delete(k),getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}});
    const run=s=>vm.runInContext(s,env);
    for(const m of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)){
        const file=m[1].match(/src="\.\/([^"]+)"/);
        run(file?read('docs/'+file[1]):m[2]);
    }
    run('provider=rpc; currentAccount=alice; signer=rpc.getSigner(alice); walletContract=wallet; tokenContract=token');
    await run('refreshState()');
    assert.equal(get('phase').textContent,'等待提案');
    assert.equal(run('presetMtk(ethers.utils.parseEther("1000.000000000000000001"),100)'),'1000.000000000000000001');
    assert.equal(run('parseMtk("0.000000000000000001").toString()'),'1');
    for(const v of ['0','1e5','0.0000000000000000001','-1']) assert.throws(()=>run('parseMtk("'+v+'")'));
    get('recipientTypeSelect').value='custom';get('recipientAddress').value=carol;
    get('amountTypeSelect').value='custom';get('transferAmount').value='250.000000000000000001';
    await run('submitTransaction()');
    await run('proceedWithTransaction()');
    assert.deepEqual(alerts,[]);
    assert.equal(get('resultTxId').textContent,0);
    assert.equal(get('phase').textContent,'还需 2 人确认');
    get('actionTxId').value='999';
    await run('loadTransactionDetails()');
    assert.equal(get('confirmBtn').disabled,true);
    get('actionTxId').value='0';
    await run('loadTransactionDetails()');
    assert.equal(get('confirmBtn').disabled,false);
    assert.equal(get('previewTo').textContent,carol);
    console.log('PASS 精确金额、提交回执、预览错误恢复');
    let finishBalance;
    env.delayedToken={balanceOf:()=>new Promise(resolve=>finishBalance=resolve)};
    run('tokenContract=delayedToken');
    get('amountTypeSelect').value='preset';
    const loading=run('updateAmountList()');
    get('amountTypeSelect').value='custom';
    await run('updateAmountList()');
    finishBalance(funds);
    await loading;
    assert.equal(get('transferAmountSelect').children.length,0);
    run('tokenContract=token');
    console.log('PASS 切回自定义金额后忽略晚到的预设余额');
    const initial=await rpc.send('evm_snapshot',[]);
    const bobWallet=wallet.connect(rpc.getSigner(bob));
    await (await bobWallet.submitTransaction(ethers.constants.AddressZero,bob,ethers.utils.parseEther('1.5'),'0x')).wait();
    await run('refreshState(true)');
    assert.equal(get('flowId').value,'1');
    assert.equal(get('actionTxId').value,'0');
    assert.equal(get('amount').textContent,'1.5 ETH');
    assert.match(get('transactionsList').innerHTML,/1.5 ETH/);
    assert.equal(get('previewTo').textContent,carol);
    let prompt;
    env.window.confirm=message=>{prompt=message;return false;};
    await run('confirmTx()');
    for(const part of ['#0','31337',alice,carol,wallet.address,token.address,'250.000000000000000001 MTK'])
        assert.ok(prompt.includes(part),part);
    assert.equal(Number((await wallet.getTransaction(0)).numConfirmations),0);
    env.window.confirm=()=>true;
    console.log('PASS Bob 提交 #1，Alice 保留 #0，取消签名无交易');
    const query=async id=>{get('queryTxId').value=id;await run('queryTransaction()');};
    await query('1');
    assert.equal(get('detailValue').textContent,'1.5 ETH');
    for(const bad of ['999','']){
        await query('0');
        assert.match(get('detailValue').textContent,/MTK/);
        await query(bad);
        assert.equal(get('txDetails').style.display,'none');
        assert.equal(get('detailValue').textContent,'');
        assert.ok(alerts.pop());
    }
    let release;
    env.slowWallet={provider:rpc,getTransactionCount:()=>new Promise(resolve=>release=resolve)};
    run('walletContract=slowWallet');
    const old=query('0');
    for(let i=0;i<200 && !release;i++) await delay(10);
    assert.ok(release);
    run('walletContract=wallet');
    await query('1');
    release(2);
    await old;
    assert.equal(get('detailValue').textContent,'1.5 ETH');
    const report=env.console.error;
    env.console.error=()=>{};
    run('walletContract={provider:rpc,getTransactionCount:async()=>{throw Error("offline")}}');
    await query('1');
    assert.match(alerts.pop(),/offline/);
    assert.equal(get('txDetails').style.display,'none');
    env.console.error=report;
    run('walletContract=wallet');
    console.log('PASS ETH、MTK 单位，空值、越界、断线与过期查询');
    const six=await deploy('SixDecimalToken');
    await (await bobWallet.submitTransaction(six.address,bob,1250000,'0x')).wait();
    get('actionTxId').value='2';
    await run('refreshState()');
    await query('2');
    for(const id of ['amount','detailValue','previewValue']) assert.equal(get(id).textContent,'1.25 SIX');
    assert.match(get('transactionsList').innerHTML,/1.25 SIX/);
    assert.equal(get('assetAddress').textContent,six.address);
    console.log('PASS 6 位代币在列表、图表、预览和查询中一致');
    get('actionTxId').value='0';
    await run('loadTransactionDetails()');
    const ctx=run('captureContext(previewTarget)');
    env.ctx=ctx;
    run('invalidateContext();currentAccount=bob');
    await assert.rejects(run('checkedSend(ctx,"confirmTransaction",[0])'),/重新核对/);
    assert.equal(get('confirmBtn').disabled,true);
    assert.equal(get('txDetails').style.display,'none');
    run('currentAccount=alice');
    await rpc.send('evm_revert',[initial]);
    await run('refreshState()');
    assert.equal(get('flowId').value,'0');
    console.log('PASS 账户切换阻止旧请求，临时链回退后恢复预览');
    for(const [fn,votes] of [['confirmTx',1],['revokeTx',0],['confirmTx',1]]){
        await run(fn+'()');
        assert.deepEqual(alerts,[]);
        assert.equal(get('previewConfirmations').textContent,votes);
        assert.equal(get('confirmBtn').disabled,votes===1);
    }
    run('currentAccount=bob; walletContract=wallet.connect(rpc.getSigner(bob))');
    await run('refreshState()');
    await run('confirmTx()');
    assert.equal(get('phase').textContent,'可执行');
    assert.equal(get('executeBtn').disabled,false);
    await run('executeTx()');
    assert.deepEqual(alerts,[]);
    assert.equal(get('phase').textContent,'已执行');
    assert.equal(get('executeBtn').disabled,true);
    assert.equal(get('doneCount').textContent,1);
    assert.equal(ethers.utils.formatEther(await token.balanceOf(wallet.address)),'750.0');
    assert.equal(ethers.utils.formatEther(await token.balanceOf(carol)),'250.000000000000000001');
    assert.equal(get('steps').children.length,6);
    assert.match(get('feeSummary').textContent,/Gas \d+/);
    assert.match(get('lifeText').textContent,/已同步/);
    console.log('PASS 确认、撤销、切换账户、执行、余额与 Gas');
    for(const metric of ['gas','price','fee','total','nonce','elapsed','walletEth','accountEth','balances']){
        await run('flow.selectMetric("'+metric+'")');
        if(metric!=='balances') assert.doesNotMatch(get('comparison').children.at(-1).textContent,/暂无数据/);
    }
    get('steps').children[2].onclick();
    assert.equal(get('actionPanel').inert,true);
    assert.equal(get('phase').textContent,'还需 2 人确认');
    await run('flow.follow()');
    assert.equal(get('actionPanel').inert,false);
    console.log('PASS 9 种图表指标及历史回看');
    for(let n=0;n<10;n++) await (await wallet.submitTransaction(token.address,carol,1,'0x')).wait();
    await run('refreshState()');
    assert.equal((get('transactionsList').innerHTML.match(/class="transaction-row/g)||[]).length,10);
    await run('changePage(1)');
    assert.match(get('pageInfo').textContent,/2 \/ 2/);
    assert.match(get('transactionsList').innerHTML,/#0/);
    const before=run('eventLog.length');
    await run('refreshState(true)');
    assert.equal(run('eventLog.length'),before);
    console.log('PASS 11 条提案分页、无新区块静默刷新');

    // 同区块的两份提案会共享最后一个交易总数，但各自回执中的编号必须独立。
    await rpc.send('evm_setAutomine',[false]);
    let pair;
    try {
        pair=await Promise.all([alice,bob].map((address,i)=>
            wallet.connect(rpc.getSigner(address)).submitTransaction(token.address,carol,i+5,'0x',{gasLimit:300000})));
        await rpc.send('evm_mine',[]);
    } finally {
        await rpc.send('evm_setAutomine',[true]);
    }
    const receipts=await Promise.all(pair.map(t=>t.wait()));
    assert.equal(receipts[0].blockNumber,receipts[1].blockNumber);
    const ids=receipts.map(receipt=>env.submittedId(wallet,receipt));
    assert.deepEqual([...ids].sort((a,b)=>a-b),[11,12]);
    for(const [i,id] of ids.entries()) assert.equal((await wallet.getTransaction(id)).value.toNumber(),i+5);
    console.log('PASS 同区块并发提交，分别匹配两个提案');
    const original=rpc.send.bind(rpc);
    const requests=[];
    rpc.send=(method,params)=>{requests.push(method);return original(method,params);};
    await run('refreshState()');
    requests.length=0;
    await run('refreshState(true)');
    assert.equal(requests.filter(m=>m==='eth_call'||m==='eth_getLogs').length,0);
    assert.equal(requests.filter(m=>m==='eth_getTransactionCount').length,0);
    run('const realNow=Date.now; Date.now=()=>realNow()+31000');
    await run('refreshState(true)');
    assert.equal(requests.filter(m=>m==='eth_getTransactionCount').length,2);
    assert.equal(requests.filter(m=>m==='eth_call'||m==='eth_getLogs').length,0);
    assert.match(get('nonceChecked').textContent,/上次核对/);
    console.log('PASS 同一区块自动刷新没有重复合约调用或日志扫描');
    async function boundedRefresh(){
        const deadline=delay(5000,null,{ref:false}).then(()=>{throw Error('刷新超时');});
        await Promise.race([run('refreshState()'),deadline]);
    }
    // 在发送边界暂停 Bob，允许 Alice 独立核对，并验证切回 Bob 后不会重复发送。
    const originalSend=env.sendAndWait;
    const senders=[];
    let releaseBob;
    env.sendAndWait=async contract=>{
        const account=await contract.signer.getAddress();
        senders.push(account);
        if(account===bob) await new Promise(resolve=>releaseBob=resolve);
        return null;
    };
    const attempt=()=>run('checkedSend(captureContext(),"submitTransaction",[])');
    const held=attempt();
    await delay(0);
    assert.ok(releaseBob);
    run('invalidateContext();currentAccount=alice;walletContract=wallet');
    await run('refreshState()');
    await attempt();
    run('invalidateContext();currentAccount=bob;walletContract=wallet.connect(rpc.getSigner(bob))');
    await run('refreshState()');
    await attempt();
    assert.deepEqual(senders,[bob,alice]);
    releaseBob();
    await held;
    assert.equal(run('signing.size'),0);
    env.sendAndWait=originalSend;
    console.log('PASS Bob 等待回执时 Alice 可操作，切回 Bob 仍拦截重复请求');
    const checkpoint=await rpc.send('evm_snapshot',[]);
    get('actionTxId').value='1';
    await run('loadTransactionDetails()');
    await run('confirmTx()');
    assert.match(get('lifeText').textContent,/已同步/);
    const orphan=get('liveHash').textContent;
    await rpc.send('evm_revert',[checkpoint]);
    assert.equal(await rpc.send('eth_getTransactionReceipt',[orphan]),null);
    await boundedRefresh();
    assert.equal(get('previewConfirmations').textContent,0);
    assert.doesNotMatch(get('lifeText').textContent,/成功|已同步/);
    assert.equal(run('monitor.waiting()'),true);
    console.log('PASS 已确认交易被回退后撤销成功状态');
    // 真实进程重启，恢复到广播前状态；绝不接触用户的 8545 节点。
    const state=await rpc.send('anvil_dumpState',[]);
    const port=new URL(rpc.connection.url).port;
    await rpc.send('evm_setAutomine',[false]);
    const pending=await bobWallet.confirmTransaction(1,{gasLimit:200000});
    env.pending=pending;
    await run(`(async()=>{
        const record=await monitor.start(walletContract,bob,'confirmTransaction',{});
        monitor.update(record,3,'已广播',{hash:pending.hash,nonce:pending.nonce,sent:Date.now()});
    })()`);
    assert.equal(Number((await rpc.send('txpool_status',[])).pending),1);
    child.kill('SIGINT');
    await once(child,'exit');
    child=spawn('anvil',['--host','127.0.0.1','--port',port,'--chain-id','31337'],{stdio:['ignore','pipe','inherit']});
    const restarted=await start();
    await restarted.send('anvil_loadState',[state]);
    assert.equal(Number((await restarted.send('txpool_status',[])).pending),0);
    // ethers 对曾经见过的哈希可能一直轮询，刷新必须能在没有回执时返回。
    requests.length=0;
    await boundedRefresh();
    assert.equal(run('monitor.waiting()'),true);
    assert.equal(get('liveHash').textContent,pending.hash);
    assert.doesNotMatch(get('lifeText').textContent,/成功|已同步/);
    assert.equal(requests.filter(m=>m==='eth_sendTransaction').length,0);
    assert.equal(Number((await wallet.getTransaction(1)).numConfirmations),0);
    console.log('PASS 等待打包时重启独立 Anvil，交易池清空，页面未误报成功或重发');

    // 可选长测。只向刚启动的临时节点批量写入真实提案，不使用页面配置的 RPC。
    if(process.argv.includes('--load')){
        // 清空模拟 DOM 的 Map，避免上一个场景的待核对哈希污染空闲轮询统计。
        store.clear();
        const data=wallet.interface.encodeFunctionData('submitTransaction',[token.address,carol,1,'0x']);
        let count=Number(await wallet.getTransactionCount());
        let nonce=await restarted.getTransactionCount(alice);
        for(const target of [100,1000]){
            while(count<target){
                const n=Math.min(50,target-count);
                await restarted.send('evm_setAutomine',[false]);
                const batch=Array.from({length:n},(_,id)=>({id,jsonrpc:'2.0',method:'eth_sendTransaction',
                    params:[{from:alice,to:wallet.address,data,nonce:ethers.utils.hexValue(nonce++),gas:'0x493e0'}]}));
                const response=await fetch(restarted.connection.url,{method:'POST',
                    headers:{'Content-Type':'application/json'},body:JSON.stringify(batch)});
                const results=await response.json();
                assert.equal(results.length,n);
                for(const result of results) assert.ok(result.result,JSON.stringify(result.error));
                await restarted.send('evm_mine',[]);
                await restarted.send('evm_setAutomine',[true]);
                count+=n;
                assert.equal(Number(await wallet.getTransactionCount()),count);
            }
            run('invalidateContext()');
            requests.length=0;
            const before=process.memoryUsage().heapUsed,start=performance.now();
            await run('flow.follow()');
            const ms=performance.now()-start, heap=process.memoryUsage().heapUsed-before;
            assert.equal(get('flowId').children.length,target);
            assert.equal(Number(get('flowId').value),target-1);
            assert.match(get('transactionsList').innerHTML,new RegExp('#'+(target-1)));
            const logs=requests.filter(m=>m==='eth_getLogs').length;
            assert.ok(logs>0);
            requests.length=0;
            await run('changePage(1)');
            assert.match(get('transactionsList').innerHTML,new RegExp('#'+(target-11)));
            const calls=requests.filter(m=>m==='eth_call').length;
            assert.equal(calls,10);
            requests.length=0;
            for(let i=0;i<3;i++) await run('refreshState(true)');
            assert.equal(requests.filter(m=>['eth_call','eth_getLogs','eth_getTransactionReceipt','eth_getTransactionCount'].includes(m)).length,0);
            console.log('PASS',target,'条链上提案，模拟 DOM 首屏',ms.toFixed(1),'ms，堆变化',heap,
                'B，日志扫描',logs,'次，翻页 eth_call',calls,'次，3 轮空闲 RPC',requests.length,'次');
        }
    }

}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
    if(child.exitCode===null){child.kill('SIGINT');await once(child,'exit');}
    fs.rmSync(temp,{recursive:true,force:true});
});
