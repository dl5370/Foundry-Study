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
    vm.runInContext(source('multisig-flow')+';globalThis.ui=flow;',env);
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
        const env=vm.createContext({localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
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
