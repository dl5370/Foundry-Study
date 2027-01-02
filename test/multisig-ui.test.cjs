const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = name => fs.readFileSync(__dirname+'/../docs/'+name+'.js','utf8');

test('等待 30 秒后报告 nonce 缺口，原交易仍可确认，且没有重发', async () => {
    let timer, resolveReceipt, sends=0;
    const logs=[];
    const env=vm.createContext({
        flow:{request(){}},
        setTimeout(fn,ms){ assert.equal(ms,30000); timer=fn; return 1; },
        clearTimeout(){timer=null;}
    });
    vm.runInContext(source('multisig-transactions'),env);
    const wait=new Promise(resolve=>resolveReceipt=resolve);
    const contract={
        provider:{getTransactionCount:async()=>21},
        signer:{getAddress:async()=>'Alice'},
        async confirmTransaction(...args){
            sends++;
            assert.deepEqual(args,[0]);
            return {hash:'0xabc',nonce:52,from:'Alice',wait:()=>wait};
        }
    };
    const result=env.sendAndWait(contract,'confirmTransaction',[0],(...args)=>logs.push(args));
    await new Promise(resolve=>setImmediate(resolve));
    await timer();
    assert.ok(logs.some(([type,msg])=>type==='警告' && /52.*21/.test(msg)));
    resolveReceipt({status:1,blockNumber:24,transactionHash:'0xabc'});
    assert.equal((await result).blockNumber,24);
    assert.equal(timer,null);
    assert.equal(sends,1);
});

test('回看撤销、达到门槛、执行，再切回实时图', async () => {
    const nodes={};
    function element(){
        return {style:{},dataset:{},children:[],append(...items){this.children.push(...items);},
            replaceChildren(...items){this.children=items;},setAttribute(k,v){this[k]=v;},focus(){}};
    }
    const env=vm.createContext({
        document:{createElement:element,createElementNS:element,getElementById:id=>nodes[id]??=element()},
        Option:function(){},ethers:{constants:{AddressZero:'zero'},utils:{getAddress:String,formatEther:String}}
    });
    vm.runInContext(source('multisig-transactions')+source('multisig-flow')+';globalThis.ui=flow;',env);
    const events=['SubmitTransaction','ConfirmTransaction','RevokeConfirmation','ConfirmTransaction',
        'ConfirmTransaction','ExecuteTransaction'].map((event,i)=>({
        event,args:{txId:{eq:id=>id===0},owner:i===4?'Bob':'Alice'},blockNumber:19+i,transactionHash:'hash'+i,logIndex:1
    }));
    const wallet={address:'wallet',provider:{getBlockNumber:async()=>24,getNetwork:async()=>({chainId:31337})},
        getTransaction:async()=>({value:250,token:'token',to:'Carol',executed:true}),
        getConfirmations:async()=>['Alice','Bob'],queryFilter:async()=>events};
    const token={address:'token',balanceOf:async a=>a==='wallet'?750:250,filters:{Transfer(){}},queryFilter:async()=>[
        {args:{from:'zero',to:'wallet',value:1000},blockNumber:18,logIndex:0,transactionHash:'mint'},
        {args:{from:'wallet',to:'Carol',value:250},blockNumber:24,logIndex:0,transactionHash:'hash5'}
    ]};
    env.refreshState=()=>env.ui.refresh(wallet,token,'Alice',1,['Alice','Bob','Carol'],2);
    await env.refreshState();
    assert.equal(nodes.phase.textContent,'已执行');
    assert.equal(nodes.trend.children[0].children.filter(n=>n.points).length,3);
    nodes.steps.children[2].onclick();
    assert.equal(nodes.phase.textContent,'还需 2 人确认');
    assert.equal(nodes.funds.textContent,'1000 MTK');
    nodes.steps.children[4].onclick();
    assert.equal(nodes.phase.textContent,'可执行');
    assert.equal(nodes.received.textContent,'0 MTK');
    await env.ui.follow();
    assert.equal(nodes.phase.textContent,'已执行');
    assert.equal(nodes.sent.textContent,'已执行');
    assert.equal(nodes.funds.textContent,'750 MTK');
    assert.equal(nodes.received.textContent,'250 MTK');
    assert.match(nodes.comparison.children[0].textContent,/1000 → 750/);
});

test('编号来自本钱包回执，缺失时不猜测，严格拒绝小数 ID',()=>{
    const env=vm.createContext({});
    vm.runInContext(source('multisig-transactions'),env);
    const wallet={address:'0xabc',interface:{parseLog:log=>({name:'SubmitTransaction',args:{txId:{toNumber:()=>log.id}}})}};
    const other={address:'0xdef',id:9};
    assert.equal(env.submittedId(wallet,{logs:[other,{address:'0xABC',id:0}]}),0);
    assert.equal(env.submittedId(wallet,{logs:[other]}),null);
    for(const value of ['1.9','-1','1e2','','9007199254740992']) assert.ok(Number.isNaN(env.proposalId(value)));
});

test('列表按 10 条分页，终态缓存与钱包隔离，未执行提案重新查询',async()=>{
    const env=vm.createContext({});
    vm.runInContext(source('multisig-transactions'),env);
    assert.deepEqual([...env.proposalPage(21,1).ids],[10,9,8,7,6,5,4,3,2,1]);
    assert.deepEqual([...env.proposalPage(21,10).ids],[0]);
    assert.equal(env.proposalPage(0,0).ids.length,0);
    const read=env.proposalReader();
    let calls=0;
    const wallet={async getTransaction(id){calls++;return {executed:id===0};}};
    for(const i of [0,0,1,1]) await read(wallet,i,2);
    assert.equal(calls,3);
    await read({...wallet},0,2);
    assert.equal(calls,4);
});

test('增量查询仅拉取新区块，原链回退后从头重建',async()=>{
    const env=vm.createContext({});
    vm.runInContext(source('multisig-flow'),env);
    const ranges=[];
    const wallet={queryFilter:async(_,a,b)=>{ranges.push([a,b]);return [{}];}};
    const token={filters:{Transfer(){}},queryFilter:async()=>[]};
    const read=env.historyIndex();
    await read(wallet,token,{number:12,hash:'a'});
    await read(wallet,token,{number:12,hash:'a'});
    const next=await read(wallet,token,{number:13,hash:'b',parentHash:'a'});
    assert.equal(next.events.length,2);
    const reset=await read(wallet,token,{number:1,hash:'c'});
    assert.equal(reset.events.length,1);
    assert.deepEqual(ranges,[[0,12],[13,13],[0,1]]);
});

test('重新加载后按发送账户恢复等待交易，只读回执，不重复发送',async()=>{
    const store=new Map(),states=[];
    const load=()=>{
        const env=vm.createContext({localStorage:{get length(){return store.size;},key:i=>[...store.keys()][i],removeItem:k=>store.delete(k),getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
            flow:{request:(m,s)=>states.push(s)},ethers:{utils:{formatEther:String}}});
        return vm.runInContext(source('multisig-transactions')+';monitor',env);
    };
    const seen=[];
    const contract={address:'wallet',provider:{
        getNetwork:async()=>({chainId:31337}),getBalance:async()=>0,getTransactionCount:async()=>4,
        getTransactionReceipt:async hash=>{seen.push(hash);return {status:1,blockNumber:16};}
    }};
    const first=load();
    const r=await first.start(contract,'Alice','executeTransaction',{latest:3,pending:3});
    first.update(r,3,'等待打包',{hash:'hash',nonce:3,sent:Date.now()});
    const next=load();
    await next.sync(contract,'Bob',16);
    assert.equal(seen.length,0);
    await next.sync(contract,'Alice',16);
    assert.deepEqual(seen,['hash']);
    assert.match(states.at(-1),/已收到回执/);
    await next.sync(contract,'Alice',17);
    assert.equal(seen.length,1);
});

test('小狐狸 pending 与 Anvil 分开显示，区块不一致时拒绝合并读数',async()=>{
    let hash='block24';
    const env=vm.createContext({location:{hostname:'127.0.0.1'},AbortSignal,
        fetch:async()=>({json:async()=>['0x7a69',{hash},'0x1a','0x1a'].map((result,id)=>({result,id})).reverse()})});
    vm.runInContext(source('multisig-transactions'),env);
    const rpc={getNetwork:async()=>({chainId:31337}),getBlock:async()=>({hash:'block24'}),
        getTransactionCount:async(_,tag)=>tag==='pending'?52:26};
    const result=await env.nonceSnapshot(rpc,'Alice');
    assert.equal(result.walletPending,52);
    assert.equal(result.pending,26);
    assert.equal(result.verified,true);
    hash='different';
    assert.equal((await env.nonceSnapshot(rpc,'Alice')).verified,false);
});

test('两个标签页分别写入，回放跨账户但不跨链，断线和回退后重新核验',async()=>{
    const store=new Map();
    const load=()=>vm.runInNewContext(source('multisig-transactions')+';monitor',{
        ethers:{utils:{formatEther:String}},flow:{request(){}},
        localStorage:{get length(){return store.size;},key:i=>[...store.keys()][i],
            getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}
    });
    let offline=false, mined=true;
    const contract={address:'wallet',provider:{getNetwork:async()=>({chainId:1}),getBalance:async()=>0,
        getTransactionCount:async()=>2,getTransactionReceipt:async()=>{
            if(offline) throw Error('offline');
            return mined?{status:1,blockNumber:5,blockHash:'h5'}:null;
        }}};
    const first=load(),second=load();
    await Promise.all([first,second].map(async(tab,i)=>{
        const r=await tab.start(contract,'Alice','confirmTransaction',{});
        tab.update(r,3,'等待',{hash:'tx'+i,sent:Date.now()-1000});
    }));
    assert.equal(store.size,2);
    await first.sync(contract,'Alice',5);
    await second.sync(contract,'Bob',5);
    assert.equal(second.waiting(),false);
    for(const hash of ['tx0','tx1']) assert.ok(second.elapsed(hash,1,'wallet')>=1);
    assert.equal(second.elapsed('tx0',2,'wallet'),null);
    assert.equal(second.elapsed('tx0',1,'other'),null);
    offline=true;
    assert.equal(await first.sync(contract,'Alice',4,true),undefined);
    assert.ok(first.due());
    offline=mined=false;
    await first.sync(contract,'Alice',4);
    assert.equal(first.elapsed('tx0',1,'wallet'),null);
    assert.equal(first.waiting(),true);
    mined=true;
    await first.sync(contract,'Alice',5);
    assert.equal(first.waiting(),false);
    assert.equal(first.due(),false);
});

test('加速、取消、回执未知均不重复发送，只有加速成功返回新回执',async()=>{
    for(const mode of ['accelerate','cancel','offline']){
        let sends=0;
        const env=vm.createContext({flow:{request(){}},setTimeout,clearTimeout});
        vm.runInContext(source('multisig-transactions'),env);
        const contract={address:'wallet',signer:{getAddress:async()=>'Alice'},
            provider:{getNetwork:async()=>({chainId:1}),getTransactionCount:async()=>0},
            async confirmTransaction(){
                ++sends;
                return {hash:'old',nonce:0,wait:async()=>{
                    if(mode==='offline') throw Error('offline');
                    throw {code:'TRANSACTION_REPLACED',cancelled:mode==='cancel',
                        receipt:{status:1,transactionHash:'new',blockNumber:1}};
                }};
            }};
        const receipt=await env.sendAndWait(contract,'confirmTransaction',[0],()=>{});
        assert.equal(sends,1);
        assert.equal(receipt?.transactionHash,mode==='accelerate'?'new':undefined);
        assert.equal(vm.runInContext('monitor.waiting()',env),mode==='offline');
    }
});

test('资产单位按链隔离，6 位小数、未知元数据与不安全符号均不误标 MTK',async()=>{
    let chainId=1;
    const env=vm.createContext({ethers:{constants:{AddressZero:'zero'},utils:{
        formatEther:v=>String(v/1e18),formatUnits:(v,d)=>String(v/10**d)},
        Contract:class {
            constructor(address){this.address=address;}
            decimals(){if(this.address==='unknown') throw Error('no metadata');return chainId===1?6:3;}
            symbol(){return this.address==='bad'?'<b>':'USD';}
        }}});
    vm.runInContext(source('multisig-transactions'),env);
    const amount=(token,value=1250000)=>env.assetAmount({token,value},{address:'mtk'},{getNetwork:async()=>({chainId})});
    assert.equal(await amount('mtk',1e18),'1 MTK');
    assert.equal(await amount('zero',1e18),'1 ETH');
    assert.equal(await amount('usd'),'1.25 USD');
    chainId=2;
    assert.equal(await amount('usd'),'1250 USD');
    for(const token of ['bad','unknown']) assert.equal(await amount(token),'1250000 最小单位');
});

test('模拟 100 和 1000 条提案，每页只读取十条',async t=>{
    for(const count of [100,1000]){
        const {proposalPage,proposalReader}=vm.runInNewContext(source('multisig-transactions')+';({proposalPage,proposalReader})');
        const read=proposalReader();
        let calls=0;
        const wallet={async getTransaction(id){calls++;return {id,executed:false};}};
        const before=process.memoryUsage().heapUsed, start=performance.now();
        const page=n=>Promise.all(proposalPage(count,n).ids.map(id=>read(wallet,id,1)));
        const rows=await page(0);
        const ms=performance.now()-start, bytes=process.memoryUsage().heapUsed-before;
        assert.equal(rows[0].id,count-1);
        assert.equal(calls,10);
        await page(1);
        assert.equal(calls,20);
        t.diagnostic(count+' 条，模拟首屏读取 '+ms.toFixed(3)+' ms，堆变化 '+bytes+' B，翻页新增 10 次读取');
    }
});

test('小狐狸请求中和广播后切换账户，哈希只归属原发送者，旧回执不覆盖新界面',async()=>{
    for(const phase of ['sign','broadcast']){
        const shown=[];
        const env=vm.createContext({flow:{request:(_,state)=>shown.push(state)},setTimeout,clearTimeout,
            ethers:{utils:{formatEther:String}}});
        const monitor=vm.runInContext(source('multisig-transactions')+';monitor',env);
        let release, sent=0;
        const pause=()=>new Promise(resolve=>{release=resolve;});
        const contract={address:'wallet',signer:{getAddress:async()=>'Alice'},
            provider:{getNetwork:async()=>({chainId:1}),getTransactionCount:async()=>0,
                getTransactionReceipt:async()=>null,getBalance:async()=>0},
            async confirmTransaction(){
                sent++;
                if(phase==='sign') await pause();
                return {hash:'hash',from:'Alice',nonce:0,wait:async()=>{
                    if(phase==='broadcast') await pause();
                    return {transactionHash:'hash',blockNumber:1,status:1};
                }};
            }};
        const task=env.sendAndWait(contract,'confirmTransaction',[0],()=>{});
        await new Promise(resolve=>setImmediate(resolve));
        monitor.invalidate();
        await monitor.sync(contract,'Bob',0);
        const count=shown.length;
        release();
        await task;
        assert.equal(shown.length,count);
        assert.equal(monitor.waiting(),false);
        await monitor.sync(contract,'Alice',1);
        assert.match(shown.at(-1),/已收到回执/);
        assert.equal(sent,1);
    }
});
