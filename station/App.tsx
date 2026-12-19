import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Anchor, Bell, Bot, ChevronDown, ChevronLeft, ChevronRight, Coins, Crosshair, DollarSign, Download, Eye, Gauge, HeartPulse, Minimize2, Maximize2, Pause, Play, Radio, Shield, ShieldAlert, Sparkles, TrendingUp, Volume2, Waves, X, Zap } from 'lucide-react';

type BotRec={id:string;name:string;desc:string;icon:string;status:'LIVE'|'ARMED'|'READY'|'PAUSED';fired:number;slider:number;pnl:string;last:string;next:string;accent:string};
const INITIAL:BotRec[]=[
{id:'eyes',name:'EYES BOAT',desc:'Whale watcher • 30sec cron',icon:'eye',status:'LIVE',fired:45,slider:78,pnl:'+£12.00',last:'Scanned 0x1234… bought 2.5 ETH',next:'30 sec',accent:'#22D3EE'},
{id:'execution',name:'EXECUTION BOT',desc:'£7/day executor',icon:'zap',status:'LIVE',fired:13,slider:78,pnl:'+£5.20',last:'BTC/USDT 10 min ago',next:'Gate 5 check',accent:'#D4AF37'},
{id:'guardian',name:'GUARDIAN BOT',desc:'Tap-out shield 8 / 15 / 25',icon:'shield',status:'ARMED',fired:6,slider:78,pnl:'Protected £10 vault',last:'Checked drawdown 4.2%',next:'10 sec',accent:'#22C55E'},
{id:'uprm',name:'UPRM BOT',desc:'Welcome back + nudges',icon:'heart',status:'READY',fired:22,slider:78,pnl:'+£0.00',last:'Welcome back TradeFlow Trader',next:'Next nudge',accent:'#F472B6'},
{id:'simulator',name:'SIMULATOR BOT',desc:'£5 fake discipline',icon:'play',status:'READY',fired:8,slider:78,pnl:'£5.00 paper',last:'£5 fake trade',next:'Wed',accent:'#A78BFA'},
{id:'legacy',name:'LEGACY BOT',desc:'40 / 30 / 20 / 10 split • Fri 11pm',icon:'anchor',status:'READY',fired:3,slider:78,pnl:'+£8.40',last:'Split Fri 11pm',next:'Fri',accent:'#F2D67C'},
{id:'discipline',name:'DISCIPLINE COACH',desc:'Tilt • FOMO • revenge',icon:'gauge',status:'ARMED',fired:5,slider:78,pnl:'Score 85',last:'Tilt none',next:'Check',accent:'#FB923C'},
{id:'journey',name:'JOURNEY BOT',desc:'Mon → Tue → Wed → Thu → Fri FlowChain',icon:'route',status:'LIVE',fired:40,slider:78,pnl:'+£3.10',last:'Wed Simulator current',next:'Thu locked',accent:'#22D3EE'},
];
const fmt=(s:number)=>`${String(Math.floor(s/3600)).padStart(2,'0')}:${String(Math.floor(s%3600/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;
function storeKey(collection:string){return `tradeflow_station_${collection}`;}
let memberToken:string|null=null;
const apiOrigin=typeof window!=='undefined'?window.location.origin:'';
async function deskFetch(path:string,init?:RequestInit){
 if(!memberToken) return null;
 const r=await fetch(`${apiOrigin}${path}`,{...init,headers:{'Content-Type':'application/json',Authorization:`Bearer ${memberToken}`,...(init?.headers||{})}});
 const j=await r.json();
 if(!r.ok) throw new Error(j.error||'request_failed');
 return j;
}
async function api(action:string,args:any){
 if(typeof localStorage==='undefined') return {records:[] as {id:string;value:any}[]};
 if(action==='records.list'){
  const raw=localStorage.getItem(storeKey(args.collection));
  const records=raw?JSON.parse(raw):[];
  const limit=args.limit??records.length;
  return {records:records.slice(0,limit)};
 }
 if(action==='records.create'){
  const key=storeKey(args.collection);
  const records=JSON.parse(localStorage.getItem(key)||'[]');
  const id=crypto.randomUUID();
  records.push({id,value:args.value});
  localStorage.setItem(key,JSON.stringify(records));
  return {id};
 }
 if(action==='records.replace'){
  const key=storeKey(args.collection);
  const records=JSON.parse(localStorage.getItem(key)||'[]');
  const idx=records.findIndex((r:{id:string})=>r.id===args.id);
  if(idx>=0) records[idx]={id:args.id,value:args.value};
  else records.push({id:args.id,value:args.value});
  localStorage.setItem(key,JSON.stringify(records));
  return {id:args.id};
 }
 return {};
}

export default function App(){
 const [live,setLive]=useState(false); const [seconds,setSeconds]=useState(0); const [killed,setKilled]=useState(false);
 const [name,setName]=useState('TradeFlow Trader'); const [draftName,setDraftName]=useState('TradeFlow Trader'); const [profileId,setProfileId]=useState<string|null>(null); const [saveMsg,setSaveMsg]=useState('');
 const [bots,setBots]=useState(INITIAL); const [botIds,setBotIds]=useState<Record<string,string>>({});
 const [tab,setTab]=useState('BOTS'); const [playing,setPlaying]=useState('EYES BOAT'); const [expanded,setExpanded]=useState(false);
 const [docked,setDocked]=useState(false); const [minimized,setMinimized]=useState(false);
 const [collapsed,setCollapsed]=useState(false);
 const [pos,setPos]=useState({x:0,y:0}); const [dragging,setDragging]=useState(false); const dragRef=useRef({x:0,y:0,px:0,py:0});
 const [knobs,setKnobs]=useState({risk:72,cap:58,guardian:34,mode:1}); const [paused,setPaused]=useState(false);
 const [btc,setBtc]=useState(97482.40); const [eth,setEth]=useState(3421.18); const [sol,setSol]=useState(212.44); const [amount,setAmount]=useState('25');
 const [used,setUsed]=useState(4.20); const [feed,setFeed]=useState<string[]>(['09:41 — Guardian checked drawdown 4.2% • Protected','09:38 — Eyes Boat scanned 100 wallets','09:31 — Execution Bot passed Gate 5']);
 const [view,setView]=useState('Station'); const [notice,setNotice]=useState(''); const [loading,setLoading]=useState(true);
 const [showAll,setShowAll]=useState(false);
 const [apiLinked,setApiLinked]=useState(false);

 useEffect(()=>{
  window.parent?.postMessage({type:'tradeflow_station_ready'},'*');
  const onMsg=(ev:MessageEvent)=>{ if(ev.data?.type==='tradflow_member_auth'&&ev.data.token){ memberToken=String(ev.data.token); setApiLinked(true); } };
  window.addEventListener('message',onMsg);
  return()=>window.removeEventListener('message',onMsg);
 },[]);

 useEffect(()=>{
  if(typeof localStorage==='undefined') return;
  if(localStorage.getItem('tradeflow_floater_collapsed')==='1'){
   setCollapsed(true); setDocked(true); setMinimized(false);
  }
 },[]);

 const collapseToSidebar=()=>{
  setCollapsed(true); setDocked(true); setMinimized(false); setPos({x:0,y:0});
  try{ localStorage.setItem('tradeflow_floater_collapsed','1'); }catch{/* ignore */}
  setNotice('Floater collapsed to command sidebar — tap the rail to expand.');
 };
 const expandFromSidebar=()=>{
  setCollapsed(false); setDocked(true); setMinimized(false);
  try{ localStorage.setItem('tradeflow_floater_collapsed','0'); }catch{/* ignore */}
 };
 const toggleDock=()=>{
  if(docked && !collapsed){ setDocked(false); setCollapsed(false); return; }
  setDocked(v=>!v); setCollapsed(false);
 };

 const applyDesk=async()=>{
  try{
   const prof:any=await deskFetch('/api/member/profile');
   const dn=prof?.profile?.display_name;
   if(dn){ setName(dn); setDraftName(dn); }
   const st:any=await deskFetch('/api/bots/status');
   if(st?.station){ setLive(Boolean(st.station.live)); setKilled(Boolean(st.station.killed)); }
   if(st?.bots?.length){
    setBots(prev=>prev.map(b=>{
     const row=st.bots.find((x:any)=>x.id===b.id||x.bot_key===b.id);
     if(!row) return b;
     const status=(row.status||'ready').toUpperCase();
     const mapped=status==='ARMED'?'ARMED':status==='LIVE'?'LIVE':status==='PAUSED'?'PAUSED':'READY';
     return {...b,fired:row.fired_count??b.fired,status:mapped as BotRec['status'],last:row.last_action||b.last};
    }));
   }
  }catch{/* local fallback */}
 };

 useEffect(()=>{ if(apiLinked) void applyDesk(); },[apiLinked]);

 useEffect(()=>{ (async()=>{ if(apiLinked){ setLoading(false); return; } try{ const r:any=await api('records.list',{collection:'tradeflow_profile'}); const p=r.records?.[0]; if(p){setName(p.value.name||name);setDraftName(p.value.name||name);setProfileId(p.id);} const b:any=await api('records.list',{collection:'tradeflow_bots'}); if(b.records?.length){ const map:Record<string,string>={}; const byName:Record<string,number>={}; b.records.forEach((x:any)=>{map[x.value.key]=x.id;byName[x.value.key]=x.value.fired}); setBotIds(map); setBots(prev=>prev.map(v=>byName[v.id]!=null?{...v,fired:byName[v.id]}:v)); } const a:any=await api('records.list',{collection:'tradeflow_activity',limit:20}); if(a.records?.length) setFeed(a.records.map((x:any)=>x.value.text).reverse()); }catch{} setLoading(false); })(); },[]);
 useEffect(()=>{ if(!live||killed) return; const t=setInterval(()=>setSeconds(s=>s+1),1000); return()=>clearInterval(t); },[live,killed]);
 useEffect(()=>{ if(paused) return; const t=setInterval(()=>{ setBtc(v=>Math.max(90000, v+(Math.random()-.48)*180)); setEth(v=>Math.max(2800, v+(Math.random()-.48)*18)); setSol(v=>Math.max(170, v+(Math.random()-.48)*2.4)); },2000); return()=>clearInterval(t); },[paused]);
 const goLive=async()=>{
  try{ if(apiLinked) await deskFetch('/api/station/go-live',{method:'POST',body:'{}'}); }catch(e:any){ setNotice(e?.message||'GO LIVE failed'); return; }
  setLive(true);setKilled(false);setNotice('LIVE — Execution started. Bots armed (paper).');setBots(b=>b.map(x=>x.status==='PAUSED'?{...x,status:'READY'}:x));
 };
 const kill=async()=>{
  try{ if(apiLinked) await deskFetch('/api/station/kill-switch',{method:'POST',body:'{}'}); }catch{/* still local kill */ }
  setKilled(true);setLive(false);setPlaying('');setNotice('ALL BOTS STOPPED — Guardian ARMED · £10 safety vault protected.');setBots(b=>b.map(x=>x.id==='guardian'?{...x,status:'ARMED' as const}:{...x,status:'PAUSED' as const}));
 };
 const fireBot=async(bot:BotRec)=>{
  if(killed){setNotice('Guardian block — GO LIVE to fire bots.');return;}
  try{
   if(apiLinked){
    const res:any=await deskFetch(`/api/bots/${bot.id}/fire`,{method:'POST',body:'{}'});
    if(res?.bot?.fired_count!=null){
     setBots(prev=>prev.map(x=>x.id===bot.id?{...x,fired:res.bot.fired_count,last:res.bot.last_action||x.last}:x));
    }
   } else {
    setBots(prev=>prev.map(x=>x.id===bot.id?{...x,fired:x.fired+1,last:`Fired ${new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})} • ${bot.name} active`}:x));
   }
  }catch(e:any){ setNotice(e?.message||'Fire failed'); return; }
  setPlaying(bot.name); const text=`${new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})} — ${bot.name} FIRED • ${bot.desc}`; setFeed(f=>[text,...f].slice(0,12)); setNotice(`${bot.name} fired — logged (paper).`);
  if(!apiLinked) try{ await api('records.create',{collection:'tradeflow_activity',value:{text,at:new Date().toISOString()}});}catch{}
 };
 useEffect(()=>{ const h=(e:KeyboardEvent)=>{ if((e.target as HTMLElement)?.tagName==='INPUT') return; const map:Record<string,number>={'1':0,'2':1,'3':2,'4':3,'5':4,'6':5,'7':6,'8':7,'9':0,'q':0,'w':1,'e':2}; const k=e.key.toLowerCase(); if(map[k]!=null && bots[map[k]]) fireBot(bots[map[k]]); }; window.addEventListener('keydown',h); return()=>window.removeEventListener('keydown',h); },[bots,killed,botIds]);
 const saveName=async()=>{ const clean=draftName.trim()||'TradeFlow Trader'; setName(clean); try{ if(profileId) await api('records.replace',{collection:'tradeflow_profile',id:profileId,value:{name:clean}}); else { const c:any=await api('records.create',{collection:'tradeflow_profile',value:{name:clean}}); setProfileId(c.id);} setSaveMsg('Name saved.'); }catch{ setSaveMsg('Name updated locally — records unavailable.'); } };
 const startDrag=(e:React.MouseEvent)=>{ if(docked||collapsed) return; setDragging(true); dragRef.current={x:e.clientX,y:e.clientY,px:pos.x,py:pos.y}; };
 useEffect(()=>{ if(!dragging) return; const move=(e:MouseEvent)=>setPos({x:Math.max(-280,Math.min(window.innerWidth-280,dragRef.current.px+e.clientX-dragRef.current.x)),y:Math.max(0,Math.min(620,dragRef.current.py+e.clientY-dragRef.current.y))}); const up=()=>setDragging(false); window.addEventListener('mousemove',move); window.addEventListener('mouseup',up); return()=>{window.removeEventListener('mousemove',move);window.removeEventListener('mouseup',up)}; },[dragging,pos]);
 const knobDrag=(key:'risk'|'cap'|'guardian',e:React.PointerEvent)=>{ const startY=e.clientY; const start=knobs[key]; const move=(ev:PointerEvent)=>setKnobs(k=>({...k,[key]:Math.max(0,Math.min(100,Math.round(start+(startY-ev.clientY)*.45)))})); const up=()=>window.removeEventListener('pointermove',move); window.addEventListener('pointermove',move); window.addEventListener('pointerup',up,{once:true}); };
 const modes=['CONSERVATIVE','BALANCED','AGGRESSIVE']; const totalFired=bots.reduce((a,b)=>a+b.fired,0);
 const visibleBots=expanded?bots:bots.slice(0,4);
 const download=(kind:string)=>{ const html=`<!doctype html><title>TradeFlow Station — ${kind}</title><body style="background:#0A1931;color:#F8F6E8;font-family:sans-serif;padding:40px"><h1>TRADEFLOW OS — ${kind}</h1><p>Live Trading + Bot Command • Navy is the vault. Gold is the key.</p><p>Welcome back, ${name} • Overall 88 • Flow as One</p></body>`; const blob=new Blob([html],{type:'text/html'}); const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download=`tradeflow-${kind.toLowerCase().replace(/\s+/g,'-')}.html`; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); setNotice(`${kind} download started.`); };
 const iconFor=(n:string)=> n==='eye'?<Eye size={20}/>:n==='zap'?<Zap size={20}/>:n==='shield'?<Shield size={20}/>:n==='heart'?<HeartPulse size={20}/>:n==='play'?<Play size={20}/>:n==='anchor'?<Anchor size={20}/>:n==='gauge'?<Gauge size={20}/>:<Crosshair size={20}/>;
 const knob=(label:string,val:number,color:string,sub:string,key?:'risk'|'cap'|'guardian',onClick?:()=>void)=>(
  <div className="min-w-[118px] flex-1 rounded-2xl border border-[var(--line)] bg-[#08162E] p-3 text-center">
   <div className="knob mx-auto h-[76px] w-[76px]" onPointerDown={key?(e)=>knobDrag(key,e):undefined} onClick={onClick} style={{background:`conic-gradient(${color} ${val*3.6}deg, #162E54 0deg)`}}><div className="grid h-[58px] w-[58px] place-items-center rounded-full bg-[#0A1931] text-[15px] font-black">{key?`${val}%`:val}</div><span className="absolute top-[7px] h-2 w-2 rounded-full bg-white" style={{transform:`rotate(${val*3.6}deg) translateY(-32px)`}}/></div>
   <p className="mt-2 text-[11px] font-black tracking-[.14em]">{label}</p><p className="mt-1 text-[11px] text-[#9AA7BF] [overflow-wrap:anywhere]">{sub}</p>
  </div>);
 return <div data-safe-area-inset-root className="min-h-screen overflow-x-clip bg-[#0A1931] text-[#F8F6E8]" style={{boxSizing:'border-box',paddingTop:'var(--safe-area-inset-top)'}}>
  <div className="border-b border-[var(--line)] bg-[#071426]/95 px-3 py-2 sm:px-5">
   <div className="mx-auto flex max-w-[1520px] flex-wrap items-center gap-x-4 gap-y-2">
    <div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded bg-[var(--gold)] text-[#0A1931] font-black">TF</span><div><p className="text-[13px] font-black leading-none tracking-wide">TRADEFLOW LIVE</p><p className="text-[10px] tracking-[.18em] text-[#9AA7BF]">COMMAND CENTER • PROD LIVE TEST</p></div></div>
    <button onClick={()=>live?setLive(false):goLive()} className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-black ${live?'bg-[#22C55E] text-black':'bg-[#3B1420] text-[#FCA5A5] border-red-500/40'}`}><span className="live-dot h-2 w-2 rounded-full bg-current"/>{live?'LIVE':'OFF AIR'}</button>
    <span className="rounded bg-black/40 px-2 py-1 font-mono text-sm font-bold tabular-nums">{fmt(seconds)}</span>
    <div className="hidden items-center gap-2 lg:flex"><span className="text-[10px] tracking-widest text-[#9AA7BF]">CHANNEL</span><b className="text-xs">TradeFlow Studio • Daily Live</b><button onClick={()=>setNotice('Channel set to WEB STATION.')} className="rounded bg-[var(--gold)] px-2 py-1 text-[10px] font-black text-[#0A1931]">WEB STATION</button><button onClick={()=>setNotice('Channel set to DESKTOP.')} className="rounded border border-white/20 px-2 py-1 text-[10px] font-black">DESKTOP</button><button onClick={()=>setNotice('Channel set to AUTO.')} className="rounded border border-white/20 px-2 py-1 text-[10px] font-black">AUTO</button></div>
    <div className="ml-auto flex flex-wrap items-center gap-2"><button onClick={kill} className="rounded bg-[#EF4444] px-3 py-2 text-[11px] font-black shadow-[0_0_22px_rgba(239,68,68,.45)]">KILL SWITCH</button><button onClick={goLive} className="rounded bg-[#22C55E] px-3 py-2 text-[11px] font-black text-black">GO LIVE</button><span className="flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-2 py-1"><span className="grid h-7 w-7 place-items-center rounded-full bg-[var(--gold)] text-[10px] font-black text-[#0A1931]">VO</span><span className="max-w-[130px] truncate text-xs font-bold">{name}</span></span></div>
   </div>
  </div>

  <div className="relative mx-auto max-w-[1520px] px-3 pb-6 pt-3 sm:px-5">
   <div className="mb-3 flex items-center justify-between gap-3 overflow-x-auto whitespace-nowrap py-1"><div className="flex items-center gap-2 text-[11px] font-black tracking-widest"><span className="rounded bg-red-600 px-2 py-1">● LIVE FEED</span><span>BTC £{btc.toLocaleString(undefined,{maximumFractionDigits:2})}</span><span className="text-[#22C55E]">ETH £{eth.toLocaleString(undefined,{maximumFractionDigits:2})}</span><span className="text-[#22D3EE]">SOL £{sol.toLocaleString(undefined,{maximumFractionDigits:2})}</span></div><span className="text-[11px] font-black text-[var(--gold)]">TOTAL FIRED: {totalFired} • {loading?'LOADING SAVED BOTS…':'SAVED STATE READY'}</span></div>
   {notice && <div role="status" className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[#2B2305] px-3 py-2 text-xs font-bold"><span className="min-w-0 [overflow-wrap:anywhere]">{notice}</span><button onClick={()=>setNotice('')} aria-label="Dismiss notice"><X size={16}/></button></div>}

   {/* Background station */}
   <div className="grid gap-3 opacity-60 lg:grid-cols-[1.15fr_1.4fr_1fr]">
    <section className="rounded-2xl border border-white/10 bg-[#0D213F] p-4"><div className="flex items-center justify-between"><h2 className="text-sm font-black tracking-widest">LIVE TRADING</h2><span className="text-[11px] font-black text-[#22C55E]">PnL +£5.20 TODAY</span></div><div className="mt-4 flex h-[118px] items-end gap-1">{[42,58,48,72,62,88,76,96,68,84,102,78,94,110,90].map((h,i)=><div key={i} className="flex-1 rounded-t bg-gradient-to-t from-[#D4AF37]/20 to-[#D4AF37]" style={{height:`${h}%`}}/>)}</div><div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs"><div className="rounded bg-black/25 p-2"><b>BTC</b><p className="text-[#9AA7BF]">0.0023</p></div><div className="rounded bg-black/25 p-2"><b>ETH</b><p className="text-[#9AA7BF]">0.15</p></div><div className="rounded bg-black/25 p-2"><b>SOL</b><p className="text-[#9AA7BF]">5.2</p></div></div><p className="mt-3 text-xs text-[#9AA7BF]">Portfolio chart • BTC / ETH / SOL • Simulated live feed.</p></section>
    <section className="rounded-2xl border border-white/10 bg-[#0D213F] p-4"><h2 className="text-sm font-black tracking-widest">SCENE SWITCHER</h2><div className="mt-3 flex flex-wrap gap-2">{['Station','Bots','Journey','Guardian','Legacy'].map(v=><button key={v} onClick={()=>setView(v)} className={`rounded-full px-4 py-2 text-xs font-black ${view===v?'bg-[var(--gold)] text-[#0A1931]':'border border-white/20'}`}>{v.toUpperCase()}</button>)}</div><div className="mt-4 rounded-xl border border-[var(--line)] bg-[#071426] p-4"><p className="text-[11px] tracking-widest text-[#9AA7BF]">NOW SHOWING</p><p className="mt-1 text-xl font-black">{view.toUpperCase()} VIEW</p><p className="mt-2 text-sm leading-relaxed text-[#C6CFDF]">Welcome back, <b className="text-white">{name}</b>. You completed Mon Assessment 68% GO and Tue EliteFlow 10 elites. Next is Wed Simulator £5 fake. <span className="text-[var(--gold)]">Flow as One — Mon → Tue → Wed → Thu → Fri must-complete. THE HEART.</span></p><div className="mt-3 flex flex-wrap gap-2"><input value={draftName} onChange={e=>setDraftName(e.target.value)} aria-label="Change display name" className="min-w-[180px] flex-1 rounded-lg border border-white/20 bg-black/30 px-3 py-2 text-sm font-bold" /><button onClick={saveName} className="rounded-lg bg-[var(--gold)] px-4 py-2 text-xs font-black text-[#0A1931]">SAVE NAME</button></div>{saveMsg && <p className="mt-2 text-xs font-bold text-[#22C55E]">{saveMsg}</p>}</div></section>
    <section className="rounded-2xl border border-white/10 bg-[#0D213F] p-4"><h2 className="text-sm font-black tracking-widest">ELITE FLOW</h2><div className="mt-3 space-y-2">{[['WHALE ALERT','0x8F… bought 42 ETH', '2m'],['UPRM','Welcome sequence sent','8m'],['ELITE SIGNAL','SOL momentum building','14m']].map(([a,b,c])=><div key={a} className="flex items-center justify-between gap-2 rounded-lg bg-black/25 px-3 py-2 text-xs"><span className="font-black text-[var(--gold)]">{a}</span><span className="min-w-0 flex-1 truncate text-[#C6CFDF]">{b}</span><span className="text-[#9AA7BF]">{c}</span></div>)}</div><div className="mt-4"><p className="text-[11px] font-black tracking-widest">UPRM TIMELINE</p><div className="mt-2 flex items-center gap-1">{['MON','TUE','WED','THU','FRI'].map((d,i)=><React.Fragment key={d}><span className={`grid h-8 w-8 place-items-center rounded-full text-[10px] font-black ${i<2?'bg-[var(--gold)] text-black':i===2?'border-2 border-[var(--gold)] text-[var(--gold)]':'bg-white/10'}`}>{d.slice(0,2)}</span>{i<4 && <span className="h-[2px] flex-1 bg-white/20"/>}</React.Fragment>)}</div></div></section>
   </div>

   {/* FLOARTER — collapsed rail sits with command center on the right */}
   {collapsed && (
    <aside
      aria-label="TradeFlow Floater collapsed"
      className="fixed right-0 top-[52px] z-30 flex h-[calc(100vh-52px)] w-[3.25rem] flex-col items-center border-l-2 border-[var(--gold)] bg-[#071426]/98 py-4 shadow-[-8px_0_32px_rgba(0,0,0,.45)] sm:top-[56px] lg:w-14"
    >
      <button
        type="button"
        onClick={expandFromSidebar}
        className="grid h-10 w-10 place-items-center rounded-lg border border-[var(--gold)]/50 bg-[#0E1D3D] text-[var(--gold)]"
        aria-label="Expand bot command floater"
      >
        <ChevronLeft size={20} />
      </button>
      <span className={`mt-4 flex h-2.5 w-2.5 shrink-0 rounded-full ${killed?'bg-red-500':'bg-[#22C55E]'} live-dot`} />
      <p
        className="mt-6 flex-1 text-[10px] font-black tracking-[0.2em] text-[var(--gold)] [writing-mode:vertical-rl] rotate-180"
        style={{ textOrientation: 'mixed' }}
      >
        BOT CMD
      </p>
      <span className="mb-2 text-[9px] font-black tabular-nums text-[#9AA7BF]">{totalFired}</span>
      <span className="grid h-8 w-8 place-items-center rounded bg-[var(--gold)] text-[9px] font-black text-[#0A1931]">TF</span>
    </aside>
   )}

   {!collapsed && (
   <section aria-label="TradeFlow Floater" className={`z-20 mt-4 rounded-[22px] border-2 border-[var(--gold)] bg-[#071426] shadow-[0_28px_80px_rgba(0,0,0,.65),0_0_45px_rgba(212,175,55,.18)] transition-[width,transform] duration-200 ${docked?'lg:fixed lg:right-3 lg:top-[104px] lg:m-0 lg:w-[470px] lg:max-h-[calc(100vh-120px)] lg:overflow-y-auto':'lg:absolute lg:left-1/2 lg:top-[118px] lg:m-0 lg:w-[920px] lg:max-w-[calc(100%-2rem)]'}`} style={!docked?{transform:typeof window!=='undefined'&&window.innerWidth>1024?`translate(calc(-50% + ${pos.x}px), ${pos.y}px)`:'none'}:undefined}>
    <div onMouseDown={startDrag} className="flex cursor-grab flex-wrap items-center gap-x-2 gap-y-2 border-b border-[var(--line)] px-3 py-2.5 active:cursor-grabbing sm:px-4"><span className="flex shrink-0 gap-1"><i className="h-2.5 w-2.5 rounded-full bg-[#EF4444]"/><i className="h-2.5 w-2.5 rounded-full bg-[var(--gold)]"/><i className="h-2.5 w-2.5 rounded-full bg-[#22C55E]"/></span><h1 className="min-w-0 flex-1 basis-[150px] text-[12px] font-black leading-tight tracking-wide [overflow-wrap:anywhere] sm:text-sm">TRADEFLOW FLOARTER <span className="text-[var(--gold)]">• BOT COMMAND</span></h1><span className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[10px] font-black ${killed?'bg-red-600':'bg-[#22C55E] text-black'}`}><span className="live-dot h-1.5 w-1.5 rounded-full bg-current"/>{killed?'STOPPED':'LIVE'}</span><button type="button" onClick={toggleDock} className="shrink-0 rounded bg-[#22D3EE] px-2 py-1 text-[10px] font-black text-black">{docked?'UNDOCK':'DOCK'}</button><button type="button" onClick={collapseToSidebar} className="inline-flex shrink-0 items-center gap-1 rounded border border-[var(--gold)]/60 bg-[#0E1D3D] px-2 py-1 text-[10px] font-black text-[var(--gold)]" aria-label="Collapse floater to command sidebar"><ChevronRight size={12}/> SIDEBAR</button><button type="button" onClick={()=>setMinimized(!minimized)} className="shrink-0 rounded border border-white/20 p-1" aria-label="Minimize or expand floater">{minimized?<Maximize2 size={14}/>:<Minimize2 size={14}/>}</button></div>
    {!minimized && <div className="p-3 sm:p-4">
     <div className="flex flex-wrap gap-2">{['BOTS','LIVE TRADE','GUARDIAN','SIGNALS'].map(t=><button key={t} onClick={()=>setTab(t)} className={`rounded-full px-3 py-1.5 text-[11px] font-black ${tab===t?'bg-[var(--gold)] text-[#0A1931]':'border border-white/20'}`}>{t}</button>)}</div>
     {tab==='BOTS' && <div className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-black tracking-widest">BOT MONITOR <span className="text-[var(--gold)]">v2</span></h2><span className="text-[10px] font-black tracking-widest text-[#22C55E]">LOCKED-IN • TRADEFLOW • CLEARED BOTS</span></div>
      <div className="mt-3 flex flex-wrap gap-2"><button className="flex-1 rounded-xl bg-[#F97316] px-3 py-2.5 text-xs font-black text-black">CONNECT BINANCE</button><button className="flex-1 rounded-xl bg-[#22D3EE] px-3 py-2.5 text-xs font-black text-black">CONNECT BYBIT</button></div>
      <div className="mt-3 rounded-xl border border-[#D4AF37]/50 bg-[#2B2305] p-3 text-xs leading-relaxed"><b className="text-[var(--gold)]">PERSONAL API KEYS BLOCKED FOR PUBLIC SHARE — PRIVATE LAPTOP ONLY.</b> Use Binance / Bybit to stay safe. <span className="mt-1 flex flex-wrap gap-2 font-black"><span className="rounded bg-red-600 px-2 py-0.5">TRY PAPER → BLOCK</span><span className="rounded bg-red-600 px-2 py-0.5">TRY SHARED KEY → BLOCK</span><span className="rounded bg-red-600 px-2 py-0.5">TRY PUBLIC → BLOCK</span></span></div>
      <p className="mt-3 text-xs font-black text-[#9AA7BF]">{killed?'ALL BOTS PAUSED — GUARDIAN TAP-OUT ACTIVE':'NO BOT RUNNING — TAP START ON BOT PAD BELOW'}</p>
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">{knob('RISK VOLUME',knobs.risk,'#D4AF37','15% Balanced','risk')}{knob('LIVE CAP',knobs.cap,'#22D3EE','£4.20 of £7 used','cap')}{knob('GUARDIAN',knobs.guardian,'#F472B6','Drawdown 4.2% of 15%','guardian')}<div className="min-w-[118px] flex-1 rounded-2xl border border-[var(--line)] bg-[#08162E] p-3 text-center"><div className="knob mx-auto h-[76px] w-[76px] bg-[#2A1740]" onClick={()=>setKnobs(k=>({...k,mode:(k.mode+1)%3}))}><div className="grid h-[58px] w-[58px] place-items-center rounded-full bg-[#0A1931]"><Bot size={24} className="text-[#A78BFA]"/></div></div><p className="mt-2 text-[11px] font-black tracking-[.14em]">MODE</p><p className="mt-1 text-[11px] text-[#A78BFA]">{modes[knobs.mode]} • ROBOT</p></div></div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2"><div className="rounded-xl border border-white/10 bg-black/25 p-3"><p className="flex justify-between text-[11px] font-black"><span>LIVE PRICE • SPEAKING</span><span className="text-[#22C55E]">BTC £{btc.toLocaleString(undefined,{maximumFractionDigits:2})}</span></p><div className="mt-3 flex h-10 items-center gap-[3px]">{Array.from({length:34}).map((_,i)=><span key={i} className="wave-bar w-full rounded bg-gradient-to-t from-[#22C55E] via-[#D4AF37] to-[#EF4444]" style={{height:`${28+Math.abs(Math.sin(i*1.4))*72}%`,animationDelay:`${i*0.04}s`,animationPlayState:paused?'paused':'running'}}/>)}</div></div><div className="rounded-xl border border-white/10 bg-black/25 p-3"><p className="flex justify-between text-[11px] font-black"><span>BOTS • DUCKED 20%</span><span className="text-[#22D3EE]">ACTIVITY</span></p><div className="mt-3 flex h-10 items-center gap-[3px]">{Array.from({length:34}).map((_,i)=><span key={i} className="wave-bar w-full rounded bg-gradient-to-t from-[#22D3EE] via-[#A78BFA] to-[#F472B6]" style={{height:`${20+Math.abs(Math.cos(i*1.1))*58}%`,animationDelay:`${i*0.06}s`,animationPlayState:paused?'paused':'running'}}/>)}</div></div></div>
      <button onClick={()=>setPaused(!paused)} className="mt-3 flex items-center gap-2 rounded-lg border border-white/20 px-3 py-2 text-[11px] font-black">{paused?<Play size={14}/>:<Pause size={14}/>}{paused?'RESUME PRICE SIMULATION':'PAUSE PRICE SIMULATION'}</button>
      <div className="mt-4 flex items-center justify-between"><h3 className="text-sm font-black tracking-widest">BOT PADS <span className="text-[var(--gold)]">• 45 FIRED COUNTER</span></h3><button onClick={()=>setExpanded(!expanded)} className="rounded-full border border-[var(--gold)] px-3 py-1 text-[11px] font-black text-[var(--gold)]">{expanded?'SHOW 4':'EXPAND TO 8'} • KEYS 1–9 Q/W/E</button></div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{visibleBots.map((b,i)=><article key={b.id} className="pad-glow rounded-2xl border border-white/10 bg-[#0D213F] p-3 transition"><div className="flex items-start justify-between"><span className="grid h-10 w-10 place-items-center rounded-xl" style={{background:`${b.accent}22`,color:b.accent}}>{iconFor(b.icon)}</span><span className={`rounded-full px-2 py-1 text-[9px] font-black ${b.status==='LIVE'?'bg-[#22C55E] text-black':b.status==='ARMED'?'bg-[#F97316] text-black':b.status==='PAUSED'?'bg-red-600':'bg-white/15'}`}>{b.status}</span></div><h4 className="mt-3 text-[13px] font-black leading-tight [overflow-wrap:anywhere]">{i+1}. {b.name}</h4><p className="mt-1 min-h-[28px] text-[11px] leading-snug text-[#9AA7BF] [overflow-wrap:anywhere]">{b.desc}</p><p className="mt-2 text-[11px] font-black text-[var(--gold)]">{b.fired}x FIRED • {b.pnl}</p><label className="mt-2 flex items-center gap-2 text-[10px] font-bold text-[#9AA7BF]">VOL <input type="range" min="0" max="100" value={b.slider} onChange={e=>setBots(prev=>prev.map(x=>x.id===b.id?{...x,slider:+e.target.value}:x))} className="flex-1 accent-[#D4AF37]"/> {b.slider}</label><button onClick={()=>fireBot(b)} className="mt-3 w-full rounded-lg bg-[var(--gold)] py-2.5 text-xs font-black text-[#0A1931]">FIRE — {b.name}</button><p className="mt-2 text-[10px] text-[#9AA7BF] [overflow-wrap:anywhere]">Click to FIRE: {b.id==='eyes'?'scans 100 wallets':b.id==='execution'?'executes Gate 5':'runs protected check'}</p></article>)}</div>
     </div>}
     {tab==='LIVE TRADE' && <div className="mt-4 grid gap-4 lg:grid-cols-2"><div><p className="text-sm font-black">BTC £{btc.toLocaleString(undefined,{maximumFractionDigits:2})} <span className="text-[#22C55E]">▲ LIVE</span></p><div className="mt-3 flex h-28 items-end gap-1">{[35,55,45,70,60,85,72,95,66,80,92,74,88,98,82].map((h,i)=><div key={i} className="flex-1 rounded-t bg-[#D4AF37]" style={{height:`${h}%`}}/>)}</div><div className="mt-3 flex gap-2"><input value={amount} onChange={e=>setAmount(e.target.value)} aria-label="Amount in pounds" className="min-w-0 flex-1 rounded-lg border border-white/20 bg-black/30 px-3 py-2 font-bold"/><button onClick={()=>{setUsed(u=>Math.min(7,u+0.2));setNotice(`BUY order placed — £${amount}. Guardian checks passed.`);}} className="flex-1 rounded-lg bg-[#22C55E] py-2 text-xs font-black text-black">BUY</button><button onClick={()=>setNotice(`SELL order placed — £${amount}.`)} className="flex-1 rounded-lg bg-[#EF4444] py-2 text-xs font-black">SELL</button></div><div className="mt-3"><div className="flex justify-between text-[11px] font-black"><span>£7 / DAY CAP</span><span>£{used.toFixed(2)} / £7 • £{(7-used).toFixed(2)} LEFT</span></div><div className="mt-1 h-3 overflow-hidden rounded-full bg-black/40"><div className="h-full bg-[var(--gold)]" style={{width:`${used/7*100}%`}}/></div></div></div><div className="rounded-xl border border-white/10 bg-black/25 p-3"><p className="text-xs font-black tracking-widest">GATE 5 CHECKLIST</p><ul className="mt-2 space-y-1 text-xs">{['Assessment GO','Finance £50','Journey Wed','Guardian Protected','Discipline 85'].map(x=><li key={x}>✓ {x}</li>)}</ul></div></div>}
     {tab==='GUARDIAN' && <div className="mt-4 rounded-xl border border-[#22C55E]/40 bg-[#071A10] p-4"><Shield className="text-[#22C55E]"/><h3 className="mt-2 text-lg font-black">GUARDIAN TAP-OUT SHIELD</h3><p className="mt-1 text-sm text-[#C6CFDF]">Drawdown 4.2% of 15%. Protected vault: £10. Thresholds 8 / 15 / 25. If Guardian trips, every bot pauses and the floater turns red.</p><button onClick={kill} className="mt-3 rounded bg-[#EF4444] px-4 py-2 text-xs font-black">TRIGGER GUARDIAN TAP-OUT</button></div>}
     {tab==='SIGNALS' && <div className="mt-4 space-y-2">{[['WHALE','Large wallet moved 42 ETH','HIGH'],['MOMENTUM','SOL strength building','MEDIUM'],['DISCIPLINE','No tilt detected','LOW']].map(([a,b,c])=><div key={a} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-3 text-sm"><span className="font-black">{a}</span><span className="min-w-0 flex-1 truncate text-[#9AA7BF]">{b}</span><b className="text-[var(--gold)]">{c}</b></div>)}</div>}
    </div>}
   </section>
   )}

   <div className={`grid gap-3 transition-[margin] duration-200 ${docked && !collapsed?'lg:mr-[490px]':''} ${collapsed?'lg:mr-14':''}`}>
    <section className="mt-3 min-w-0 rounded-2xl border border-white/10 bg-[#0D213F] p-4"><div className="flex min-w-0 flex-wrap items-center justify-between gap-2"><h2 className="min-w-0 flex-1 text-sm font-black leading-snug tracking-widest [overflow-wrap:anywhere]">BOT MONITOR PANEL — ALL ACTIVE BOTS</h2><button onClick={()=>setShowAll(!showAll)} className="shrink-0 text-[11px] font-black text-[var(--gold)]">{showAll?'SHOW LESS':'SHOW ALL BOTS'}</button></div><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[820px] text-left text-xs"><thead className="text-[10px] tracking-widest text-[#9AA7BF]"><tr><th className="p-2">NAME</th><th className="p-2">STATUS</th><th className="p-2">LAST ACTION</th><th className="p-2">NEXT CRON</th><th className="p-2">PnL</th><th className="p-2">FIRED</th><th className="p-2">KILL</th></tr></thead><tbody>{bots.map(b=><tr key={b.id} className="border-t border-white/10"><td className="p-2 font-black [overflow-wrap:anywhere]">{b.name}</td><td className="p-2"><span className="rounded-full bg-white/10 px-2 py-1 text-[10px] font-black">{b.status}</span></td><td className="max-w-[220px] p-2 text-[#9AA7BF] [overflow-wrap:anywhere]">{b.last}</td><td className="p-2">{b.next}</td><td className="p-2 font-black text-[#22C55E]">{b.pnl}</td><td className="p-2 font-black">{b.fired}</td><td className="p-2"><button onClick={()=>setBots(prev=>prev.map(x=>x.id===b.id?{...x,status:'PAUSED'}:x))} className="rounded bg-red-600 px-2 py-1 text-[10px] font-black">KILL</button></td></tr>)}</tbody></table></div></section>
    <section className="grid gap-3 lg:grid-cols-[1.2fr_.8fr]"><div className="rounded-2xl border border-white/10 bg-[#0D213F] p-4"><h2 className="flex items-center gap-2 text-sm font-black tracking-widest"><Activity size={16} className="text-[var(--gold)]"/> ACTIVITY FEED</h2><ul className="mt-3 space-y-2 text-xs">{feed.slice(0,showAll?12:6).map((f,i)=><li key={i} className="rounded-lg bg-black/25 px-3 py-2 [overflow-wrap:anywhere]">{f}</li>)}</ul></div><div className="rounded-2xl border border-white/10 bg-[#0D213F] p-4"><h2 className="flex items-center gap-2 text-sm font-black tracking-widest"><Coins size={16} className="text-[var(--gold)]"/> ORDER BOOK + RECENT TRADES</h2><div className="mt-3 grid grid-cols-2 gap-2 text-xs"><div className="space-y-1">{[['SELL','£97,520','0.012'],['SELL','£97,498','0.031'],['SELL','£97,482','0.008']].map(([a,b,c])=><p key={b} className="flex justify-between rounded bg-red-500/10 px-2 py-1"><span>{a}</span><b>{b}</b><span>{c}</span></p>)}</div><div className="space-y-1">{[['BUY','£97,455','0.021'],['BUY','£97,431','0.014'],['BUY','£97,410','0.042']].map(([a,b,c])=><p key={b} className="flex justify-between rounded bg-green-500/10 px-2 py-1"><span>{a}</span><b>{b}</b><span>{c}</span></p>)}</div></div><p className="mt-3 text-xs text-[#9AA7BF]">Recent: BTC/USDT filled • ETH/USDT filled • SOL/USDT queued.</p></div></section>
   </div>

   <section className="mt-4 rounded-2xl border border-white/10 bg-[#0D213F] p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-black tracking-widest">DOWNLOAD STATION</h2><p className="mt-1 text-xs text-[#9AA7BF]">Export this station build for your production workflow.</p></div><div className="flex flex-wrap gap-2">{['Station HTML','React Component','Next.js Page'].map(x=><button key={x} onClick={()=>download(x)} className="flex items-center gap-2 rounded-lg bg-[var(--gold)] px-3 py-2 text-[11px] font-black text-[#0A1931]"><Download size={14}/> DOWNLOAD {x.toUpperCase()}</button>)}</div></div></section>
   <section className="mt-3 rounded-2xl border border-white/10 bg-[#0D213F] p-4"><h2 className="text-sm font-black tracking-widest">PRODUCTION CHECKLIST — OVERALL 88</h2><div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">{[['FOUNDATION',100],['MARKETING',95],['ONBOARDING',100],['JOURNEY',100],['SIMULATOR',100],['EXECUTION',92],['GUARDIAN',92],['EYES',90],['LEGACY',88],['VPS',25]].map(([a,b])=><div key={a as string} className="rounded-lg bg-black/25 p-3"><div className="flex justify-between text-[11px] font-black"><span>{a}</span><span className="text-[var(--gold)]">{b}%</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-[var(--gold)]" style={{width:`${b}%`}}/></div></div>)}</div><p className="mt-3 text-xs font-bold text-[#9AA7BF]">Phase 0–7 • Live Deploy • Open 2 APIs • First Test</p></section>
  </div>
  {playing && <div className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full border border-[var(--gold)] bg-[#0A1931] px-4 py-2 text-xs font-black shadow-2xl"><span className="live-dot h-2 w-2 rounded-full bg-[#22C55E]"/><span className="whitespace-nowrap">PLAYING: {playing}</span><button onClick={()=>setPlaying('')} aria-label="Dismiss playing bot"><X size={15}/></button></div>}
  <footer className="border-t border-[var(--line)] px-4 py-5 text-center text-[11px] font-bold tracking-wide text-[#9AA7BF]"><p><span className="text-[var(--gold)]">NAVY IS THE VAULT. GOLD IS THE KEY.</span> • TradeFlow OS Trading Interface Station • Floater like DJ20 FLOARTER • 88 Overall • Flow as One</p></footer>
 </div>;
}
