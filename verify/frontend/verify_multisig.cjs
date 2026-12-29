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
const child=spawn('anvil',args,{stdio:['ignore','pipe','inherit']});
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
        window:{addEventListener(){}},document:{getElementById:get,createElement:element,createElementNS:element,addEventListener(){}},
        Option:function(){},setTimeout,clearTimeout,queueMicrotask,alert:m=>alerts.push(m),
        localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}});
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
    console.log('PASS 同一区块自动刷新没有重复合约调用或日志扫描');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
    if(child.exitCode===null){child.kill('SIGINT');await once(child,'exit');}
    fs.rmSync(temp,{recursive:true,force:true});
});
