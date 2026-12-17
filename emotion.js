/* 情绪看板：日线（短线侠 QX 全字段）+ 当日分时（逐分钟 QX，叠加昨日）
   数据由 qm_emotion_gen.py 产出到 emotion/daily.json 与 emotion/intraday.json。
   本模块只做可视化，不产出冰点/交易结论；冰点判定仍以复盘 skill 第 1.5 步为准。

   日线用 TradingView lightweight-charts（与详情页 K 线同一套交互）：
     按住左右拖动平移 / 滚轮缩放 / 横向触摸拖动 / 双指缩放 / 双击复位；
     默认显示最近 50 根（手机 50 / 桌面 50，用户 2026-12-08 定），可自由滑动回溯全部 710 日。
   分时沿用 canvas 手绘（与详情页「当日分时」一致）。

   交互口径（2026-12-09 用户定）：
     ① 图上光标只显示该日数值（crosshair label），不切换下面的连板梯队；
     ② 连板梯队只由面板上的日期控件驱动（◀ / ▶ 按交易日步进 + 日期选择器），
        选中非交易日则吸附到最近的前一交易日；
     ③ 日期控件同时把上方历史日线定位到同一交易日（滚动 + 钉十字光标显示数值），上下指同一天；
     ④ 布局自上而下＝当日分时 → 历史日线 → 连板梯队。 */
import {fetchJSON, GRID, INK} from './util.js';

const {createChart, LineSeries, CrosshairMode, ColorType} = (globalThis.LightweightCharts||{});
let D=null, I=null, L=null, field='QX', mounted=false;
let chart=null, series=null, ro=null, dailyPts=[];

const V=k=>{const cs=getComputedStyle(document.body);return (cs.getPropertyValue(k)||'').trim();};
const color=(k,fb)=>V(k)||fb;
const last=a=>(a&&a.length)?a[a.length-1]:null;
const fx=(v,d=1)=>v==null?'—':Number(v).toFixed(d);
const DEFAULT_BARS=50;

function cards(){
  const qNow=last((I.fields.QX||{}).values), qPrev=last((D.fields.QX||{}).values);
  const zt=last((I.fields.ZT||{}).values), lb=last((I.fields.LBGD||{}).values);
  const fb=last((D.fields.FB||{}).values), j12=last((D.fields['jinji_1_2']||{}).values);
  const td=I.date||'—', yd=D.asof||'—';
  const delta=qNow!=null&&qPrev!=null?qNow-qPrev:null;
  const C=[
    ['当前 QX', fx(qNow,0), `收盘 · ${td}`, delta!=null?(delta>=0?'up':'down'):''],
    ['涨停家数', fx(zt,0), `收盘 · ${td}`, ''],
    ['连板高度', fx(lb,0), `板 · ${td}`, ''],
    ['封板率', fx(fb,1)+'%', `T-1 · ${yd}`, ''],
    ['1→2 晋级率', fx(j12,1)+'%', `T-1 · ${yd}`, ''],
  ];
  return `<div class="em-cards">${C.map(c=>
    `<div class="em-card ${c[3]}"><div class="k">${c[0]}</div><div class="v">${c[1]}</div><div class="s">${c[2]}</div></div>`
  ).join('')}</div>`;
}

function selectHTML(){
  const opts=Object.keys(D.fields).map(k=>{
    const f=D.fields[k];
    return `<option value="${k}" ${k===field?'selected':''}>${f.label}（${k}）</option>`;
  }).join('');
  return `<select id="emField" class="em-select">${opts}</select>`;
}

/* ── 日线：与详情页 K 线同一套 lightweight-charts 交互 ─────────── */
function setDailyData(){
  if(!chart||!D)return;
  const f=D.fields[field]; if(!f)return;
  const pts=[],marks=[];
  for(let i=0;i<f.values.length;i++){
    const v=f.values[i], t=D.dates[i];
    if(v==null||!t)continue;
    pts.push({time:t,value:v});
    // QX 局部低点：仅数据标记，非冰点结论
    if(field==='QX'&&i>0&&i<f.values.length-1){
      const p=f.values[i-1],q=f.values[i+1];
      if(p!=null&&q!=null&&v<p&&v<=q)marks.push({time:t,position:'belowBar',shape:'circle',
        color:color('--ink3',INK),size:1});
    }
  }
  if(!series){
    series=chart.addSeries(LineSeries,{
      color:color('--blue','#1677ff'),lineWidth:2,
      priceLineVisible:false,lastValueVisible:true,crosshairMarkerVisible:true,
      priceFormat:{type:'price',precision:2,minMove:0.01},
    });
  }
  dailyPts=pts;
  series.setData(pts);
  if(series.setMarkers)series.setMarkers(field==='QX'?marks:[]);
  series.applyOptions({color:color('--blue','#1677ff')});
  // 默认最近 50 根，右侧留白与 K 线一致；若已约定日期则定位到该日
  const n=pts.length, defer=()=>{
    if(!chart)return;
    if(ladderDate&&pts.some(p=>p.time===ladderDate))focusDaily(ladderDate);
    else chart.timeScale().setVisibleLogicalRange({from:Math.max(0,n-DEFAULT_BARS),to:n+7});
  };
  defer(); requestAnimationFrame(defer);
  applyHint(n);
}

/* 日期切换 → 日线图定位到该交易日（2026-12-09 用户追加）：
   上下指同一天。滚动让该日落在窗口偏右 1/4 处，十字光标钉在该日并显示数值；
   hover 图仍只改光标数值、不切连板（日期控件是唯一的连板驱动入口）。 */
function focusDaily(d){
  if(!chart||!series||!d||!dailyPts.length)return;
  let i=dailyPts.findIndex(p=>p.time===d);
  if(i<0)return; // 该日该字段无数据，不强行定位
  const n=dailyPts.length;
  const from=Math.max(0,i-Math.round(DEFAULT_BARS*.75)), to=Math.min(n+7,i+Math.round(DEFAULT_BARS*.25)+7);
  const seek=()=>{
    if(!chart)return;
    chart.timeScale().setVisibleLogicalRange({from,to});
    // 钉住十字光标到该日：时间轴标签 + 价格标签显示该日数值
    try{chart.setCrosshairPosition(dailyPts[i].value,dailyPts[i].time,series);}catch(e){}
  };
  seek(); requestAnimationFrame(seek);
}

function applyHint(n){
  const f=D.fields[field]||{};
  const hint=document.getElementById('emDailyHint');
  if(hint)hint.textContent=`${D.dates[0]} → ${D.asof} · 共 ${n} 日 · ${f.label}${f.unit?'（'+f.unit+'）':''}`
    +`　|　日期控件切换时定位到该日并钉住十字光标 · 图上光标只显示数值不改连板 · 拖动平移 · 滚轮缩放 · 双击复位`
    +(field==='QX'?' · 灰点＝QX 局部低点（仅数据标记，非冰点结论）':'');
}

function initDaily(){
  const box=document.getElementById('emDailyChart'); if(!box||!createChart)return;
  chart=createChart(box,{
    width:Math.max(240,box.clientWidth||900),height:window.innerWidth<=560?300:340,
    layout:{background:{type:ColorType.Solid,color:color('--surface2','#151d2e')},
            textColor:color('--ink2',INK),fontSize:11,
            fontFamily:"-apple-system,BlinkMacSystemFont,'PingFang SC',Arial,sans-serif"},
    grid:{vertLines:{color:GRID,visible:true},horzLines:{color:GRID,visible:true}},
    crosshair:{mode:CrosshairMode.Normal,
      vertLine:{color:'#5a6b8c',width:1,style:2,labelBackgroundColor:'#334155',labelVisible:true},
      horzLine:{color:'#5a6b8c',width:1,style:2,labelBackgroundColor:'#334155',labelVisible:true}},
    rightPriceScale:{borderColor:GRID,minimumWidth:62,scaleMargins:{top:0.10,bottom:0.10}},
    timeScale:{borderColor:GRID,timeVisible:false,secondsVisible:false,rightOffset:8,leftOffset:1},
    // 与详情页 K 线完全一致的手势口径
    handleScroll:{mouseWheel:true,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:false},
    handleScale:{axisPressedMouseMove:{time:true,price:true},axisDoubleClickReset:true,
                 mouseWheel:true,pinch:true},
    localization:{locale:'zh-CN'},
  });
  if(ro)ro.disconnect();
  ro=new ResizeObserver(()=>{ if(chart&&box.clientWidth)chart.applyOptions({width:box.clientWidth}); });
  ro.observe(box);
  setDailyData();
}

/* ── 当日分时：canvas 手绘（与详情页分时一致）─────────────────── */
function drawMinute(){
  const cv=document.getElementById('emMinCanvas'); if(!cv||!I)return;
  const vals=(I.fields.QX||{}).values||[]; if(!vals.length)return;
  const W=cv.clientWidth||900, H=window.innerWidth<=560?300:340, dpr=window.devicePixelRatio||1;
  cv.width=Math.round(W*dpr); cv.height=Math.round(H*dpr); cv.style.height=H+'px';
  const g=cv.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,W,H);
  const ink=color('--ink3',INK), grid=color('--line',GRID), blue=color('--blue','#1677ff');
  const padL=8,padR=52,padT=14,padB=24, n=vals.length;
  const prev=I.prev&&I.prev.QX||[];
  let lo=Infinity,hi=-Infinity;
  vals.forEach(v=>{if(v!=null){lo=Math.min(lo,v);hi=Math.max(hi,v);}});
  prev.forEach(v=>{if(v!=null){lo=Math.min(lo,v);hi=Math.max(hi,v);}});
  if(!isFinite(lo)){lo=0;hi=100;}
  const pad=(hi-lo)*.08||1; lo-=pad; hi+=pad;
  const X=i=>padL+(W-padL-padR)*(n<=1?0:i/(n-1));
  const Y=v=>padT+(H-padT-padB)*(1-(v-lo)/(hi-lo));
  g.strokeStyle=grid; g.lineWidth=1; g.font='10px ui-monospace,Menlo,monospace'; g.fillStyle=ink; g.textAlign='left';
  for(let k=0;k<=4;k++){
    const yy=padT+(H-padT-padB)*k/4;
    g.beginPath(); g.moveTo(padL,yy); g.lineTo(W-padR,yy); g.stroke();
    g.fillText(fx(hi-(hi-lo)*k/4,0),W-padR+5,yy+3);
  }
  if(prev.length){
    g.save(); g.setLineDash([4,4]); g.strokeStyle=ink; g.lineWidth=1; g.globalAlpha=.65; g.beginPath();
    let st=false; prev.forEach((v,i)=>{if(v==null)return;st?g.lineTo(X(i),Y(v)):g.moveTo(X(i),Y(v));st=true;});
    g.stroke(); g.restore();
  }
  g.strokeStyle=blue; g.lineWidth=1.6; g.beginPath();
  let st=false; vals.forEach((v,i)=>{if(v==null)return;st?g.lineTo(X(i),Y(v)):g.moveTo(X(i),Y(v));st=true;});
  g.stroke();
  g.textAlign='center';
  ['09:30','10:30','11:30','14:00','15:00'].forEach((m,idx)=>{
    let i=(I.times||[]).findIndex(t=>t.slice(0,4)===m.replace(':',''));
    if(i<0)i=(I.times||[]).findIndex(t=>t.slice(0,4)>m.replace(':',''));
    if(i<0&&idx===0)i=0; if(i<0)return;
    g.strokeStyle=grid; g.beginPath(); g.moveTo(X(i),padT); g.lineTo(X(i),H-padB); g.stroke();
    g.fillStyle=ink; g.fillText(m,X(i),H-7);
  });
  const hint=document.getElementById('emMinHint');
  if(hint)hint.textContent=`${I.date} · ${n} 点（09:15→15:00）· 蓝＝今日 QX，灰虚线＝上一交易日 QX（末值 ${fx(last(prev),0)}）`;
}

function platesHTML(){
  if(!I.plates||!I.plates.length)return '';
  return `<div class="em-panel"><div class="em-ph"><span>板块资金 · 当日排名</span><span class="em-m">val / 涨停家数</span></div>`
    +`<div class="em-plates">${I.plates.map(p=>
      `<div class="em-plate"><span class="rk">${p.rank}</span><span class="nm">${p.name}</span>`
      +`<span class="vl">${fx(p.val,0)}</span><span class="zt">${p.ztcount==null?'—':fx(p.ztcount,0)+' 家'}</span></div>`
    ).join('')}</div></div>`;
}

/* ── 日线联动：选中日的连板梯队 ────────────────────────────────
   优先用 ladders.json 的当日全量梯队（每档所有票 + 概念/封板时间/封单）；
   该日无全量快照时回退到 daily.json 的 QX 精简梯队（top1/top2/top3 + 题材）。
   两种来源都要标注，避免口径混淆。 */
let ladderDate=null;
const TRADE_DAYS=()=>D?.dates||[];
/* 任意日期吸附到 <= 该日的最近交易日：早于首日取首日，晚于末日取末日（周末/节假日选日不空手） */
function snapDay(v){
  const days=TRADE_DAYS(); if(!days.length)return v;
  if(v<=days[0])return days[0];
  if(v>=days[days.length-1])return days[days.length-1];
  let lo=0,hi=days.length-1;
  while(lo<hi){const m=(lo+hi+1)>>1;if(days[m]<=v)lo=m;else hi=m-1;}
  return days[lo];
}
/* 同步日期控件值与左右边界 */
function syncDateCtl(d){
  const pick=document.getElementById('emDatePick');
  if(pick&&pick.value!==d)pick.value=d;
  const days=TRADE_DAYS(),i=days.indexOf(d);
  const prev=document.getElementById('emDatePrev'),next=document.getElementById('emDateNext');
  if(prev)prev.disabled=i<=0;
  if(next)next.disabled=i<0||i>=days.length-1;
}
/* 封单额格式化：1.22e8 -> 1.22亿 */
function fmtFund(v){
  if(v==null||isNaN(v))return '';
  v=Number(v);
  if(v>=1e8)return (v/1e8).toFixed(2)+'亿';
  if(v>=1e4)return Math.round(v/1e4)+'万';
  return String(v);
}
/* N天M板角标：累计板数≥2 才显示（反包/接力身位，首板纯 1 板不占地方） */
function boardBadge(s){
  const m=/(\d+)\s*天\s*(\d+)\s*板/.exec(s.label||'');
  if(!m||Number(m[2])<2)return '';
  return `<em class="es-badge" title="${m[1]}天${m[2]}板（非连续，接力身位）">${m[1]}天${m[2]}板</em>`;
}
/* 单只票卡片：上行 名称/代码/身位，下行 概念/首封/封单 */
function stockCard(s){
  const zb=s.status==='炸';
  const fund=fmtFund(s.fund);
  const tip=[s.label||'',s.ftime?`首封 ${s.ftime}`:'',fund?`封单 ${fund}`:'',s.reason?`异动 ${s.reason}`:'']
    .filter(Boolean).join(' · ');
  return `<span class="em-lb-stock${zb?' em-lb-zhaban':''}" title="${tip}">`
    +`<span class="es-top"><b class="es-name">${s.name||'—'}</b><i class="es-code">${s.code||''}</i>`
    +(zb?'<em class="es-zh">炸</em>':'')+boardBadge(s)+`</span>`
    +`<span class="es-bot">${s.concept?`<small class="es-cp">${s.concept}</small>`:'<small class="es-cp es-cp-none">—</small>'}`
    +`<small class="es-ft">${s.ftime?String(s.ftime).slice(0,5):'-'}</small>`
    +(fund?`<small class="es-fund">${fund}</small>`:'')+`</span></span>`;
}
function fullLadderHTML(dayObj){
  const groups=dayObj?.groups||{};
  // 键为板数字符串，按降序
  const bs=Object.keys(groups).sort((a,b)=>Number(b)-Number(a));
  const src=(dayObj.source||'').includes('fupan')?'短线侠复盘·涨停':'短线侠涨停池';
  let h=`<div class="em-lb-src">全量涨停梯队 · <b>${dayObj.total||0}</b> 只 · 来源：${src}</div>`;
  bs.forEach(b=>{
    const arr=groups[b]||[];
    if(!arr.length)return;
    const lab=Number(b)<=1?'首板':`${b}板`;
    const many=arr.length>24?' em-lb-many':'';
    h+=`<div class="em-lb-row" data-tier="${b}"><span class="em-lb-lab"><b class="em-lb-tier">${lab}</b><em class="em-lb-cnt">${arr.length}</em></span><div class="em-lb-stocks${many}">`
      +arr.map(stockCard).join('')
      +`</div></div>`;
  });
  return h;
}
function slimLadderHTML(d){
  const lb=D.ladder?.[d]||{};
  const rows=[['top1','最高标'],['top2','次高标'],['top3','第三梯队']];
  let h=`<div class="em-lb-src">精简梯队（QX 历史）· 仅最高标/次高标/第三梯队 · 该日无全量快照</div>`;
  rows.forEach(([k,label])=>{
    const arr=lb[k]||[];
    if(!arr.length)return;
    h+=`<div class="em-lb-row" data-tier="q"><span class="em-lb-lab"><b class="em-lb-tier">${label}</b></span><div class="em-lb-stocks">`
      +arr.map(s=>`<span class="em-lb-stock" title="${s.lianban_num||'?'}板">`
        +`<span class="es-top"><b class="es-name">${s.name||'—'}</b><i class="es-code">${s.code||''}</i><em class="es-badge">${s.lianban_num||'?'}板</em></span>`
        +`<span class="es-bot">${s.zttype?`<small class="es-cp">${s.zttype}</small>`:''}</span></span>`).join('')
      +`</div></div>`;
  });
  return h;
}
function ladderHTML(d){
  if(!d)return '';
  let h='';
  const day=L?.days?.[d];
  if(day&&day.groups&&Object.keys(day.groups).length){
    h+=fullLadderHTML(day);
  }else{
    h+=slimLadderHTML(d);
  }
  // 晋级明细（QX 全历史都有）
  const jd=D.jinji?.[d]||{};
  let jh='';
  const ord=[['1','1→2'],['2','2→3'],['3','3→4'],['top','最高标'],['lb','连板']];
  ord.forEach(([k,label])=>{
    const v=jd[k]; if(!v)return;
    const rate=v.jinjilv!=null?fx(v.jinjilv,1)+'%':'—';
    jh+=`<div class="em-jj"><span>${label}</span><b>${rate}</b>`
      +`<i>${v.jinji??'—'}/${v.all??'—'}</i></div>`;
  });
  if(jh)h+=`<div class="em-jj-row">${jh}</div>`;
  return h;
}

function showLadder(d,force){
  if(!D||!d)return;
  if(!force&&d===ladderDate)return;
  ladderDate=d;
  const title=document.getElementById('emLadderDate'),body=document.getElementById('emLadderBody');
  if(title)title.textContent=d;
  if(body)body.innerHTML=ladderHTML(d);
  syncDateCtl(d);
  focusDaily(d); // 上下同步：日线图定位到同一交易日
}

/* 日期切换＝跳到吸附后的交易日（唯一驱动连板梯队的入口） */
function jumpDay(v){
  const d=snapDay(String(v||'')); if(!d)return;
  showLadder(d,true);
}
function stepDay(dir){
  const days=TRADE_DAYS(),i=days.indexOf(ladderDate);
  if(i<0)return;
  const j=i+dir;
  if(j<0||j>=days.length)return;
  showLadder(days[j],true);
}

function bindLadder(){
  const panel=document.getElementById('emLadder'); if(!panel)return;
  const toggle=document.getElementById('emLadderToggle');
  let open=true;
  if(toggle)toggle.addEventListener('click',()=>{
    open=!open;panel.classList.toggle('folded',!open);
    toggle.textContent=open?'收起 ▴':'展开连板梯队 ▾';
  });
  // 日期控件：◀ / ▶ 按交易日步进，选择器吸附到最近交易日
  const prev=document.getElementById('emDatePrev'),next=document.getElementById('emDateNext'),pick=document.getElementById('emDatePick');
  if(prev)prev.addEventListener('click',()=>stepDay(-1));
  if(next)next.addEventListener('click',()=>stepDay(1));
  if(pick){
    pick.min=D.dates[0]; pick.max=D.asof;
    pick.addEventListener('change',e=>jumpDay(e.target.value));
  }
  // 注意：图上光标不再联动连板梯队——crosshair 只显示该日数值
  // 默认显示全量快照的最新日（当日全量梯队）；无快照才回退日线末日的精简版
  const lk=L?.days?Object.keys(L.days).sort():[];
  showLadder(lk.length?lk[lk.length-1]:D.asof,true);
}

function render(){
  const box=document.getElementById('emotionWrap'); if(!box)return;
  // 布局（2026-12-09）：当日分时在上 → 历史日线在中 → 连板梯队在下
  box.innerHTML=cards()
    +`<div class="em-panel em-min-panel"><div class="em-ph"><span>情绪指数 · 当日分时</span><span class="em-m">${I.date||''}</span></div>`
    +`<canvas id="emMinCanvas"></canvas><div class="em-hint" id="emMinHint"></div></div>`
    +`<div class="em-panel em-daily-panel"><div class="em-ph"><span>情绪指数 · 历史日线</span>${selectHTML()}</div>`
    +`<div id="emDailyChart" class="em-lwc"></div><div class="em-hint" id="emDailyHint"></div></div>`
    +`<div class="em-panel em-ladder" id="emLadder"><div class="em-ph">`
    +`<span>连板梯队 · <span id="emLadderDate"></span></span>`
    +`<span class="em-datectl"><button class="em-dbtn" id="emDatePrev" title="上一交易日">◀</button>`
    +`<input type="date" id="emDatePick" class="em-datepick" aria-label="选择连板梯队日期">`
    +`<button class="em-dbtn" id="emDateNext" title="下一交易日">▶</button>`
    +`<button class="em-lb-toggle" id="emLadderToggle">收起 ▴</button></span></div>`
    +`<div class="em-ladder-body" id="emLadderBody"></div></div>`
    +platesHTML()
    +`<div class="em-note">口径：分时来自 getQxliveByDate（09:15→15:00 逐分钟，257 点，收盘后为全天曲线；上一交易日曲线＝last_linedata），日频 QX ＝ 当日盘中曲线末值；`
    +`历史日线来自短线侠静态通道（T-1 收盘，与旧接口 getChartByQingxu 等价）。`
    +`连板梯队由 ◀ / ▶ 或日期选择器切换，非交易日自动吸附到最近交易日；切换时上方历史日线同步定位到该日并钉住十字光标显示数值，上下指同一天。`
    +`图上光标移动只显示该日数值，不切换连板梯队与日期。`
    +`连板梯队：最近约 250 个交易日显示全量涨停梯队（按板数分组，每票带概念/首封时间，来自短线侠复盘接口 getFupanByYidong；当日为涨停池快照）；`
    +`更早的历史日回退到 QX 精简梯队（仅最高标/次高标/第三梯队 + 题材）。`
    +`本页只做可视化，冰点判定见复盘 skill 第 1.5 步。</div>`;
  document.getElementById('emField').addEventListener('change',e=>{field=e.target.value;setDailyData();});
  initDaily(); drawMinute(); bindLadder();
}

export function mount(){
  if(mounted)return Promise.resolve();
  mounted=true;
  return Promise.all([
    fetchJSON('./emotion/daily.json',d=>!!(d&&d.dates&&d.fields)),
    fetchJSON('./emotion/intraday.json',d=>!!(d&&d.times&&d.fields)),
    fetchJSON('./emotion/ladders.json',d=>!!(d&&d.days)),
  ]).then(([d,i,l])=>{D=d;I=i;L=l;render();});
}

export function redraw(){ if(mounted&&D&&I){if(chart)chart.applyOptions({width:document.getElementById('emDailyChart')?.clientWidth||900});drawMinute();} }
