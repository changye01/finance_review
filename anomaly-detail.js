/* 韭研公社 AI 实时异动 · 个股详情页（由 anomaly.html 列表点击行进入）
   数据：anomaly/index.json + anomaly/<date>.json + anomaly/series/<code>.json
        由 ~/.workbuddy/skills/qm-board-build/scripts/jyg_anomaly_webgen.py 生成
   图表：复用 chart.js::Chart（不复权日线 + 成交量 + MA，与量化详情页同款交互）
   口径：异动含 ST/北交/20cm，与 clean 涨停不混比；board_span 为区间累计非连板；
        summary 是二手 AI 解读，仅作线索、不进结论层。 */
import {fmt, cls, sgn, fetchJSON} from './util.js';
import {Chart} from './chart.js';

const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const qs=new URLSearchParams(location.search);
let DAY=null, rows=[], curCode=null, chart=null;
const modeFilter=qs.get('f')||'all', query=(qs.get('q')||'').trim().toLowerCase(),
      tag=qs.get('tag')||'all', sort=qs.get('sort')||'time', sc=qs.get('sharecode');

function syncUrl(){
  const q=new URLSearchParams({date:DAY.date,code:curCode});
  if(modeFilter!=='all')q.set('f',modeFilter);
  if(tag!=='all')q.set('tag',tag);
  if(query)q.set('q',query);
  if(sort!=='time')q.set('sort',sort);
  if(sc)q.set('sharecode',sc);
  history.replaceState(history.state,'',location.pathname+'?'+q.toString());
}

function tc(lab,val,tip){return `<div class="tc" title="${esc(tip||'')}"><span class="tc-l">${esc(lab)}</span><span class="tc-v">${val}</span></div>`;}

function dataset(){
  let a=(DAY.items||[]).filter(x=>{
    if(modeFilter==='zt'&&!x.is_zt)return false;
    if(modeFilter==='nozt'&&x.is_zt)return false;
    if(tag!=='all'&&(x.sector_tag!==tag&&x.l1!==tag))return false;
    if(query&&!((x.name+x.code+(x.sector_tag||'')+(x.l1||'')+(x.l2||'')+(x.summary||'')).toLowerCase().includes(query)))return false;
    return true;
  });
  const key={time:x=>x.anomaly_time||'99:99',pct:x=>-(x.pct??-999),amt:x=>-(x.amt_yi??-999),
             turn:x=>-(x.turn??-999),board:x=>-(x.board_boards??0)};
  a.sort((x,y)=>String(key[sort](x)).localeCompare(String(key[sort](y)),undefined,{numeric:true}));
  return a;
}

function renderDetail(x){
  const box=document.getElementById('anDetail');
  const idx=rows.findIndex(r=>r.code===x.code);
  box.innerHTML=`
    <div class="an-head">
      <div><span class="an-name">${esc(x.name)}</span><span class="an-code">${x.code} · ${x.symbol}</span></div>
      <span style="color:var(--ink3);font-size:11.5px">当前筛选内第 ${idx+1} / ${rows.length} 只</span>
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
  window.scrollTo(0,0);
  loadSeries(x);
}

async function loadSeries(x){
  const box=document.getElementById('anChart');
  try{
    const obj=await fetchJSON('./anomaly/series/'+encodeURIComponent(x.code)+'.json',
      d=>!!(d&&d.daily===undefined&&Array.isArray(d.dates)&&Array.isArray(d.ohlc)&&d.dates.length));
    if(curCode!==x.code)return;
    // 切票会重建详情 DOM：旧 Chart 实例的 box 已脱离文档，必须 dispose 后按新节点重建
    if(chart&&chart.box!==box){chart.dispose();chart=null;}
    if(!chart)chart=new Chart(box,document.getElementById('anZoom'),document.getElementById('anMa'));
    chart.setData({daily:obj},'daily');
    // 回填自由流通市值（序列内 PIT 读数）
    const strip=document.querySelector('#anDetail .trade-strip');
    if(strip&&strip.children[5])strip.children[5].innerHTML=
      tc('自由流通市值',obj.free_cap==null?'—':fmt(obj.free_cap,2)+' 亿','收盘价 × free_float_shares（PIT）');
  }catch(e){
    if(curCode===x.code&&document.getElementById('anChart')===box)
      box.innerHTML=`<div class="loading">日线载入失败：${esc(e.message)}</div>`;
  }
}

function updateNav(){
  const idx=rows.findIndex(r=>r.code===curCode);
  document.getElementById('anPrev').disabled=idx<=0;
  document.getElementById('anNext').disabled=idx<0||idx>=rows.length-1;
  document.getElementById('anPos').textContent=idx>=0?`${idx+1} / ${rows.length}`:'';
}
function select(code){
  curCode=code;syncUrl();updateNav();
  const x=(DAY.items||[]).find(r=>r.code===code);
  if(x)renderDetail(x);
}
function step(d){
  const i=rows.findIndex(r=>r.code===curCode),j=i+d;
  if(j>=0&&j<rows.length)select(rows[j].code);
}

document.getElementById('anPrev').onclick=()=>step(-1);
document.getElementById('anNext').onclick=()=>step(1);
document.addEventListener('keydown',e=>{
  if(e.target.tagName==='INPUT'||e.target.tagName==='SELECT')return;
  if(e.key==='ArrowLeft')step(-1);else if(e.key==='ArrowRight')step(1);
});

(async()=>{
  try{
    const IDX=await fetchJSON('./anomaly/index.json',d=>!!(d&&Array.isArray(d.dates)&&d.dates.length));
    const date=/^\d{4}-\d{2}-\d{2}$/.test(qs.get('date')||'')?qs.get('date'):IDX.latest;
    DAY=await fetchJSON('./anomaly/'+date+'.json',d=>!!(d&&Array.isArray(d.items)));
    rows=dataset();
    const back=new URLSearchParams({date});if(sc)back.set('sharecode',sc);
    document.getElementById('anBack').href='./anomaly.html?'+back.toString();
    const home=new URLSearchParams();if(sc)home.set('sharecode',sc);
    document.getElementById('anHome').href='./index.html'+(home.toString()?'?'+home.toString():'');
    document.getElementById('anSub').textContent=
      `交易日 ${DAY.date} · ${DAY.source} · 生成 ${DAY.generated_at} · 日线 ${DAY.series_count}/${DAY.count} 只`;
    document.getElementById('anFooter').innerHTML=
      `<b>口径</b>　${esc(DAY.caliber.zt)}；${esc(DAY.caliber.board)}；${esc(DAY.caliber.summary)}。<br>`+
      `　　　日线：CNEquity 本地湖不复权日线（最近 250 根）+ MA5/10/20/60/120/250；成交额单位亿元（湖内精确值 ÷1e8），换手率取体系库当日读数，缺则标「—」不填 0。<br>`+
      `<b>边界</b>　本页只展示异动票的量价与归因原文，不产出交易判断；静态快照，下一交易日须重跑取数。`;
    const want=qs.get('code');
    select(rows.some(r=>r.code===want)?want:(rows.length?rows[0].code:null));
  }catch(e){
    document.getElementById('anSub').textContent='数据载入失败：'+e.message+'（请先跑 jyg_anomaly_fetch.py 与 jyg_anomaly_webgen.py）';
  }
})();
