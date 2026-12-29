/* 韭研公社 AI 实时异动 · 列表页
   数据：anomaly/index.json + anomaly/<date>.json
        由 ~/.workbuddy/skills/qm-board-build/scripts/jyg_anomaly_webgen.py 生成
   交互：与量化主列表一致——本页只展示列表，点击行进入 anomaly-detail.html 看日线与详情
   口径：异动含 ST/北交/20cm，与 clean 涨停不混比；board_span 为区间累计非连板；
        summary 是二手 AI 解读，仅作线索、不进结论层。 */
import {fmt, cls, sgn, fetchJSON} from './util.js';

const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const qs=new URLSearchParams(location.search);
let IDX=null, DAY=null, rows=[], modeFilter='all', query='', tag='all', sort='time';

function syncUrl(){
  const q=new URLSearchParams();
  if(DAY&&DAY.date)q.set('date',DAY.date);
  const sc=qs.get('sharecode');if(sc)q.set('sharecode',sc);
  history.replaceState(history.state,'',location.pathname+(q.toString()?'?'+q.toString():''));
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
  dsel.onchange=()=>loadDay(dsel.value);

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
    if(query&&!((x.name+x.code+(x.sector_tag||'')+(x.l1||'')+(x.l2||'')+(x.summary||'')).toLowerCase().includes(query)))return false;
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
    const sum=(x.summary||'').replace(/\s+/g,' ').trim();
    return `<tr data-code="${x.code}">
      <td>${x.is_zt?'<span class="badge A">涨停</span> ':''}${esc(x.name)}<br><span style="color:var(--ink3);font-size:10px">${x.code} · ${x.symbol}</span></td>
      <td class="mono">${pct}</td><td class="mono">${x.anomaly_time||'—'}</td>
      <td>${x.board_span==='—'?'—':esc(x.board_span)}</td>
      <td style="max-width:130px;overflow:hidden;text-overflow:ellipsis" title="${esc(tagTxt+' / '+x.l2)}">${esc(tagTxt)}</td>
      <td class="mono">${x.amt_yi==null?'—':fmt(x.amt_yi,2)}</td>
      <td class="mono">${x.turn==null?'—':fmt(x.turn,1)+'%'}</td>
      <td style="max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink3);font-size:11px" title="${esc(sum)}">${esc(sum.slice(0,64))||'—'}</td></tr>`;
  }).join('')||'<tr><td colspan="8" style="text-align:center;color:var(--ink3);padding:26px 0">无匹配异动票</td></tr>';
}

function openDetail(code){
  const q=new URLSearchParams({date:DAY.date,code});
  if(modeFilter!=='all')q.set('f',modeFilter);
  if(tag!=='all')q.set('tag',tag);
  if(query)q.set('q',query);
  if(sort!=='time')q.set('sort',sort);
  const sc=qs.get('sharecode');if(sc)q.set('sharecode',sc);
  window.open('./anomaly-detail.html?'+q.toString(),'_blank','noopener');
}

document.getElementById('anBody').addEventListener('click',e=>{
  const tr=e.target.closest('tr[data-code]');
  if(tr&&DAY)openDetail(tr.dataset.code);
});

async function loadDay(date){
  DAY=await fetchJSON('./anomaly/'+date+'.json',d=>!!(d&&Array.isArray(d.items)));
  renderKpis();setupControls();renderList();syncUrl();
}

(async()=>{
  try{
    IDX=await fetchJSON('./anomaly/index.json',d=>!!(d&&Array.isArray(d.dates)&&d.dates.length));
    const date=/^\d{4}-\d{2}-\d{2}$/.test(qs.get('date')||'')?qs.get('date'):IDX.latest;
    // 兼容旧直达链接 anomaly.html?date=&code=
    if(/^\d{6}$/.test(qs.get('code')||'')){
      const q=new URLSearchParams(qs);q.set('date',date);
      location.replace('./anomaly-detail.html?'+q.toString());return;
    }
    await loadDay(date);
  }catch(e){
    document.getElementById('anSub').textContent='数据载入失败：'+e.message+'（请先跑 jyg_anomaly_fetch.py 与 jyg_anomaly_webgen.py）';
  }
})();
