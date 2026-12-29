/* 主逻辑：列表渲染、分层/探针 tab、排序、搜索、当日概览；点击标的 → 新标签页打开 detail.html */
import {fmt,cls,sgn,bandCls,fetchJSON} from './util.js';
import * as EM from './emotion.js';
import {orderedList} from './list.js';

const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const LAYER_NAME={A:'A · 可用',B:'B · 观察',C:'C · 不做',恢复观察:'恢复观察',掉出预筛:'掉出预筛','4分回榜':'4分回榜'};
const LAYER_TIP={A:'四条准入全过：5分 / 回撤<30% / 周转≥2× / 距高<15%',B:'5分但准入未全过，或成立但缺第二日读数；连续两日成立才升A',C:'回撤>30% 一律留C，不因单日反弹或涨停升级',恢复观察:'结束判定被推翻，只核周转能否回2×，不升不降',掉出预筛:'上期在池、本期未过门槛，只留读数不参与分层','4分回榜':'重回预筛但未进5分，不参与分层'};
const PROBE_TIP='v5-noqx 启动探针 · 45日窗 · 严格T+5 · 固定只显示信号日在最近一个月内的标的。命中＝「从静默转放量」的形态候选，证据弱于五条打分，不表示可买、不是量化主控标的。⚠️「⚪已过参与窗口」仅作复盘。点标的在新页看日线，可切月线。';
const FOUR_TIP='4 分票＝五条打分缺一条，是「差一条就够」的观察池，不是可买名单：不分层、不进 A/B/C 池、不与 5 分合并计数。🆕首达按今天之前最近一期扫描产物比对；「缺」列编号＝①成交额放大<6× ②筹码周转<3次 ③振幅<1.7× ④主升段不在第1/2段 ⑤上影≥下影不成立。首达 4 分≠首达 5 分，不按 5 分的收益结论外推。∩探针＝该票同时在 t_45 探针 T 表；两者共用同一根启动 K 线，是同源标注、不是两个独立证据的互相确认。';
const MISS_NAME={'①':'①放大','②':'②周转','③':'③振幅','④':'④主升段','⑤':'⑤上影'};
const COLS={pool:[{k:'layer',t:'层',f:0},{k:'name',t:'标的',f:0},{k:'first5',t:'进5分',f:0},{k:'chg',t:'涨跌',f:1},{k:'turn',t:'换手',f:1},{k:'thr',t:'÷阈值',f:1},{k:'dist_high',t:'距高',f:1},{k:'drawdown',t:'回撤',f:1},{k:'amt',t:'额',f:1}],four:[{k:'fresh',t:'首达',f:0},{k:'name',t:'标的',f:0},{k:'miss',t:'缺',f:0},{k:'win_gain',t:'窗口涨幅',f:1},{k:'mult',t:'放大',f:1},{k:'rounds',t:'周转',f:1},{k:'amp_mult',t:'振幅',f:1},{k:'turn',t:'换手',f:1},{k:'drawdown',t:'回撤',f:1}],probe:[{k:'dist',t:'距今',f:0},{k:'name',t:'标的',f:0},{k:'date',t:'信号日',f:0},{k:'chg',t:'涨幅',f:1},{k:'mult',t:'放大',f:1},{k:'turn',t:'换手',f:1},{k:'band',t:'窗口',f:0},{k:'state',t:'状态',f:0}]};
const ORDER=['A','B','C','恢复观察','掉出预筛','4分回榜'];
/* 标签栏按操作动线分组（2026-12-10）：看盘情绪 ｜ 选票主池 ｜ 备选(4分/探针) ｜ 次级状态(折叠) ｜ 阅读文档(折叠) */
const SUB_STATES=['恢复观察','掉出预筛','4分回榜'];
const LSHORT={A:'A',B:'B',C:'C','恢复观察':'恢复','掉出预筛':'掉出','4分回榜':'回榜'};
const DOC_NAME={article:'复盘文章',think:'think',learn:'学习文章'};
/* 折叠组按钮的文字/高亮随当前视图同步：概览条点击、菜单项点击都走这里 */
function syncSubLabel(layer){
  const sg=document.getElementById('subGroup');if(!sg)return;
  const isSub=SUB_STATES.includes(layer);
  const n=SUB_STATES.reduce((s,l)=>s+(M.stocks||[]).filter(x=>x.layer===l).length,0);
  sg.classList.toggle('on',isSub);
  sg.innerHTML=(isSub?'状态 · '+(LSHORT[layer]||layer):'状态')+' <span class="n">'+n+'</span> <span class="caret">▾</span>';
}
function syncDocLabel(v){
  const dg=document.getElementById('docGroup');if(!dg)return;
  const isDoc=['article','think','learn'].includes(v);
  dg.classList.toggle('on',isDoc);
  dg.innerHTML=(isDoc?'文档 · '+(DOC_NAME[v]||''):'文档')+' <span class="caret">▾</span>';
}

let M=null,view='pool',curLayer='__all',probeFilter='all',sortKey=null,sortDir=1,query='';
let SNAP=null,ovMode=(new URLSearchParams(location.search)).get('ov')==='hist'?'hist':'now'; // SNAP=历史快照；ovMode=右栏 概览/迁移

/* ── URL 状态同步（2026-12-15）─────────────────────────────────
   以前只有 detail.html 写 URL，主看板点 tab／进文章不改 URL → F5 刷新回默认池页。
   现在每次切视图／进文章／返回列表都 replaceState 写回 query，刷新停在当前页：
     ?v=system&file=2026-12-15-体系复盘.md ｜ ?v=learn&doc=xxx ｜ ?v=qmrev&date=YYYY-MM-DD
     ｜ ?v=article|theory|think|pool2|four|probe|emotion
   用 replaceState（不新增历史条目，浏览器返回键行为不变）；其余参数（sharecode 等）原样保留。 */
function syncUrl(){
  const q=new URLSearchParams(location.search);
  const v=(typeof view==='string'&&view)?view:'pool';
  if(v==='pool')q.delete('v');else q.set('v',v);
  if(v==='system'&&SYS.cur)q.set('file',SYS.cur);else q.delete('file');
  if(v==='learn'&&LEARN.cur)q.set('doc',String(LEARN.cur).replace(/\.md$/,''));else q.delete('doc');
  if(v==='qmrev'&&QMREV.cur)q.set('date',QMREV.cur);
  else if(v==='formal'&&FORMAL.cur){q.set('date',FORMAL.cur);if(FORMAL.audit)q.set('audit','1');else q.delete('audit');}
  else {q.delete('date');q.delete('audit');}
  const s=q.toString();
  history.replaceState(history.state,'',location.pathname+(s?'?'+s:'')+location.hash);
}

function ctx(){return {view,layer:curLayer,probeFilter,sortKey,sortDir,query};}
function dataset(){return orderedList(M,ctx());}
function cell(x,c){
  const v=x[c.k],isF=String(x.sid||'').startsWith('f_');
  if(c.k==='name'){
    let b=isF?'<span class="badge other">4分</span> ':(x.layer?`<span class="badge ${['A','B','C'].includes(x.layer)?x.layer:'other'}">${x.layer}</span> `:'');
    let sg='';
    if(isF&&x.probeHit){
      sg=(x.probeSignals||[]).map(q=>q.date).filter(Boolean).join('、');
      b+='<span class="chip-probe" title="同时在 t_45 探针 T 表；同一根启动K线，非独立证据">∩探针</span> ';
    }
    const isPr=String(x.sid||'').startsWith('p_');
    const cp=isPr&&x.concept?`<br><span style="color:var(--ink2);font-size:10px;display:block;max-width:230px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(x.concept)}">${esc(x.concept)}</span>`:'';
    return `${b}${x.name}<br><span style="color:var(--ink3);font-size:10px">${x.code}${sg?' · 探针 '+esc(sg):''}</span>${cp}`;
  }
  if(c.k==='fresh')return v?'<span class="chip-new">🆕</span>':'';
  if(c.k==='first5')return v?`<span class="mono">${esc(String(v).slice(5))}</span>`:'—';
  if(c.k==='miss')return v?`<span class="miss-tag" title="${esc(MISS_NAME[v]||v)}">缺 ${esc(v)}</span>`:'—';
  if(c.k==='band')return `<span class="band-tag ${bandCls(v)}">${v||'—'}</span>`;
  if(c.k==='layer'||c.k==='state'||c.k==='date'||c.k==='seg')return v||'—';
  if(typeof v!=='number')return v==null?'—':v;
  if(isF&&c.k==='win_gain')return `<span class="${cls(v)}">${sgn(v,1)}%</span>`;
  if(isF&&c.k==='rounds')return `${fmt(v,2)} 次`;
  if(isF&&c.k==='amp_mult')return `${fmt(v,2)}×`;
  const isPct=['chg','turn','dist_high','drawdown'].includes(c.k);
  return `<span class="${isPct?cls(v):''}">${fmt(v,1)}${isPct?'%':(['thr','mult'].includes(c.k)?'×':'')}</span>`;
}
function renderList(){
  document.getElementById('listHead').innerHTML=COLS[view].map(c=>`<th data-k="${c.k}">${c.t}${sortKey===c.k?(sortDir>0?' ↑':' ↓'):''}</th>`).join('');
  const rows=dataset();
  document.getElementById('listBody').innerHTML=rows.map(x=>{const id=x.sid||x.code;return `<tr data-id="${id}" title="点击进入详情">${COLS[view].map(c=>`<td class="${c.f?'mono':''}">${cell(x,c)}</td>`).join('')}</tr>`;}).join('')||`<tr><td colspan="${COLS[view].length}" style="text-align:center;color:var(--ink3);padding:26px 0">无匹配标的</td></tr>`;
  document.querySelectorAll('#listHead th[data-k]').forEach(th=>th.addEventListener('click',()=>{const k=th.dataset.k;if(sortKey===k)sortDir=-sortDir;else{sortKey=k;sortDir=1;}renderList();}));
  const isP=view==='probe',isF=view==='four',pm=M.probe_meta||{};
  document.getElementById('listMeta').textContent=isP
    ?`${pm.probe_version||'—'} · ${pm.window||''} · ${pm.total||0}/${pm.total_all||0} 只 · 概念 ${((M.probe_concept_meta||{}).covered)||0}/${((M.probe_concept_meta||{}).probe_codes)||0}${query?' · 搜到 '+rows.length:''}`
    :isF
    ?`${rows.length} 只 4 分 · 首达 ${(M.four||[]).filter(x=>x.fresh).length} 只 · 复盘日 ${M.date}${query?' · 已筛选':''}`
    :`${rows.length} 只 · 复盘日 ${M.date}${query?' · 已筛选':''}`;
}
function setupView(){
  const isP=view==='probe',isF=view==='four',pm=M.probe_meta||{};
  const fs=document.getElementById('filters');
  const f=isP?[['all','全部'],['fresh','🆕新命中'],['green','🟢当期窗口'],['back','⚪仅回溯']]
    :isF?[['all','全部'],['fresh','🆕首达'],['probehit','∩探针重合'],['miss①','缺①放大'],['miss②','缺②周转'],['miss③','缺③振幅'],['miss④','缺④主升段'],['miss⑤','缺⑤上影']]
    :[['all','全部']];
  fs.innerHTML=f.map(x=>`<button class="pf ${x[0]===probeFilter?'on':''}" data-f="${x[0]}">${x[1]}</button>`).join('');
  fs.querySelectorAll('.pf').forEach(b=>b.addEventListener('click',()=>{fs.querySelectorAll('.pf').forEach(z=>z.classList.remove('on'));b.classList.add('on');probeFilter=b.dataset.f;renderList();}));
  document.getElementById('listTitle').textContent=isP?'t_45 探针 · T 表':(isF?'4 分速览 · 差一条到 5 分':(curLayer==='__all'?'A/B/C 全池':LAYER_NAME[curLayer]||curLayer));
  document.getElementById('tip').textContent=isP?PROBE_TIP:(isF?FOUR_TIP:(curLayer==='__all'?'A/B/C 全池（按分层排序）':(LAYER_TIP[curLayer]||'')));
}
function renderOverview(counts){
  const max=Math.max(1,...ORDER.map(l=>counts[l]));
  let h='<div class="ov-sec"><div class="ov-h">分层分布 · 点击切换</div>';
  ORDER.filter(l=>counts[l]).forEach(l=>{
    const pct=Math.round(counts[l]/M.stocks.length*100);
    h+=`<button class="ov-row" data-l="${l}"><span class="ov-lab">${LAYER_NAME[l]}</span><span class="ov-bar"><i style="width:${(counts[l]/max*100).toFixed(1)}%"></i></span><span class="ov-num">${counts[l]} <em>${pct}%</em></span></button>`;
  });
  h+='</div><div class="ov-sec"><div class="ov-h">分层口径</div>';
  ORDER.filter(l=>counts[l]).forEach(l=>{h+=`<div class="ov-def"><b>${LAYER_NAME[l]}</b><span>${LAYER_TIP[l]}</span></div>`;});
  h+=`</div><div class="ov-sec"><div class="ov-h">探针</div><div class="ov-def"><span>命中 ${(M.probe||[]).length} 只 · 命中≠可买，完整口径见列表上方说明</span></div></div>`;
  const f4=M.four||[];
  if(f4.length){
    const mc={};f4.forEach(s=>{const k=s.miss||'—';mc[k]=(mc[k]||0)+1;});
    const maxM=Math.max(1,...Object.values(mc));
    h+='<div class="ov-sec"><div class="ov-h">4 分速览 · 缺哪条（点击筛选）</div>';
    Object.entries(mc).sort((a,b)=>b[1]-a[1]).forEach(([k,n])=>{
      h+=`<button class="ov-row" data-miss="${esc(k)}"><span class="ov-lab">${esc(MISS_NAME[k]||k)}</span><span class="ov-bar"><i style="width:${(n/maxM*100).toFixed(1)}%"></i></span><span class="ov-num">${n} <em>${Math.round(n/f4.length*100)}%</em></span></button>`;
    });
    h+=`<div class="ov-def"><span>🆕 首达 ${f4.filter(x=>x.fresh).length} 只 · 4 分≠可买，不进 A/B/C 池</span></div></div>`;
  }
  h+='<div class="ov-hint">点击左侧任一标的，在新标签页打开 K 线详情。日线／月线 · MA5/10/20/60/120/250 · 拖拽平移＋滚轮缩放</div>';
  const ov=document.getElementById('overview');ov.innerHTML=h;
  ov.querySelectorAll('[data-miss]').forEach(b=>b.addEventListener('click',()=>{
    view='four';probeFilter='miss'+b.dataset.miss;sortKey=null;sortDir=1;
    document.querySelectorAll('#tabs .tab,#tabs .dm-item').forEach(t=>t.classList.toggle('on',t.dataset.v==='four'));
    setupView();renderList();
  }));
  ov.querySelectorAll('[data-l]').forEach(b=>b.addEventListener('click',()=>{
    view='pool';curLayer=b.dataset.l;sortKey=null;sortDir=1;
    document.querySelectorAll('#tabs .tab,#tabs .dm-item').forEach(t=>t.classList.toggle('on',t.dataset.v==='pool'&&t.dataset.l===b.dataset.l));
    {const g=document.getElementById('qmG');if(g){g.classList.add('on');
      g.innerHTML='量化 · '+(LSHORT[b.dataset.l]||LAYER_NAME[b.dataset.l]||b.dataset.l)+' <span class="caret">▾</span>';}}
    setupView();renderList();
  }));
}
/* 迁移视图：8 个真实快照日的探针 A 率轨迹 + 分层边界说明（历史分层无快照，不编造） */
function renderHistory(){
  const ov=document.getElementById('overview');
  if(!SNAP||!SNAP.snapshots||!SNAP.snapshots.length){ov.innerHTML='<div class="tl-empty">历史快照数据不可用（snapshots.json 未生成）。</div>';return;}
  const snaps=SNAP.snapshots.slice(-10); // 最多显示最近 10 日
  let h='<div class="mig-legend"><span><i style="background:var(--up)"></i>在池已验占比＝当日在池已验 / 当日在池总数（剔除不在分母）</span></div>';
  h+='<div class="mig-h">探针 T+5 验证进度 · 真实历史快照</div>';
  snaps.forEach(s=>{
    const p=s.probe||{},rate=p.a_rate==null?'—':fmt(p.a_rate,1)+'%';
    const aPct=p.total?Math.max(0,Math.min(100,(p.a||0)/p.total*100)).toFixed(1):'0';
    h+=`<div class="mig-row"><span class="mig-date">${esc(s.date.slice(5))}</span>`;
    h+=`<span class="mig-bar" title="在池 A ${p.a||0} / ${p.total||0}（不含 C）"><i style="width:${aPct}%"></i></span>`;
    const b=s.backfill||{}, passed=b.upgraded||0, matured=b.matured||0;
    const batch=b.comparable&&matured?`${passed}/${matured}＝${fmt(b.rate,1)}%`:'口径待核';
    h+=`<span class="mig-rate">在池已验 ${p.a||0}/${p.total||0}＝${rate}</span>`;
    h+=`<span class="mig-ab">本批到期通过 ${batch}</span></div>`;
  });
  const last=snaps[snaps.length-1],ly=last.layers||{};
  const layerTxt=ORDER.filter(l=>ly[l]).map(l=>`${l} ${ly[l]}`).join(' · ')||'无';
  h+=`<div class="mig-note"><b>口径边界</b>　柱长＝在池已验占比；其分母不含 C，仅描述留池构成。「本批到期通过率」＝上期 B 中本次到期升 A /（升 A＋转 C），未到期不算；两者都不是策略收益胜率。历史快照的旧回填若使用第 5 天单点而非 T+1～T+5 收盘路径，则标「口径待核」。窗口跨日滚动，不直接相减当新增。<br><b>分层迁移</b>　A/B/C 分层池仅复盘当日（${esc(last.date)}）有快照：${esc(layerTxt)}。历史各日无分层存档，故不画 A↔B↔C 迁移曲线——不编数据。单票状态轨迹见探针详情。</div>`;
  const changes=M.validation_changes||[];
  if(changes.length){
    h+='<div class="mig-h" style="margin-top:18px">昨日判断 → 今日结果 → 条件验证（来源：当期复盘原文）</div>';
    h+='<div class="change-head">昨日判断</div>';
    changes.forEach(c=>{h+=`<div class="change-row"><b>${esc(c.before)}</b><span>${esc(c.result)}</span><strong>${esc(c.verdict)}</strong></div>`;});
  }
  ov.innerHTML=h;
}
function setOvMode(mode){
  ovMode=mode;
  document.querySelectorAll('.ov-sw button').forEach(b=>b.classList.toggle('on',b.dataset.ov===mode));
  if(mode==='hist')renderHistory();
  else{const counts={};ORDER.forEach(l=>counts[l]=M.stocks.filter(s=>s.layer===l).length);renderOverview(counts);}
}
function boot(){
  document.getElementById('subline').textContent='复盘日 '+M.date+' · CNEquity 本地湖（'+M.lake_coverage+'）· 生成 '+M.generated_at;
  const pm=M.probe_meta||{};
  document.getElementById('footer').innerHTML=`<b>口径</b>　日线：${M.caliber.daily}<br>　　　　月线：${M.caliber.monthly}<br>　　　　指标：${M.caliber.indicators}<br><b>4 分</b>　五条打分缺一条的观察池（${(M.four||[]).length} 只，首达 ${(M.four||[]).filter(x=>x.fresh).length} 只），不分层、不进 A/B/C 池、不与 5 分合并计数；「缺」列见 4 分速览 tab 说明。<br><b>探针</b>　${pm.file||'缺'}，固定筛选 ${pm.window||'—'}（全窗 ${pm.total_all||0} → ${pm.total||0} 只），与 A/B/C 池不合并计数。命中≠可买。<br><b>边界</b>　主观分层，不构成建议。静态快照，复盘后须重跑并发布。`;
  const counts={};ORDER.forEach(l=>counts[l]=M.stocks.filter(s=>s.layer===l).length);
  // 标签栏：四个一级入口 + 二级下拉（2026-12-11 用户要求「标签太多，做二级」）
  //   情绪（单）｜ 体系 ▾（体系复盘/候选池）｜ 量化 ▾（全部/A/B/C/4分/探针/状态）｜ 文档 ▾（复盘/think/学习）
  const grp=t=>`<span class="tab-grp">${t}</span>`;
  const subItems=SUB_STATES.filter(l=>counts[l]);
  const menu=(id,label,items)=>
    `<span class="doc-anchor"><div class="tab docgroup" id="${id}G" data-menu="${id}M" data-base="${label}">${label} <span class="caret">▾</span></div>`
    +`<div class="doc-menu hide" id="${id}M">`
    +items.map(it=>it.sep?'<div class="dm-sep"></div>'
      :`<div class="dm-item" data-v="${it.v}"${it.l?` data-l="${it.l}"`:''}>${it.text}${it.n!=null?` <span class="n">${it.n}</span>`:''}</div>`).join('')
    +`</div></span>`;

  let th=grp('情绪')+`<div class="tab emo" data-v="emotion" title="短线侠情绪：日线 + 当日分时">情绪</div>`;
  th+=`<div class="tab anom" data-v="anomaly" title="韭研公社 AI 实时异动：当日异动票日线与详情">韭研异动</div>`;
  th+=`<span class="tab-sep"></span>`;
  th+=menu('sys','体系',[
    {v:'system',text:'体系复盘'},
    {v:'formal',text:'正式复盘'},
    {v:'pool2',text:'候选池'},
  ]);
  th+=`<span class="tab-sep"></span>`;
  th+=menu('qm','量化',[
    {v:'pool',l:'__all',text:'全部',n:M.stocks.length},
    ...['A','B','C'].filter(l=>counts[l]).map(l=>({v:'pool',l,text:LSHORT[l]||l,n:counts[l]})),
    {sep:true},
    {v:'four',text:'4分',n:(M.four||[]).length},
    {v:'probe',text:'探针',n:(M.probe||[]).length},
    {sep:true},
    {v:'qmrev',text:'复盘历史',n:''},
    ...(subItems.length?[{sep:true},...subItems.map(l=>({v:'pool',l,text:LAYER_NAME[l],n:counts[l]}))]:[]),
  ]);
  th+=`<span class="tab-sep"></span>`;
  th+=menu('doc','文档',[
    {v:'article',text:'复盘文章'},
    {v:'theory',text:'理论体系 · 49 章'},
    {v:'think',text:'think'},
    {v:'learn',text:'学习文章'},
  ]);
  const tabs=document.getElementById('tabs');tabs.innerHTML=th;
  {const g=document.getElementById('qmG');if(g){g.classList.add('on');
   g.innerHTML='量化 · 全部 <span class="caret">▾</span>';}}
  const closeMenus=()=>tabs.querySelectorAll('.doc-menu').forEach(m=>m.classList.add('hide'));
  const resetGroups=()=>tabs.querySelectorAll('.docgroup').forEach(g=>{
    g.classList.remove('on');g.innerHTML=g.dataset.base+' <span class="caret">▾</span>';
  });
  document.addEventListener('click',e=>{if(!e.target.closest('#tabs'))closeMenus();});
  tabs.addEventListener('click',e=>{
    const g=e.target.closest('.docgroup');
    if(g){
      const m=document.getElementById(g.dataset.menu);
      const wasOpen=m&&!m.classList.contains('hide');
      closeMenus(); if(m&&!wasOpen)m.classList.remove('hide');
      return;
    }
    const t=e.target.closest('.tab,.dm-item');if(!t)return;
    closeMenus();
    tabs.querySelectorAll('.tab,.dm-item').forEach(x=>x.classList.remove('on'));t.classList.add('on');
    // 二级项：一级标签显示「组名 · 项名」
    if(t.classList.contains('dm-item')){
      resetGroups();
      const gEl=t.closest('.doc-anchor')?.querySelector('.docgroup');
      if(gEl){
        gEl.classList.add('on');
        gEl.innerHTML=gEl.dataset.base+' · '+t.textContent.replace(/\s*\d+\s*$/,'').trim()+' <span class="caret">▾</span>';
      }
    }
    view=t.dataset.v;
    if(view==='anomaly'){
      const q0=new URLSearchParams(location.search),aq=new URLSearchParams();
      if(M&&M.date)aq.set('date',M.date);
      const code=q0.get('code');
      if(code)aq.set('code',code);
      ['f','tag','q','sort','sharecode'].forEach(k=>{const v=q0.get(k);if(v)aq.set(k,v);});
      location.href=(code?'./anomaly-detail.html':'./anomaly.html')+(aq.toString()?'?'+aq.toString():'');return;
    }
    const isEmo=view==='emotion';
    curLayer=t.dataset.l||'__all';sortKey=null;sortDir=1;
    syncUrl();
    const art=document.getElementById('articleWrap'),lay=document.querySelector('.layout');
    const emo=document.getElementById('emotionWrap');
    if(view==='system'){
      lay.classList.add('hide'); art.classList.remove('hide'); emo.classList.add('hide');
      document.getElementById('tip').textContent='体系：九层决策链 + 每日体系复盘 + 理论体系长文（来自 finance/复盘/体系 与 finance/文章）';
      showSystem(); return;
    }
    if(view==='formal'){
      lay.classList.add('hide'); art.classList.remove('hide'); emo.classList.add('hide');
      document.getElementById('tip').textContent='正式复盘：研究阅读版 + 证据审计版（来自 a-share-research-engine/review-runs，按交易日保存历史）';
      showFormal(); return;
    }
    if(view==='pool2'){
      lay.classList.add('hide'); art.classList.remove('hide'); emo.classList.add('hide');
      document.getElementById('tip').textContent='体系候选池：接力池（≥2 板）+ 首板竞争池 + 状态迁移；S1 先锋/S2 竞争/S3 核心候选/S4 确认/S5 衰减';
      showPool2(); return;
    }
    if(view==='qmrev'){
      lay.classList.add('hide'); art.classList.remove('hide'); emo.classList.add('hide');
      document.getElementById('tip').textContent='量化复盘历史：按交易日归档的每一期复盘原文（来自 finance/复盘/量化，每次建站自动同步），点日期读全文';
      showQmRev(); return;
    }
    if(view==='article'||view==='theory'||view==='think'||view==='learn'){
      lay.classList.add('hide'); art.classList.remove('hide'); emo.classList.add('hide'); showDoc(view);
      document.getElementById('tip').textContent = view==='learn'
        ? '学习文章：来自 finance/文章，每次重建看板自动同步最新内容；点标题阅读，支持按分类筛选。'
        : (view==='think' ? 'think 随手记（原样保留换行）'
          : (view==='theory' ? '理论体系全文（49 章，来自 finance/文章/学习-2026-12-10-A股短线交易理论体系.md）'
            : '最新一期量化标的复盘 MD'));
      return;
    }
    if(isEmo){
      lay.classList.add('hide'); art.classList.add('hide'); emo.classList.remove('hide');
      document.getElementById('tip').textContent='短线侠情绪：日线全字段 + 当日逐分钟 QX（叠加上一交易日）';
      EM.mount().catch(e=>{emo.innerHTML='<div class="loading">情绪数据载入失败：'+e.message+'　请刷新重试。</div>';});
      return;
    }
    lay.classList.remove('hide'); art.classList.add('hide'); emo.classList.add('hide');
    setupView();renderList();
  });
  const qi=document.getElementById('q');
  qi.addEventListener('input',()=>{query=qi.value;renderList();});
  // URL 参数直进视图（?v=article / think / learn / four / probe），便于分享与测试
  const qp=new URLSearchParams(location.search),dv=qp.get('v');
  if(dv==='learn'&&qp.get('doc')){const d=qp.get('doc');LEARN.cur=d.endsWith('.md')?d:d+'.md';} // ?v=learn&doc=L012 直进某篇
  if(dv==='qmrev'&&/^\d{4}-\d{2}-\d{2}$/.test(qp.get('date')||''))QMREV.cur=qp.get('date'); // ?v=qmrev&date=2026-12-11 直进某期
  if(dv==='system'&&qp.get('file'))SYS.cur=qp.get('file'); // ?v=system&file=2026-12-15-体系复盘.md 直进某篇
  if(dv==='formal'&&/^\d{4}-\d{2}-\d{2}$/.test(qp.get('date')||'')){FORMAL.cur=qp.get('date');FORMAL.audit=qp.get('audit')==='1';} // ?v=formal&date=2026-12-17[&audit=1]
  if(dv==='anomaly'){setTimeout(()=>tabs.querySelector('.tab[data-v="anomaly"]')?.click(),0);return;}
  if(['article','theory','think','learn','qmrev','system','formal','pool2','four','probe','emotion'].includes(dv)){
    const dt=tabs.querySelector(`.tab[data-v="${dv}"],.dm-item[data-v="${dv}"]`); if(dt) setTimeout(()=>dt.click(),0);
  }
  document.getElementById('listBody').addEventListener('click',e=>{
    const tr=e.target.closest('tr[data-id]');if(!tr)return;
    const c=ctx();
    const q=new URLSearchParams({sid:tr.dataset.id,v:c.view,l:c.layer,f:c.probeFilter,sk:c.sortKey||'',sd:String(c.sortDir)});
    if(c.query)q.set('q',c.query);
    // 透传 sharecode（WorkBuddy 发布站需要；Cloudflare 上为空）
    const sc=new URLSearchParams(location.search).get('sharecode');
    if(sc)q.set('sharecode',sc);
    window.open('./detail.html?'+q.toString(),'_blank','noopener');
  });
  document.getElementById('ovMeta').textContent=M.date;
  renderOverview(counts);
  setupView();renderList();
  // 右栏 概览/迁移 切换
  const osw=document.querySelector('.ov-sw');
  if(osw){
    osw.querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.dataset.ov===ovMode));
    osw.addEventListener('click',e=>{const b=e.target.closest('button[data-ov]');if(b)setOvMode(b.dataset.ov);});
  }
  // 迁移数据并行加载；若用户已切到迁移页则渲染之
  fetchJSON('./snapshots.json',d=>!!(d&&d.snapshots)).then(d=>{
    SNAP=d;if(ovMode==='hist')renderHistory();
  }).catch(()=>{});
}
fetchJSON('./meta.json',d=>!!(d&&d.stocks&&d.shards)).then(d=>{M=d;boot();}).catch(e=>{document.getElementById('subline').textContent='数据载入失败：'+e.message+'　请刷新页面重试。';});

/* ── Markdown + LaTeX 渲染（2026-12-10）────────────────────────
   marked 会把 \[ \( 的反斜杠当转义吃掉，导致公式变成 [xxx] 文本。
   做法：渲染前把 \(...\) / \[...\] 抽成占位符 → marked.parse → KaTeX 回填。
   KaTeX 未加载时降级为原样展示定界符文本，不抛错。 */
function mdRender(text){
  const stash=[];
  const hold=(body,display)=>'@@KATEX'+(stash.push({body,display})-1)+'@@';
  let t=text;
  // 块级公式 \[ ... \]（优先，避免被行内规则截断）
  t=t.replace(/\\\[([\s\S]*?)\\\]/g,(_m,b)=>hold(b,true));
  // 行内公式 \( ... \)
  t=t.replace(/\\\(([\s\S]*?)\\\)/g,(_m,b)=>hold(b,false));
  let html=window.marked.parse(t);
  const kx=window.katex;
  html=html.replace(/@@KATEX(\d+)@@/g,(_m,idx)=>{
    const s=stash[+idx];
    if(!s)return _m;
    if(!kx)return (s.display?'\\[':'\\(')+s.body+(s.display?'\\]':'\\)');
    try{return kx.renderToString(s.body,{displayMode:s.display,throwOnError:false,strict:'ignore'});}
    catch(e){return (s.display?'\\[':'\\(')+s.body+(s.display?'\\]':'\\)');}
  });
  return html;
}

/* ── 文档 tab：复盘文章 / think（2026-11-25）────────────────
   构建时 qm_webgen.py 把当日复盘 MD → articles/latest.md、
   finance/think → articles/think.md。懒加载：首次点 tab 才下载，
   两个 tab 共用同一容器，按 key 缓存，来回切换不重复请求。 */
const DOC={article:{file:'latest.md',md:true},think:{file:'think.md',md:false},
  theory:{file:'system/theory.md',md:true}};
async function showDoc(key){
  if(key==='learn') return showLearn();
  const box=document.getElementById('articleWrap'),cfg=DOC[key];
  if(!box||!cfg) return;
  if(box.dataset.loaded==='1'&&box.dataset.key===key) return;
  const label=key==='think'?'think':(key==='theory'?'理论体系':'文章');
  box.innerHTML='<div class="loading">'+label+'载入中…</div>';
  try{
    const r=await fetch('./articles/'+cfg.file+'?t='+Date.now(),{cache:'no-store'});
    if(!r.ok) throw new Error('HTTP '+r.status);
    const text=await r.text();
    if(cfg.md){
      if(!window.marked) throw new Error('marked 未加载');
      box.innerHTML='<div class="md">'+mdRender(text)+'</div>';
      // 表格外包一层，窄屏可横向滚动
      box.querySelectorAll('table').forEach(t=>{
        if(t.parentElement.classList.contains('md-tw'))return;
        const w=document.createElement('div');w.className='md-tw';
        t.parentNode.insertBefore(w,t);w.appendChild(t);
      });
    }else{
      // think 是原样随手记，不走 markdown（会吃掉换行）：按行渲染，保留缩进，日期行单独成块
      const lines=text.replace(/\r/g,'').split('\n');
      box.innerHTML='<div class="md think-md">'+lines.map(l=>{
        if(/^\s*\d{3,4}\s*$/.test(l)||/^\s*\d{1,2}\.\d{1,2}\b/.test(l))
          return '<div class="think-day">'+esc(l.trim())+'</div>';
        return '<div class="think-line">'+(l?esc(l):'&nbsp;')+'</div>';
      }).join('')+'</div>';
    }
    box.dataset.key=key;box.dataset.loaded='1';
  }catch(e){
    box.innerHTML='<div class="loading">'+label+'载入失败：'+esc(e.message)+'</div>';
  }
}
function showArticle(){return showDoc('article');}

/* ── 候选池 tab（2026-12-11）──────────────────────────────────
   数据：站点根 pool.json（scripts/sr_pool_json.py 生成，读复盘库 candidates/candidate_log）。
   三段：① 摘要 ② 接力池 + 首板池（在池） ③ 按日迁移 + 最近流水。 */
const POOL2={data:null};
async function showPool2(){
  const box=document.getElementById('articleWrap');if(!box)return;
  box.dataset.key='pool2';box.dataset.loaded='1';
  box.innerHTML='<div class="loading">候选池载入中…</div>';
  try{
    if(!POOL2.data){
      const r=await fetch('./pool.json?t='+Date.now(),{cache:'no-store'});
      if(!r.ok)throw new Error('HTTP '+r.status);
      POOL2.data=await r.json();
    }
  }catch(e){box.innerHTML='<div class="loading">候选池载入失败：'+esc(e.message)+'</div>';return;}
  const D=POOL2.data,S=D.summary||{},R=(D.pools&&D.pools['接力'])||[],F=(D.pools&&D.pools['首板'])||[];
  const act=a=>a.filter(x=>x.status==='active');
  const ra=act(R),fa=act(F);
  const badge=s=>'<span class="pc-b pc-'+String(s).toLowerCase()+'">'+esc(s||'-')+'</span>';
  const rowR=x=>'<tr><td>'+esc(x.name)+'</td><td class="mono">'+esc(x.symbol)+'</td><td>'+badge(x.state)+'</td>'
    +'<td class="num">'+(x.board||'—')+'</td><td class="sm">'+esc((x.thesis||'').split('｜').slice(1).join(' · '))+'</td>'
    +'<td class="sm">'+esc(x.entered||'')+'</td></tr>';
  const rowF=x=>'<tr><td>'+esc(x.name)+'</td><td class="mono">'+esc(x.symbol)+'</td><td>'+badge(x.state)+'</td>'
    +'<td class="sm">'+esc(x.thesis||'')+'</td><td class="sm">'+esc(x.entered||'')+'</td></tr>';
  const bd=(D.by_date||[]).slice().reverse().map(b=>
    '<tr><td class="mono">'+esc(b.date)+'</td><td class="num">'+b.new_relay+'</td><td class="num">'+b.new_first+'</td>'
    +'<td class="num">'+b.upgraded+'</td><td class="num pc-up">'+b.promoted+'</td><td class="num pc-dn">'+b.eliminated+'</td></tr>').join('');
  const flow=(D.flow||[]).filter(f=>f.reason!=='建池（首板）'&&f.reason!=='建池（≥2板）').slice(0,60).map(f=>
    '<tr><td class="mono">'+esc(f.date)+'</td><td>'+esc(f.name||f.symbol)+'</td><td>'+esc(f.pool)+'</td>'
    +'<td>'+esc(f.from||'-')+' → '+esc(f.to||'-')+'</td><td class="sm">'+esc(f.reason)+'</td></tr>').join('');
  box.innerHTML='<div class="learn-head"><b>体系候选池</b><span>'+esc(S.date||'')+' · 接力在池 '+ra.length
    +' · 首板在池 '+fa.length+' · 首板晋级率 '+(S.promote_rate==null?'—':S.promote_rate+'%')+'（窗口 '+esc(S.window||'')+'）</span></div>'
    +'<h3 class="pc-h">接力池（≥2 板） · '+ra.length+' 只</h3>'
    +'<div class="md-tw"><table class="lst pc-t"><thead><tr><th>名称</th><th>代码</th><th>状态</th><th>板数</th><th>题材 / 成交额</th><th>入池</th></tr></thead><tbody>'
    +(ra.map(rowR).join('')||'<tr><td colspan="6">无</td></tr>')+'</tbody></table></div>'
    +'<h3 class="pc-h">首板竞争池 · '+fa.length+' 只</h3>'
    +'<div class="md-tw"><table class="lst pc-t"><thead><tr><th>名称</th><th>代码</th><th>状态</th><th>题材 / 成交额</th><th>入池</th></tr></thead><tbody>'
    +(fa.map(rowF).join('')||'<tr><td colspan="5">无</td></tr>')+'</tbody></table></div>'
    +'<h3 class="pc-h">按日迁移</h3>'
    +'<div class="md-tw"><table class="lst pc-t"><thead><tr><th>日期</th><th>新建接力</th><th>新建首板</th><th>S2→S3</th><th>晋级接力</th><th>淘汰</th></tr></thead><tbody>'+bd+'</tbody></table></div>'
    +'<h3 class="pc-h">最近迁移（不含建池）</h3>'
    +'<div class="md-tw"><table class="lst pc-t"><thead><tr><th>日期</th><th>标的</th><th>池</th><th>迁移</th><th>原因</th></tr></thead><tbody>'
    +(flow||'<tr><td colspan="5">无</td></tr>')+'</tbody></table></div>';
}

/* ── 体系 tab（2026-12-11）────────────────────────────────────
   构建时 qm_webgen.py 把 finance/复盘/体系/*.md → articles/system/，
   理论体系长文 → articles/system/theory.md，并生成 index.json。
   列表 = 每日体系复盘（日期倒序）。理论体系全文不在此处，已移到「文档 → 理论体系」。 */
const SYS={idx:null,cur:null};
async function showSystem(){
  const box=document.getElementById('articleWrap');if(!box)return;
  box.dataset.key='system';box.dataset.loaded='1';
  if(!SYS.idx){
    box.innerHTML='<div class="loading">体系数据载入中…</div>';
    try{
      const r=await fetch('./articles/system/index.json?t='+Date.now(),{cache:'no-store'});
      if(!r.ok)throw new Error('HTTP '+r.status);
      SYS.idx=await r.json();
    }catch(e){box.innerHTML='<div class="loading">体系数据载入失败：'+esc(e.message)+'</div>';return;}
  }
  if(SYS.cur) return renderSystemDoc(SYS.cur);
  renderSystemList();
}
function renderSystemList(){
  const box=document.getElementById('articleWrap'),D=SYS.idx||{},items=D.items||[],th=D.theory;
  box.innerHTML='<div class="learn-head"><b>体系复盘</b><span>六维状态 + 临界点 · 共 '+items.length+' 期 · 来自 finance/复盘/体系（理论体系全文见「文档 → 理论体系」）</span></div>'
    +'<div class="learn-list">'+(items.map(x=>
      '<div class="learn-item" data-sys="'+esc(x.file)+'"><div class="li-title">'+esc(x.title)+'</div>'
      +'<div class="li-meta"><span class="li-cat">复盘</span>'+esc(x.date||'—')+' · '+(x.size/1024).toFixed(1)+' KB</div></div>'
    ).join('')||'<div class="loading">暂无体系复盘</div>')+'</div>';
  box.querySelectorAll('[data-sys]').forEach(el=>el.addEventListener('click',()=>renderSystemDoc(el.dataset.sys)));
}
async function renderSystemDoc(file){
  const box=document.getElementById('articleWrap');
  box.innerHTML='<div class="loading">载入中…</div>';
  try{
    const r=await fetch('./articles/system/'+encodeURIComponent(file)+'?t='+Date.now(),{cache:'no-store'});
    if(!r.ok)throw new Error('HTTP '+r.status);
    const text=await r.text();
    if(!window.marked)throw new Error('marked 未加载');
    // 上下期导航（2026-12-15）：与「量化复盘历史」同款；只在「每日体系复盘」之间跳，回测类不参与
    const all=(SYS.idx&&SYS.idx.items)||[];
    const daily=all.filter(x=>/-体系复盘\.md$/.test(x.file||''));
    const i=daily.findIndex(x=>x.file===file);
    const newer=i>0?daily[i-1]:null, older=(i>=0&&i<daily.length-1)?daily[i+1]:null;
    box.innerHTML='<div class="learn-doc"><div class="qmr-bar">'
      +'<button class="learn-back">← 返回体系列表</button>'
      +'<span class="qmr-nav">'
      +(newer?'<button class="learn-back qmr-go" data-sys-go="'+esc(newer.file)+'">← 更新一期 '+esc(newer.date)+'</button>':'')
      +(older?'<button class="learn-back qmr-go" data-sys-go="'+esc(older.file)+'">更早一期 '+esc(older.date)+' →</button>':'')
      +'</span></div>'
      +'<div class="md">'+mdRender(text)+'</div></div>';
    box.querySelectorAll('table').forEach(t=>{if(t.parentElement.classList.contains('md-tw'))return;
      const w=document.createElement('div');w.className='md-tw';t.parentNode.insertBefore(w,t);w.appendChild(t);});
    box.querySelector('.learn-back:not(.qmr-go)').addEventListener('click',()=>{SYS.cur=null;renderSystemList();syncUrl();});
    box.querySelectorAll('.qmr-go').forEach(b=>b.addEventListener('click',()=>renderSystemDoc(b.dataset.sysGo)));
    SYS.cur=file;syncUrl();
  }catch(e){box.innerHTML='<div class="loading">载入失败：'+esc(e.message)+'</div>';}
}

/* ── 正式复盘（2026-12-17 新增）────────────────────────────────
   构建时 qm_webgen.py 把 a-share-research-engine/review-runs/<版本>/<日期>/daily_review.md
   + evidence_audit.md → articles/formal/<date>.md + <date>-audit.md + index.json
   （同日取最高版本，历史按日期倒序保存）。「体系 ▾ → 正式复盘」。 */
const FORMAL={idx:null,cur:null,audit:false};
async function showFormal(){
  const box=document.getElementById('articleWrap');if(!box)return;
  box.dataset.key='formal';box.dataset.loaded='1';
  if(!FORMAL.idx){
    box.innerHTML='<div class="loading">正式复盘数据载入中…</div>';
    try{
      const r=await fetch('./articles/formal/index.json?t='+Date.now(),{cache:'no-store'});
      if(!r.ok)throw new Error('HTTP '+r.status);
      FORMAL.idx=await r.json();
    }catch(e){box.innerHTML='<div class="loading">正式复盘数据载入失败：'+esc(e.message)+'</div>';return;}
  }
  if(FORMAL.cur) return renderFormalDoc(FORMAL.cur,FORMAL.audit);
  renderFormalList();
}
function renderFormalList(){
  const box=document.getElementById('articleWrap'),D=FORMAL.idx||{},items=D.items||[];
  box.innerHTML='<div class="learn-head"><b>正式复盘</b><span>研究阅读版 + 证据审计版 · 共 '+items.length+' 期 · 来自 a-share-research-engine/review-runs（按交易日保存历史，同日取最高版本）</span></div>'
    +'<div class="learn-list">'+(items.map(x=>
      '<div class="learn-item" data-formal="'+esc(x.date)+'"><div class="li-title">'+esc(x.date)+' 正式复盘 <span class="li-cat">'+esc(x.version||'')+'</span></div>'
      +(x.summary?'<div class="li-sum">'+esc(x.summary)+'</div>':'')
      +'<div class="li-meta">'+(x.audit_file?'研究阅读版 + 证据审计版':'研究阅读版')+' · '+(x.size/1024).toFixed(1)+' KB</div></div>'
    ).join('')||'<div class="loading">暂无正式复盘</div>')+'</div>';
  box.querySelectorAll('[data-formal]').forEach(el=>el.addEventListener('click',()=>renderFormalDoc(el.dataset.formal,false)));
}
async function renderFormalDoc(date,audit){
  const box=document.getElementById('articleWrap');
  const all=(FORMAL.idx&&FORMAL.idx.items)||[];
  const rec=all.find(x=>x.date===date);
  const file=audit&&rec&&rec.audit_file?rec.audit_file:(rec?rec.file:(date+(audit?'-audit':''))+'.md');
  box.innerHTML='<div class="loading">正式复盘载入中…</div>';
  try{
    const r=await fetch('./articles/formal/'+encodeURIComponent(file)+'?t='+Date.now(),{cache:'no-store'});
    if(!r.ok)throw new Error('HTTP '+r.status);
    const text=await r.text();
    if(!window.marked)throw new Error('marked 未加载');
    const i=all.findIndex(x=>x.date===date);
    const newer=i>0?all[i-1]:null, older=(i>=0&&i<all.length-1)?all[i+1]:null;
    const hasAudit=!!(rec&&rec.audit_file);
    box.innerHTML='<div class="learn-doc"><div class="qmr-bar">'
      +'<button class="learn-back">← 返回正式复盘列表</button>'
      +'<span class="qmr-nav">'
      +(hasAudit?'<button class="learn-back formal-mode'+(audit?'':' on')+'" data-mode="read">研究阅读版</button>'
                 +'<button class="learn-back formal-mode'+(audit?' on':'')+'" data-mode="audit">证据审计版</button>':'')
      +(newer?'<button class="learn-back qmr-go" data-formal-go="'+esc(newer.date)+'">← 更新一期 '+esc(newer.date)+'</button>':'')
      +(older?'<button class="learn-back qmr-go" data-formal-go="'+esc(older.date)+'">更早一期 '+esc(older.date)+' →</button>':'')
      +'</span></div>'
      +(rec&&rec.question?'<div class="qmr-meta">核心研究问题：'+esc(rec.question)+'</div>':'')
      +'<div class="md">'+mdRender(text)+'</div></div>';
    box.querySelectorAll('table').forEach(t=>{if(t.parentElement.classList.contains('md-tw'))return;
      const w=document.createElement('div');w.className='md-tw';t.parentNode.insertBefore(w,t);w.appendChild(t);});
    box.querySelector('.learn-back:not(.qmr-go):not(.formal-mode)').addEventListener('click',()=>{FORMAL.cur=null;FORMAL.audit=false;renderFormalList();syncUrl();});
    box.querySelectorAll('.qmr-go').forEach(b=>b.addEventListener('click',()=>renderFormalDoc(b.dataset.formalGo,FORMAL.audit)));
    box.querySelectorAll('.formal-mode').forEach(b=>b.addEventListener('click',()=>{FORMAL.audit=b.dataset.mode==='audit';renderFormalDoc(date,FORMAL.audit);}));
    FORMAL.cur=date;FORMAL.audit=!!audit;syncUrl();
    if(location.hash){const el=document.getElementById(decodeURIComponent(location.hash.slice(1)));if(el)setTimeout(()=>el.scrollIntoView(),0);}
  }catch(e){box.innerHTML='<div class="loading">正式复盘载入失败：'+esc(e.message)+'</div>';}
}

/* ── 学习文章 tab（2026-11-30）────────────────────────────────
   构建时 qm_webgen.py 把 finance/文章 全量同步到 articles/learn/，
   并生成 index.json（含分类/日期/大小）。列表懒加载，点标题读正文；
   每次重建看板自动同步最新文章，无需手工搬文件。 */
const LEARN={items:null,cur:null,cat:'全部'};
async function showLearn(){
  const box=document.getElementById('articleWrap');if(!box)return;
  // 修复缓存串台：showDoc 用 dataset.key 判断是否需要重渲染，learn 走独立分支必须登记 key，
  // 否则「复盘文章→学习文章→复盘文章」时 key 仍是 article，showDoc 短路 return 导致停留在学习文章。
  box.dataset.key='learn';box.dataset.loaded='1';
  if(!LEARN.items){
    box.innerHTML='<div class="loading">学习文章载入中…</div>';
    try{
      const r=await fetch('./articles/learn/index.json?t='+Date.now(),{cache:'no-store'});
      if(!r.ok)throw new Error('HTTP '+r.status);
      LEARN.items=(await r.json()).items||[];
      const n=document.querySelector('#docM .dm-item[data-v="learn"] .n');if(n)n.textContent=LEARN.items.length;
    }catch(e){box.innerHTML='<div class="loading">学习文章载入失败：'+esc(e.message)+'</div>';return;}
  }
  if(LEARN.cur) return renderLearnDoc(LEARN.cur);
  renderLearnList();
}
function renderLearnList(){
  const box=document.getElementById('articleWrap');
  const cats=['全部','学习','原文','月报','思考','其他'];
  const items=LEARN.items.filter(x=>LEARN.cat==='全部'||x.cat===LEARN.cat);
  box.innerHTML='<div class="learn-head"><b>学习文章</b><span>共 '+LEARN.items.length+' 篇 · 来自 finance/文章 · 每次生成看板自动同步</span></div>'
    +'<div class="learn-filters">'+cats.map(c=>'<button class="pf '+(LEARN.cat===c?'on':'')+'" data-cat="'+c+'">'+c+'</button>').join('')+'</div>'
    +'<div class="learn-list">'+(items.map(x=>
      '<div class="learn-item" data-file="'+esc(x.file)+'"><div class="li-title">'+esc(x.title)+'</div>'
      +'<div class="li-meta"><span class="li-cat">'+esc(x.cat)+'</span>'+esc(x.date||'—')+' · '+(x.size/1024).toFixed(1)+' KB</div></div>'
    ).join('')||'<div class="loading">该分类下暂无文章</div>')+'</div>';
  box.querySelectorAll('.learn-filters button').forEach(b=>b.addEventListener('click',()=>{LEARN.cat=b.dataset.cat;renderLearnList();}));
  box.querySelectorAll('.learn-item').forEach(el=>el.addEventListener('click',()=>renderLearnDoc(el.dataset.file)));
}
async function renderLearnDoc(file){
  const box=document.getElementById('articleWrap');
  box.innerHTML='<div class="loading">文章载入中…</div>';
  try{
    const r=await fetch('./articles/learn/'+encodeURIComponent(file)+'?t='+Date.now(),{cache:'no-store'});
    if(!r.ok)throw new Error('HTTP '+r.status);
    const text=await r.text();
    if(!window.marked)throw new Error('marked 未加载');
    box.innerHTML='<div class="learn-doc"><button class="learn-back">← 返回文章列表</button><div class="md">'+mdRender(text)+'</div></div>';
    // 原文段（```text 或无语言标记的整段照录）改自动折行，从上到下阅读，不再左右拖；
    // 有明确语言标记的代码块（bash/python/json/sql/toml…）保留横向滚动，不破坏缩进。
    box.querySelectorAll('.md pre').forEach(pre=>{
      const lang=((pre.querySelector('code')||{}).className||'').match(/language-([\w-]+)/);
      if(!lang||lang[1]==='text') pre.classList.add('md-raw');
    });
    box.querySelectorAll('table').forEach(t=>{
      if(t.parentElement.classList.contains('md-tw'))return;
      const w=document.createElement('div');w.className='md-tw';
      t.parentNode.insertBefore(w,t);w.appendChild(t);
    });
    box.querySelector('.learn-back').addEventListener('click',()=>{LEARN.cur=null;renderLearnList();syncUrl();});
    LEARN.cur=file;syncUrl();
  }catch(e){box.innerHTML='<div class="loading">文章载入失败：'+esc(e.message)+'</div>';}
}

/* ── 量化复盘历史（2026-12-13）────────────────────────────────
   用户要求「把量化复盘文章放到『量化』二级菜单，保留复盘历史」：
   构建时 qm_webgen.sync_qm_reviews() 把 finance/复盘/量化/YYYY-MM-DD-量化标的复盘.md
   全量同步到 articles/qm/ + index.json（命中／5分／A·B·C 家数／一句话均从正文解析）。
   列表＝按期倒序（可按月筛），点日期读全文，文末可上一期／下一期连续回看。
   口径缺口照实留空：早期期次没有主表 → 分层显示「—」，不当 0。 */
const QMREV={items:null,cur:null,month:'全部'};
async function showQmRev(){
  const box=document.getElementById('articleWrap');if(!box)return;
  box.dataset.key='qmrev';box.dataset.loaded='1';
  if(!QMREV.items){
    box.innerHTML='<div class="loading">复盘历史载入中…</div>';
    try{
      const r=await fetch('./articles/qm/index.json?t='+Date.now(),{cache:'no-store'});
      if(!r.ok)throw new Error('HTTP '+r.status);
      QMREV.items=(await r.json()).items||[];
      const n=document.querySelector('#qmM .dm-item[data-v="qmrev"] .n');if(n)n.textContent=QMREV.items.length;
    }catch(e){box.innerHTML='<div class="loading">复盘历史载入失败：'+esc(e.message)+'</div>';return;}
  }
  if(QMREV.cur) return renderQmRevDoc(QMREV.cur);
  renderQmRevList();
}
function qmrStat(x){
  const s=[];
  if(x.hit!=null)s.push('<span class="qmr-k">命中</span>'+x.hit);
  if(x.five!=null)s.push('<span class="qmr-k">5分</span>'+x.five);
  const abc=['A','B','C'].filter(k=>x[k]!=null).map(k=>k+' '+x[k]).join(' · ');
  if(abc)s.push('<span class="qmr-abc">'+abc+'</span>');
  return s.join('<span class="qmr-dot">|</span>');
}
function renderQmRevList(){
  const box=document.getElementById('articleWrap');
  const months=['全部',...[...new Set(QMREV.items.map(x=>String(x.date).slice(0,7)))].sort().reverse()];
  const items=QMREV.items.filter(x=>QMREV.month==='全部'||String(x.date).slice(0,7)===QMREV.month);
  box.innerHTML='<div class="learn-head"><b>量化复盘历史</b><span>共 '+QMREV.items.length+' 期 · 按交易日倒序 · 来自 finance/复盘/量化 · 每次建站自动同步</span></div>'
    +'<div class="learn-filters">'+months.map(m=>'<button class="pf '+(QMREV.month===m?'on':'')+'" data-m="'+esc(m)+'">'+(m==='全部'?'全部':m)+'</button>').join('')+'</div>'
    +'<div class="learn-list">'+(items.map(x=>
      '<div class="learn-item qmr-item" data-date="'+esc(x.date)+'">'
      +'<div class="li-title"><span class="qmr-date">'+esc(x.date)+'</span>'+(x.excerpt?'':' 量化标的复盘')+'</div>'
      +(x.excerpt?'<div class="qmr-ex">'+esc(x.excerpt)+'</div>':'')
      +'<div class="li-meta">'+qmrStat(x)+'<span class="qmr-dot">|</span>'+(x.size/1024).toFixed(1)+' KB</div></div>'
    ).join('')||'<div class="loading">该月份下暂无复盘</div>')+'</div>';
  box.querySelectorAll('.learn-filters button').forEach(b=>b.addEventListener('click',()=>{QMREV.month=b.dataset.m;renderQmRevList();}));
  box.querySelectorAll('.qmr-item').forEach(el=>el.addEventListener('click',()=>renderQmRevDoc(el.dataset.date)));
}
async function renderQmRevDoc(date){
  const box=document.getElementById('articleWrap');
  const list=QMREV.items||[], i=list.findIndex(x=>x.date===date), rec=list[i];
  box.innerHTML='<div class="loading">复盘载入中…</div>';
  try{
    const r=await fetch('./articles/qm/'+encodeURIComponent(date)+'.md?t='+Date.now(),{cache:'no-store'});
    if(!r.ok)throw new Error('HTTP '+r.status);
    const text=await r.text();
    if(!window.marked)throw new Error('marked 未加载');
    const older=list[i+1], newer=list[i-1];   // 列表是倒序：i+1 更早、i-1 更新
    box.innerHTML='<div class="learn-doc"><div class="qmr-bar">'
      +'<button class="learn-back">← 返回历史列表</button>'
      +'<span class="qmr-nav">'
      +(newer?'<button class="learn-back qmr-go" data-date="'+esc(newer.date)+'">← 更新一期 '+esc(newer.date)+'</button>':'')
      +(older?'<button class="learn-back qmr-go" data-date="'+esc(older.date)+'">更早一期 '+esc(older.date)+' →</button>':'')
      +'</span></div>'
      +(rec?'<div class="qmr-meta">'+qmrStat(rec)+'</div>':'')
      +'<div class="md">'+mdRender(text)+'</div></div>';
    box.querySelectorAll('.md pre').forEach(pre=>{
      const lang=((pre.querySelector('code')||{}).className||'').match(/language-([\w-]+)/);
      if(!lang||lang[1]==='text') pre.classList.add('md-raw');
    });
    box.querySelectorAll('table').forEach(t=>{
      if(t.parentElement.classList.contains('md-tw'))return;
      const w=document.createElement('div');w.className='md-tw';
      t.parentNode.insertBefore(w,t);w.appendChild(t);
    });
    box.querySelector('.learn-back:not(.qmr-go)').addEventListener('click',()=>{QMREV.cur=null;renderQmRevList();syncUrl();});
    box.querySelectorAll('.qmr-go').forEach(b=>b.addEventListener('click',()=>renderQmRevDoc(b.dataset.date)));
    QMREV.cur=date;syncUrl();
  }catch(e){box.innerHTML='<div class="loading">复盘载入失败：'+esc(e.message)+'</div>';}
}
