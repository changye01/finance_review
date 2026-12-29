/* 韭研公社 AI 实时异动 · 日线与详情页面
   数据：anomaly/index.json + anomaly/<date>.json + anomaly/series/<code>.json
        由 ~/.workbuddy/skills/qm-board-build/scripts/jyg_anomaly_webgen.py 生成
   图表：复用 chart.js::Chart（不复权日线 + 成交量 + MA，与量化详情页同款交互）
   口径：异动含 ST/北交/20cm，与 clean 涨停不混比；board_span 为区间累计非连板；
        summary 是二手 AI 解读，仅作线索、不进结论层。 */
import {fmt, cls, sgn, fetchJSON} from './util.js';
import {Chart} from './chart.js';

const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const qs=new URLSearchParams(location.search);
let IDX=null, DAY=null, rows=[], curCode=null, chart=null, modeFilter='all', query='', tag='all', sort='time';

function syncUrl(){
  const q=new URLSearchParams(location.search);
  if(DAY&&DAY.date)q.set('date',DAY.date);
  if(curCode)q.set('code',curCode);else q.delete('code');
  history.replaceState(history.state,'',location.pathname+'?'+q.toString()+location.hash);
}

function renderKpis(){
  const it=DAY.items||[], zt=it.filter(x=>x.is_zt).length, dt=it.length-zt;
  const p=it.map(x=>x.pct).filter(x=>x!=null), mean=p.length?p.reduce((a,b)=>a+b,0)/p.length:null;
  const C=[['异动总数',String(it.length),''],['涨停 (2/3)',String(zt),'up'],['大涨未封板 (1)',String(dt),''],
           ['平均涨幅',mean==null?'—':sgn(mean,2)+'%',cls(mean)]];
  document.getElementById('anKpis').innerHTML=C.map(c=>
    `<div class="an-kpi"><div class="k">${c[0]}</div><div class="v ${c[2]||''}">${c[1]}</div></div>`).join('');
  document.getElementById('anSub').textContent=
    `交易日 ${DAY.date} · ${DAY.source} · 生成 ${DAY.generated_at} · 日线 ${DAY.series_count}/${DAY.count} 只`;
  document.getElementById('anFooter').innerHTML=
    `<b>口径</b>　${esc(DAY.caliber.zt)}；${esc(DAY.caliber.board)}；${esc(DAY.caliber.summary)}。<br>`+
    `　　　日线：CNEquity 本地湖不复权日线（最近 250 根）+ MA5/10/20/60/120/250；成交额单位亿元（湖内精确值 ÷1e8），换手率取体系库当日读数，缺则标「—」不填 0。<br>`+
    `<b>边界</b>　本页只展示异动票的量价与归因原文，不产出交易判断；静态快照，下一交易日须重跑取数。`;
}

function setupControls(){
  const dsel=document.getElementById('anDate');
  dsel.innerHTML=(IDX.dates||[]).map(d=>`<option value="${d}" ${d===DAY.date?'selected':''}>${d}</option>`).join('');
  dsel.onchange=()=>loadDay(dsel.value,null);

  const tags=[...new Set((DAY.items||[]).map(x=>x.sector_tag||x.l1).filter(x=>x&&x!=='—'))].sort();
  const tsel=document.getElementById('anTag');
  tsel.innerHTML='<option value="all">全部题材</option>'+tags.map(t=>`<option value="${esc(t)}" ${t===tag?'selected':''}>${esc(t)}</option>`).join('');
  tsel.onchange=()=>{tag=tsel.value;renderList();};

  const fs=document.getElementById('anFilter');
  [['all','全部'],['zt','涨停'],['nozt','未封板']].forEach(([k,t])=>{
    const b=document.createElement('button');b.className='pf '+(modeFilter===k?'on':'');b.textContent=t;
    b.onclick=()=>{modeFilter=k;fs.querySelectorAll('.pf').forEach(z=>z.classList.remove('on'));b.classList.add('on');renderList();};
    fs.appendChild(b);
  });
  document.getElementById('anQ').value=query;
  document.getElementById('anQ').oninput=e=>{query=e.target.value.trim().toLowerCase();renderList();};
  document.getElementById('anSort').value=sort;
  document.getElementById('anSort').onchange=e=>{sort=e.target.value;renderList();};
}

function dataset(){
  let a=(DAY.items||[]).filter(x=>{
    if(modeFilter==='zt'&&!x.is_zt)return false;
    if(modeFilter==='nozt'&&x.is_zt)return false;
    if(tag!=='all'&&(x.sector_tag!==tag&&x.l1!==tag))return false;
    if(query&&!((x.name+x.code+(x.sector_tag||'')+(x.l1||'')+(x.l2||'')).toLowerCase().includes(query)))return false;
    return true;
  });
  const key={time:x=>x.anomaly_time||'99:99',pct:x=>-(x.pct??-999),amt:x=>-(x.amt_yi??-999),
             turn:x=>-(x.turn??-999),board:x=>-(x.board_boards??0)};
  a.sort((x,y)=>String(key[sort](x)).localeCompare(String(key[sort](y)),undefined,{numeric:true}));
  return a;
}

function renderList(){
  rows=dataset();
  document.getElementById('anListMeta').textContent=`${rows.length} / ${DAY.items.length} 只${query?' · 已筛选':''}`;
  document.getElementById('anBody').innerHTML=rows.map(x=>{
    const pct=x.pct==null?'—':`<span class="${cls(x.pct)}">${sgn(x.pct,2)}%</span>`;
    const tagTxt=x.sector_tag&&x.sector_tag!=='—'?x.sector_tag:(x.l1||'—');
    return `<tr data-code="${x.code}" class="${x.code===curCode?'sel':''}">
      <td>${x.is_zt?'<span class="badge A">涨停</span> ':''}${esc(x.name)}<br><span style="color:var(--ink3);font-size:10px">${x.code} · ${x.symbol}</span></td>
      <td class="mono">${pct}</td><td class="mono">${x.anomaly_time||'—'}</td>
      <td>${x.board_span==='—'?'—':esc(x.board_span)}</td>
      <td style="max-width:120px;overflow:hidden;text-overflow:ellipsis" title="${esc(tagTxt+' / '+x.l2)}">${esc(tagTxt)}</td>
      <td class="mono">${x.amt_yi==null?'—':fmt(x.amt_yi,2)}</td>
      <td class="mono">${x.turn==null?'—':fmt(x.turn,1)+'%'}</td></tr>`;
  }).join('')||'<tr><td colspan="7" style="text-align:center;color:var(--ink3);padding:26px 0">无匹配异动票</td></tr>';
}

function tc(lab,val,tip){return `<div class="tc" title="${esc(tip||'')}"><span class="tc-l">${esc(lab)}</span><span class="tc-v">${val}</span></div>`;}
function renderDetail(x){
  const box=document.getElementById('anDetail');
  const idx=rows.findIndex(r=>r.code===x.code);
  box.innerHTML=`
    <div class="an-head">
      <div><span class="an-name">${esc(x.name)}</span><span class="an-code">${x.code} · ${x.symbol}</span></div>
      <div class="an-nav"><button id="anPrev" ${idx<=0?'disabled':''}>← 上一个</button>
        <span style="color:var(--ink3);font-size:11px">${idx>=0?(idx+1)+' / '+rows.length:''}</span>
        <button id="anNext" ${idx<0||idx>=rows.length-1?'disabled':''}>下一个 →</button></div>
    </div>
    <div class="an-tags">
      <span class="an-tag ${x.is_zt?'zt':''}">${x.is_zt?'涨停':'大涨未封板'} · ${x.limit_status}</span>
      <span class="an-tag">异动 ${x.anomaly_time||'—'}</span>
      <span class="an-tag">区间板 ${esc(x.board_span)}</span>
      <span class="an-tag">${esc(x.sector_tag)} / ${esc(x.l1)} / ${esc(x.l2)}</span>
      ${x.hot_rank!=null?`<span class="an-tag">热榜 #${x.hot_rank}</span>`:''}
    </div>
    <div class="trade-strip">
      ${tc('异动价',x.price==null?'—':fmt(x.price,2),'韭研 last_price')}
      ${tc('涨幅',x.pct==null?'—':`<span class="${cls(x.pct)}">${sgn(x.pct,2)}%</span>`,'price_change ×100')}
      ${tc('换手',x.turn==null?'—':fmt(x.turn,2)+'%','体系库当日换手率')}
      ${tc('成交额',x.amt_yi==null?'—':fmt(x.amt_yi,2)+' 亿','体系库当日成交额（亿元）')}
      ${tc('主力净额',x.main_net_yi==null?'—':`<span class="${cls(x.main_net_yi)}">${sgn(x.main_net_yi,2)} 亿</span>`,'体系库当日主力净额（亿元），未上表标 — 不判 0')}
      ${tc('自由流通市值',null,'')}
      ${tc('区间板',esc(x.board_span),'N天M板区间累计，非 clean 连续板')}
      ${tc('AI 生成时间',(x.generated_at||'').slice(11,16)||'—','韭研 summary 生成时刻')}
    </div>
    <div class="an-sec">
      <div class="h">K 线 · 量能（不复权日线 250 根，拖动平移 / 滚轮缩放 / 点均线开关）</div>
      <div class="ma-legend" id="anMa"></div>
      <div style="padding:8px 0 4px"><div class="chartbox" id="anChart"><div class="loading">日线载入中…</div></div>
      <div class="chart-ctl hide" id="anZoom"><span class="zl"></span></div></div>
    </div>
    <div class="an-sec">
      <div class="h">韭研 AI 异动归因（原文）</div>
      <div class="an-summary">${esc(x.summary||'—')}</div>
      <div class="an-caution">⚠️ 以上为韭研 AI 生成的二手解读，含预期差/证伪线索，不是公告、龙虎榜或盘面硬数据；board_span 为「N天M板」区间累计，不等于 clean 连续板。</div>
    </div>`;
  // 自由流通市值与 charts 在序列到手后回填
  document.getElementById('anPrev').onclick=()=>step(-1);
  document.getElementById('anNext').onclick=()=>step(1);
  loadSeries(x);
}

async function loadSeries(x){
  try{
    const obj=await fetchJSON('./anomaly/series/'+encodeURIComponent(x.code)+'.json',
      d=>!!(d&&d.daily===undefined&&Array.isArray(d.dates)&&Array.isArray(d.ohlc)&&d.dates.length));
    if(curCode!==x.code)return;
    const box=document.getElementById('anChart');
    // 切票会重建详情 DOM：旧 Chart 实例的 box 已脱离文档，必须 dispose 后按新节点重建
    if(chart&&chart.box!==box){chart.dispose();chart=null;}
    if(!chart)chart=new Chart(box,document.getElementById('anZoom'),document.getElementById('anMa'));
    chart.setData({daily:obj},'daily');
    // 回填自由流通市值（序列内 PIT 读数）
    const strip=document.querySelector('#anDetail .trade-strip');
    if(strip&&strip.children[5])strip.children[5].innerHTML=
      tc('自由流通市值',obj.free_cap==null?'—':fmt(obj.free_cap,2)+' 亿','收盘价 × free_float_shares（PIT）');
  }catch(e){
    if(curCode===x.code)box.innerHTML=`<div class="loading">日线载入失败：${esc(e.message)}</div>`;
  }
}

function select(code,keepScroll){
  curCode=code;syncUrl();renderList();
  const x=(DAY.items||[]).find(r=>r.code===code);
  if(x){renderDetail(x);}
  if(!keepScroll)document.getElementById('anBody').querySelector('tr.sel')?.scrollIntoView({block:'nearest'});
}
function step(d){
  const i=rows.findIndex(r=>r.code===curCode);
  const j=i+d;if(j>=0&&j<rows.length)select(rows[j].code);
}

async function loadDay(date,code){
  document.getElementById('anDetail').innerHTML='<div class="loading">载入中…</div>';
  DAY=await fetchJSON('./anomaly/'+date+'.json',d=>!!(d&&Array.isArray(d.items)));
  curCode=null;renderKpis();setupControls();renderList();
  const want=code&&(DAY.items||[]).some(x=>x.code===code)?code:(rows.length?rows[0].code:null);
  if(want)select(want,true);
  syncUrl();
}

document.getElementById('anBody').addEventListener('click',e=>{
  const tr=e.target.closest('tr[data-code]');if(tr)select(tr.dataset.code,true);
});
document.addEventListener('keydown',e=>{
  if(e.target.tagName==='INPUT'||e.target.tagName==='SELECT')return;
  if(e.key==='ArrowLeft')step(-1);else if(e.key==='ArrowRight')step(1);
});

(async()=>{
  try{
    IDX=await fetchJSON('./anomaly/index.json',d=>!!(d&&Array.isArray(d.dates)&&d.dates.length));
    const date=/^\d{4}-\d{2}-\d{2}$/.test(qs.get('date')||'')?qs.get('date'):IDX.latest;
    await loadDay(date,/^\d{6}$/.test(qs.get('code')||'')?qs.get('code'):null);
  }catch(e){
    document.getElementById('anSub').textContent='数据载入失败：'+e.message+'（请先跑 jyg_anomaly_fetch.py 与 jyg_anomaly_webgen.py）';
  }
})();
