// 事件缓存只属于当前钱包和代币。重置或重组后必须重新索引，不能把两条链的余额拼接。
function historyIndex() {
    let cache;
    return async function read(wallet,token,head,reset=false) {
        let prev=cache;
        if(reset || prev?.wallet!==wallet || prev.token!==token || head.number<prev.head.number ||
            (head.number===prev.head.number && head.hash!==prev.head.hash)) prev=null;
        if(prev && head.number===prev.head.number) return prev;
        if(prev && prev.head.hash) {
            const anchor=head.number===prev.head.number+1 ? head.parentHash :
                (await wallet.provider.getBlock(prev.head.number))?.hash;
            if(anchor!==prev.head.hash) prev=null;
        }
        const events=[], transfers=[];
        for(let from=prev?prev.head.number+1:0;from<=head.number;from+=2000) {
            const to=Math.min(head.number,from+1999);
            const [e,t]=await Promise.all([wallet.queryFilter({topics:[]},from,to),
                token.queryFilter(token.filters.Transfer(),from,to)]);
            events.push(...e);
            transfers.push(...t);
        }
        const result={wallet,token,head,events:[...(prev?.events||[]),...events],
            transfers:[...(prev?.transfers||[]),...transfers],meta:prev?.meta||new Map()};
        cache=result;
        return result;
    };
}

async function eventDetails(event,rpc,cache) {
    const hash=event.transactionHash;
    if(cache.has(hash)) return cache.get(hash);
    const [tx,receipt]=await Promise.all([
        event.getTransaction?.().catch(()=>null),
        rpc.getTransactionReceipt?.(hash).catch(()=>null)
    ]);
    const price=receipt?.effectiveGasPrice ?? tx?.gasPrice;
    const gas=receipt?.gasUsed;
    const meta={sender:tx?.from, nonce:tx?.nonce, gas:gas?.toString(),
        price:price && ethers.utils.formatUnits(price,9),
        fee:price && gas ? BigInt(gas.toString())*BigInt(price.toString()):null};
    if(tx && receipt) cache.set(hash,meta);
    return meta;
}
// 图只读取合约和日志。回看时绝不改写操作表单的交易 ID，也不调用 signer。
const flow = (() => {
    const readHistory=historyIndex();
    const metrics={gas:'Gas 用量',price:'实际单价 · Gwei',fee:'单笔费用 · ETH',
        total:'累计费用 · ETH',nonce:'发送者 Nonce',elapsed:'观测耗时 · 秒',
        walletEth:'钱包 ETH',accountEth:'当前账户 ETH'};
    let metric='balances';
    async function selectMetric(value) {
        metric=value;
        if(current && ['walletEth','accountEth'].includes(value)) {
            // 历史 ETH 是区块结束时余额。缺少历史状态的节点留空，不能拿最新值填补。
            const snapshot=current;
            const address=value==='accountEth'?snapshot.account:snapshot.wallet;
            for (const row of history) {
                if(snapshot!==current || metric!==value) return;
                if(row[value]!==undefined) continue;
                try { row[value]=fmt(await snapshot.rpc.getBalance(address,row.blockNumber)); }
                catch { row[value]=null; }
            }
        }
        if(current && metric===value) draw();
    }

    function drawReceipt(row) {
        const fields=el('receiptFields');
        fields.replaceChildren();
        if(!row) { fields.textContent='选择有事件记录的提案即可查看回执。'; return; }
        const values=[
            ['发送账户',row.sender || row.actor],['打包区块',row.blockNumber],
            ['发送者 Nonce',row.nonce==null?null:`${row.nonce} → ${row.nonce+1}`],
            ['Gas 用量',row.gas],['实际单价 · Gwei',row.price],
            ['单笔费用 · ETH',row.fee==null?null:fmt(row.fee)],
            ['本提案累计费用 · ETH',row.total==null?null:fmt(row.total)],
            ['广播至观测回执 · 秒',row.elapsed],['交易哈希',row.transactionHash]
        ];
        for(const [name,value] of values) {
            const dt=document.createElement('dt'),dd=document.createElement('dd');
            dt.textContent=name; dd.textContent=value??'暂无数据';
            fields.append(dt,dd);
        }
        el('feeSummary').textContent=row.gas?`Gas ${row.gas} · ${row.fee==null?'费用未知':fmt(row.fee)+' ETH'} · Nonce ${row.nonce??'—'}`:'回执详情不可用';
    }

    const el = id => document.getElementById(id);
    const short = a => a.slice(0, 6) + '…' + a.slice(-4);
    const fmt = n => ethers.utils.formatEther(n).replace(/\.0$/, '');
    let current, history = [], selected = null, step = null, generation = 0, lastKey;
    const labels = { SubmitTransaction: '提交', ConfirmTransaction: '确认',
        RevokeConfirmation: '撤销', ExecuteTransaction: '执行' };

    function request(method, status, tx) {
        const action = {submitTransaction:'提交',confirmTransaction:'确认',revokeConfirmation:'撤销',executeTransaction:'执行'};
        el('request').textContent = [action[method], status, tx && short(tx.hash)].filter(Boolean).join(' · ');
    }

    // 用链上事件按交易顺序复原确认集合，不能用当前签名数倒推，因为中途允许撤销。
    // MockERC20 的铸币和转账都发 Transfer，按 logIndex 截止，避免把同一区块后续转账算进来。
    function buildSteps(events, transfers, wallet, recipient) {
        const signed = new Set();
        const balances = new Map([[wallet,0n],[recipient,0n]]);
        let cursor = 0;
        return events.map(event => {
            const before = signed.size;
            if (event.name === 'ConfirmTransaction') signed.add(event.actor);
            if (event.name === 'RevokeConfirmation') signed.delete(event.actor);
            let debit=0n,credit=0n;
            while (cursor < transfers.length) {
                const t = transfers[cursor];
                if (t.blockNumber > event.blockNumber ||
                    (t.blockNumber === event.blockNumber && t.logIndex > event.logIndex)) break;
                const {from,to,value} = t.args;
                // 仅统计该笔交易实际发出的 Transfer。其他提案、额外铸币也会改变
                // 两个节点间的余额，不能把它们算成当前操作产生的转账。
                if(t.transactionHash===event.transactionHash) {
                    const amount=BigInt(value.toString());
                    debit+=(from===wallet?amount:0n)-(to===wallet?amount:0n);
                    credit+=(to===recipient?amount:0n)-(from===recipient?amount:0n);
                }
                if (balances.has(from)) balances.set(from,balances.get(from)-BigInt(value.toString()));
                if (balances.has(to)) balances.set(to,balances.get(to)+BigInt(value.toString()));
                cursor++;
            }
            return {...event, before, debit, credit, signed:[...signed], executed:event.name === 'ExecuteTransaction',
                funds:balances.get(wallet), received:balances.get(recipient)};
        });
    }

    // 左轴表示代币，右轴表示确认人数。数量级差异很大，混用一条轴会看不见撤销。
    // 坐标允许浮点近似，所有余额和前后差额仍以链上最小单位做整数运算。
    function drawTrend(rows, index, required) {
        const basic=metric==='balances';
        el('trendLegend').hidden=!basic;
        el('feeSummary').textContent='';
        drawReceipt(rows[index]);
        const chart=el('trend'), details=el('comparison');
        chart.replaceChildren();
        details.replaceChildren();
        if(!rows.length) {
            chart.style.minWidth='';
            chart.textContent=current.note || '提交提案后，这里会显示操作时间线。';
            return;
        }
        const width=Math.max(740, (rows.length+1)*108+100);
        chart.style.minWidth=width+'px';
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
        svg.setAttribute('viewBox',`0 0 ${width} 230`);
        svg.setAttribute('aria-label','提案操作前后余额与确认数，点击节点回看');
        chart.append(svg);
        const add=(tag,attrs,text)=>{
            const node=document.createElementNS(svg.namespaceURI,tag);
            for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
            if(text!==undefined) node.textContent=text;
            svg.append(node);
            return node;
        };
        const first=rows[0];
        const hasFunds=first.funds!=null;
        const data=[{funds:hasFunds?first.funds+first.debit:null,received:hasFunds?first.received-first.credit:null,
            signed:[]},...rows];
        const dx=(width-144)/rows.length;
        const x=i=>72+i*dx;
        const maxVotes=Math.max(required,...rows.map(r=>r.signed.length));
        const values=rows.map(r=>r[metric]==null?null:Number(['fee','total'].includes(metric)?fmt(r[metric]):r[metric]));
        const top=basic?Math.max(1,...data.flatMap(r=>hasFunds?[Number(fmt(r.funds)),Number(fmt(r.received))]:[])):
            Math.max(...values.filter(v=>v!=null)) || 1;
        const scale=top>0?top:1;
        const y=(v,max)=>178-146*v/max;
        const label=(a,b,text,fill='#b1bfd9',anchor='middle')=>add('text',{x:a,y:b,fill,'text-anchor':anchor},text);
        const axis=new Intl.NumberFormat('en',{notation:'compact',maximumSignificantDigits:4});
        for(let i=0;i<=4;i++){
            const h=y(i,4);
            add('line',{x1:62,x2:width-62,y1:h,y2:h,stroke:'#334563','stroke-dasharray':'4 5'});
            if(!basic || hasFunds) label(54,h+4,axis.format(scale*i/4),'#b1bfd9','end');
        }
        if(basic) for(let i=0;i<=maxVotes;i++) label(width-47,y(i,maxVotes)+4,i,'#ffbe68');
        add('rect',{x:x(index+1)-35,y:13,width:70,height:208,rx:9,fill:'#ffffff0e'});
        add('line',{x1:x(index+1),x2:x(index+1),y1:22,y2:185,stroke:'#8092b0','stroke-dasharray':'3 4'});
        const series=(key,color,max,radius)=>{
            const votes=key==='signed';
            const coords=data.map((r,i)=>[x(i),y(votes?r.signed.length:Number(fmt(r[key])),max)]);
            add('polyline',{points:coords.map(p=>p.join(',')).join(' '),fill:'none',stroke:color,
                'stroke-width':2.7,'stroke-dasharray':votes?'7 5':'none','stroke-linejoin':'round'});
            for(const [i,[cx,cy]] of coords.entries()){
                add('circle',{cx,cy,r:radius+(i===index+1?2:0),stroke:color,'stroke-width':2.5,fill:'#111b35'});
            }
        };
        if(basic && hasFunds){
            series('funds','#5ce2ba',top,6);
            series('received','#70baff',top,5);
        }
        if(basic) {
            series('signed','#ffbe68',maxVotes,2.6);
            label(x(0),205,'提交前');
        } else {
            // 数据缺失处不连线，避免把未知耗时或余额画成零。
            values.forEach((v,i)=>{
                if(v==null) { label(x(i+1),105,'—'); return; }
                if(i && values[i-1]!=null) add('line',{x1:x(i),y1:y(values[i-1],scale),x2:x(i+1),y2:y(v,scale),stroke:'#70baff','stroke-width':3});
                add('circle',{cx:x(i+1),cy:y(v,scale),r:i===index?7:4,fill:'#5ce2ba'});
            });
        }
        rows.forEach((r,i)=>{
            const name=labels[r.name];
            label(x(i+1),203,name,i===index?'#fff':'#b1bfd9');
            label(x(i+1),220,'#'+r.blockNumber);
            const hit=add('rect',{x:x(i+1)-dx/2,y:10,width:dx,height:215,rx:6,
                class:'point',role:'button',tabindex:0,'aria-label':name+'，区块 '+r.blockNumber+'，确认数 '+r.signed.length});
            hit.onclick=()=>{step=i;draw();el('trend').querySelectorAll('.point')[i].focus({preventScroll:true});};
            hit.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();hit.onclick();}};
        });
        const row=rows[index];
        const item=(cls,text)=>{
            const span=document.createElement('span');
            span.className=cls;
            span.textContent=text;
            details.append(span);
        };
        if(hasFunds){
            item('fundLine',`钱包 ${fmt(row.funds+row.debit)} → ${fmt(row.funds)} MTK`);
            item('recvLine',`收款方 ${fmt(row.received-row.credit)} → ${fmt(row.received)} MTK`);
        }
        item('voteLine',`确认 ${row.before} → ${row.signed.length} 人`);
        if(!basic) {
            const v=row[metric];
            item('recvLine',metrics[metric]+' · '+(v==null?'暂无数据':['fee','total'].includes(metric)?fmt(v):v));
        }
        const scroll=el('trendScroll');
        scroll.scrollLeft=x(index+1)-scroll.clientWidth/2;
    }

    function draw() {
        if (!current) return;
        const {owners,required,tx,wallet,block,account,mtk,id} = current;
        const past = step !== null;
        const view = past ? history[step] : current;
        const last = past ? view : history.at(-1);
        const ready = view.signed.length >= required;
        const ownerName = a => {
            const i=owners.indexOf(a);
            const aliases=['Alice','Bob','Carol'];
            const defaults=['0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266','0x70997970c51812dc3a010c7d01b50e0d17dc79c8','0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc'];
            return i<0 ? (a?short(a):'未知账户') : (defaults[i]===a.toLowerCase()?aliases[i]:'所有者 '+(i+1));
        };
        el('flow').dataset.history = past;
        el('historyNotice').hidden=!past;
        el('actionPanel').inert=past;
        el('flowNetwork').textContent = 'Chain ID '+current.chain+' · 最新区块 '+block;
        el('activeAddress').textContent = account;
        el('accountRole').textContent = '当前账户 · '+(owners.includes(account)?ownerName(account):'非所有者');
        el('contractAddress').textContent = wallet;
        const native = tx?.token===ethers.constants.AddressZero;
        el('assetRole').textContent = native?'原生资产 · ETH':!tx||mtk?'代币合约 · MockERC20':'提案代币合约';
        el('assetHint').textContent = native?'直接转账，无代币合约':!tx||mtk?'记录 MTK 余额，执行 transfer 记账':'请按完整地址核对资产';
        el('assetAddress').textContent = native?'—':tx?.token ?? current.token;
        el('flowMode').textContent = past ? '历史回看 · 区块 '+view.blockNumber : '实时 · 区块 '+block;
        el('live').setAttribute('aria-pressed',String(!past));
        el('ownersMap').replaceChildren(...owners.map((a,i) => {
            const row = document.createElement('div');
            const ok = view.signed.includes(a);
            row.className = 'owner'+(ok?' active':'');
            row.title = a;
            const name = document.createElement('span');
            name.textContent = ownerName(a)+(a===account?' · 当前':'');
            const addr = document.createElement('small');
            addr.textContent = a;
            name.append(addr);
            row.append(name,ok?'已确认':'未确认');
            return row;
        }));
        el('votes').textContent = view.signed.length+' / '+required+' 确认';
        el('votesEdge').className = view.signed.length?'edge moving':'edge';
        el('meter').replaceChildren(...Array.from({length:required},(_,i)=>{
            const segment=document.createElement('i');
            if(i<view.signed.length) segment.className='on';
            return segment;
        }));
        el('vault').className = ready?'node active':'node';
        el('vaultAddr').textContent = '多签钱包 · '+short(wallet);
        el('vaultAddr').title = wallet;
        el('funds').textContent = view.funds == null || (tx && !mtk) ? '—' : fmt(view.funds)+' MTK';
        el('phase').textContent = !tx?'等待提案':view.executed?'已执行':ready?'可执行':'还需 '+(required-view.signed.length)+' 人确认';
        el('destination').textContent = tx?ownerName(tx.to)+' · 收款方':'等待收款方';
        el('destAddr').textContent = tx?tx.to:'—';
        el('destAddr').title = tx?.to || '';
        el('received').textContent = view.received == null ? '—' : fmt(view.received)+' MTK';
        el('payment').className = view.executed?'edge moving':'edge';
        el('target').className = view.executed?'node active':'node';
        el('amount').textContent = current.amount;
        el('sent').textContent = view.executed?'已执行':'未划转';
        el('steps').replaceChildren(...history.map((item,i)=>{
            const btn=document.createElement('button');
            btn.type='button';
            btn.textContent = labels[item.name]+' · '+item.signed.length+'/'+required;
            const sub=document.createElement('small');
            sub.textContent = '区块 '+item.blockNumber;
            btn.append(sub);
            btn.setAttribute('aria-pressed',String(step===i));
            btn.onclick=()=>{step=i;draw();el('steps').children[i].focus({preventScroll:true});};
            return btn;
        }));
        let impact = tx?'提案 #'+id+' · '+el('phase').textContent:'暂无提案，提交后将在此显示每一步链上变化。';
        if (last) {
            const who = ownerName(last.actor);
            const action = labels[last.name];
            const change = last.executed ? (mtk?'执行划转 '+fmt(tx.value)+' MTK。':'已执行。') :
                '确认数 '+last.before+' → '+last.signed.length+'，'+(last.signed.length>=required?'已达到门槛，仍需执行。':'尚未达到门槛，资金未划转。');
            impact = (past?'回看':'最新事件')+' · '+who+' '+action+' #'+id+' · '+change;
            if(last.executed && mtk && last.funds!=null){

                impact+=' 钱包 '+fmt(last.funds+last.debit)+' → '+fmt(last.funds)+'，收款方 '+fmt(last.received-last.credit)+' → '+fmt(last.received)+' MTK。';
            }
        }
        drawTrend(history, step ?? history.length-1, required);
        el('impact').textContent=impact;
        el('proof').textContent=last?'区块 '+last.blockNumber+' · '+last.transactionHash:current.note || '';
    }

    async function refresh(wallet,token,account,count,owners,required,head,reset=false) {
        const ticket=++generation;
        const rpc=wallet.provider;
        try {
            head ??= {number:await rpc.getBlockNumber()};
            const block=head.number;
            if(ticket!==generation) return;
            const id=activeId(count);
            account=ethers.utils.getAddress(account);
            const key=[wallet.address,token.address,account,head.hash||block,count,id].join('/');
            if(!reset && lastKey===key) return;
            // 用同一个区块高度读取所有节点，避免在打包瞬间拼出“已执行但余额未变”的画面。
            const at={blockTag:block};
            const [tx,signed,funds,network]=await Promise.all([
                count?wallet.getTransaction(id,at):null,count?wallet.getConfirmations(id,at):[],
                token.balanceOf(wallet.address,at),rpc.getNetwork()
            ]);
            const mtk=tx?.token===token.address;
            const amount=tx?await assetAmount(tx,token,rpc):'—';
            const received=mtk?await token.balanceOf(tx.to,at):null;
            let rows=[],note='';
            for(const field of ['pendingCount','readyCount','doneCount']) el(field).textContent=count?'—':'0';
            // 本地链短且可从创世块读取。公网不扫描全链，仍保留实时状态。
            if(tx && network.chainId===31337){
                try {
                    const {events,transfers,meta}=await readHistory(wallet,token,head,reset);
                    const relevant=events.filter(e=>labels[e.event] && e.args.txId.eq(id));
                    const full=[];
                    let total=0n;
                    for(const e of relevant) {
                        if(ticket!==generation) return;
                        const info=await eventDetails(e,rpc,meta);
                        total=total==null || info.fee==null ? null : total+info.fee;
                        full.push({...info,total,name:e.event,actor:e.args.owner || info.sender,
                            blockNumber:e.blockNumber,logIndex:e.logIndex,transactionHash:e.transactionHash,
                            elapsed:typeof monitor==='undefined'?null:monitor.elapsed(e.transactionHash,network.chainId,wallet.address)});
                    }
                    const counts=new Map();
                    for(const e of events) {
                        if(!labels[e.event]) continue;
                        const key=e.args.txId.toString();
                        if(e.event==='SubmitTransaction') counts.set(key,0);
                        if(e.event==='ExecuteTransaction') counts.set(key,Infinity);
                        if(e.event==='ConfirmTransaction') counts.set(key,counts.get(key)+1);
                        if(e.event==='RevokeConfirmation') counts.set(key,counts.get(key)-1);
                    }
                    if(counts.size===count) {
                        const votes=[...counts.values()];
                        el('pendingCount').textContent=votes.filter(n=>n<Number(required)).length;
                        el('readyCount').textContent=votes.filter(n=>Number.isFinite(n)&&n>=Number(required)).length;
                        el('doneCount').textContent=votes.filter(n=>n===Infinity).length;
                    }
                    // 快照或 RPC 可能没有历史日志；不完整的记录不能作为历史余额展示。
                    if(full[0]?.name!=='SubmitTransaction') throw Error('缺少提交记录');
                    rows=buildSteps(full,transfers,wallet.address,tx.to);
                    const end=rows.at(-1);
                    if(end.executed!==tx.executed || signed.length!==end.signed.length ||
                        signed.some(a=>!end.signed.includes(a))) throw Error('确认记录不完整');
                    if(!mtk || !transfers.some(t=>t.args.from===ethers.constants.AddressZero)){
                        for(const row of rows) row.funds=row.received=null;
                    }
                } catch(error) {
                    rows=[];
                    note='历史记录不可用，当前显示链上实时状态。'+error.message;
                }
            } else if(tx) note='当前网络仅显示实时状态。';
            if(ticket!==generation) return;
            if(current?.id!==id || current?.wallet!==wallet.address || !rows[step]) step=null;
            current={rpc,amount,executed:Boolean(tx?.executed),wallet:wallet.address,token:token.address,chain:network.chainId,account,block,owners,required:Number(required),id,tx,signed,funds,received,mtk,note};
            history=rows;
            const select=el('flowId');
            select.replaceChildren(...Array.from({length:count},(_,i)=>new Option('#'+(count-1-i),String(count-1-i))));
            select.disabled=!count;
            if(count) select.value=String(id);
            await selectMetric(metric);
            lastKey=note && network.chainId===31337?null:key;
        } catch(error) {
            if(ticket===generation) { lastKey=null; el('flowMode').textContent='同步失败 · '+error.message; }
        }
    }
    function follow(id=null){
        selected=id;
        step=null;
        lastKey=null;
        return refreshState();
    }
    function activeId(count) {
        return count ? Math.min(selected ?? count-1,count-1) : null;
    }
    // 图表和回执并行加载，前者可能先完成。补齐刚恢复的耗时，无需再次扫描日志。
    function refreshElapsed() {
        if (!current) return;
        let changed=false;
        for (const row of history) {
            const value=monitor.elapsed(row.transactionHash,current.chain,current.wallet);
            if (value!==row.elapsed) { row.elapsed=value; changed=true; }
        }
        if (changed) draw();
    }
    function invalidate() {
        current=null;
        history=[];
        step=null;
        el('flowMode').textContent='等待重新核对';
        el('activeAddress').textContent='—';
        ++generation;
        lastKey=null;
    }
    return {refresh,follow,request,selectMetric,activeId,invalidate,refreshElapsed};
})();
