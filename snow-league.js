import {escapeHtml as esc} from './directory.js';
import {datesForWeek} from './week.js';

const HOUR=3600000;
const number = value => new Intl.NumberFormat('en-GB',{maximumFractionDigits:1}).format(value);
const snow = (v,imperial) => number(imperial?v/2.54:v);
const stamp = date => new Date(date).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const day = iso => new Date(iso+'T12:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});

function complete(r) {
  return !!r.zone && Number.isFinite(Date.parse(r.fetched)) && r.dates?.length===7 && r.snow?.length===7 && r.snow.every(v=>Number.isFinite(v)&&v>=0) &&
    r.dates.every((v,i)=>Number.isFinite(Date.parse(v))&&(!i||Date.parse(v)-Date.parse(r.dates[i-1])===86400000));
}
export function leagueView(rows,{imperial=false,country='',limit=10,now=Date.now()}={}) {
  const candidates=rows.filter(r=>complete(r)&&(!country||r.country===country));
  const current=candidates.filter(r=>r.dates[0]===datesForWeek(r.zone,now)[0]);
  const archived=!current.length;
  // Never mix an archived total with the current standings.
  const newestStart=archived?candidates.map(r=>r.dates[0]).sort().at(-1):null;
  const ranked=(archived?candidates.filter(r=>r.dates[0]===newestStart):current)
    .map(r=>({...r,total:r.snow.reduce((a,b)=>a+b,0)})).sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name));
  if(!ranked.length)return {html:'<p class="wx-empty">No complete seven-day forecasts for this selection.</p>',note:'',count:0};
  const unit=imperial?'in':'cm', unitName=imperial?'inches':'centimetres';
  const sameDates=ranked.every(r=>r.dates[0]===ranked[0].dates[0]);
  const headings=ranked[0].dates.map((iso,i)=>sameDates?new Date(iso+'T12:00Z').toLocaleDateString('en-GB',{weekday:'short',timeZone:'UTC'}):(i===0?'Today':'Day '+(i+1)));
  const max=ranked[0].total||1;
  const body=ranked.slice(0,limit).map((r,i)=>'<tr><td class="league-rank">'+(i+1)+'</td><th scope="row"><a href="'+esc(r.path)+'">'+esc(r.name)+'</a><small>'+esc(r.country)+'</small></th><td class="league-total"><strong>'+snow(r.total,imperial)+' <small>'+unit+'</small></strong><span><i style="width:'+100*r.total/max+'%"></i></span></td>'+r.snow.map((v,j)=>'<td class="league-day"><span data-depth="'+(v>=10?3:v>=3?2:v>0?1:0)+'" title="'+esc(day(r.dates[j]))+' · '+snow(v,imperial)+' '+unit+'">'+snow(v,imperial)+'</span></td>').join('')+'</tr>').join('');
  const html='<div class="league-overflow" tabindex="0" aria-label="Snowfall standings and seven daily amounts"><table class="league-table"><caption class="sr-only">Forecast snowfall ranked highest first, daily amounts in '+unitName+'</caption><thead><tr><th scope="col">Rank</th><th scope="col">Resort</th><th scope="col">7-day total</th>'+headings.map(s=>'<th class="league-day" scope="col">'+s+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
  const window=sameDates?day(ranked[0].dates[0])+' – '+day(ranked[0].dates[6]):'Seven local days at each resort';
  const oldest=Math.min(...ranked.map(r=>Date.parse(r.fetched)));
  return {html,count:ranked.length,note:(archived?'Archived forecast · ':'')+window+' · '+ranked.length+' resorts ranked · Daily snow in '+unitName+' · Oldest forecast retrieved '+stamp(oldest)};
}

export function startLeague(host,rows) {
  const country=host.querySelector('select'), more=host.querySelector('[data-league-more]'), status=host.querySelector('[data-league-status]');
  let expanded=false,imperial=false,busy=false,checked=0;
  try{
    imperial=JSON.parse(localStorage.getItem('sr-imperial'))===true;
    const cached=JSON.parse(localStorage.getItem('sr-league-v1'))||{};
    for(const r of rows){const next=cached[r.id];if(next&&complete(next)&&Date.parse(next.fetched)>Date.parse(r.fetched))Object.assign(r,next);}
  }catch{}
  function draw(){
    const v=leagueView(rows,{country:country.value,limit:expanded?Infinity:10,imperial});
    host.querySelector('[data-league-table]').innerHTML=v.html;
    host.querySelector('[data-league-note]').textContent=v.note;
    more.hidden=v.count<=10;more.textContent=expanded?'Show top 10':'Show all '+v.count+' resorts';
    more.setAttribute('aria-expanded',String(expanded));
  }
  async function update(){
    if(busy||document.hidden||host.hidden||document.body.dataset.page!=='7-day'||Date.now()-checked<15*60000)return;
    checked=Date.now();draw();
    const needs=rows.filter(r=>!complete(r)||r.dates[0]!==datesForWeek(r.zone)[0]||Date.now()-Date.parse(r.fetched)>3*HOUR);
    if(!needs.length)return;
    busy=true;status.textContent='Updating forecasts…';let failed=false;
    for(let i=0;i<needs.length;i+=12){
      const batch=needs.slice(i,i+12);
      const p=new URLSearchParams({latitude:batch.map(r=>r.lat).join(','),longitude:batch.map(r=>r.lon).join(','),elevation:batch.map(r=>r.elevation??'nan').join(','),timezone:'auto',forecast_days:7,daily:'snowfall_sum'});
      try{
        const response=await fetch('https://api.open-meteo.com/v1/forecast?'+p,{signal:AbortSignal.timeout(10000)});
        if(!response.ok)throw Error();
        const raw=await response.json(), list=Array.isArray(raw)?raw:[raw];
        if(list.length!==batch.length)throw Error();
        list.forEach((v,j)=>{
          const next={dates:v.daily?.time,snow:v.daily?.snowfall_sum,zone:v.timezone,fetched:new Date().toISOString()};
          if(v.daily_units?.snowfall_sum==='cm'&&complete(next)&&next.dates[0]===datesForWeek(next.zone)[0])Object.assign(batch[j],next);
          else failed=true;
        });
      }catch{failed=true;}
    }
    try{localStorage.setItem('sr-league-v1',JSON.stringify(Object.fromEntries(rows.map(({id,dates,snow,zone,fetched})=>[id,{dates,snow,zone,fetched}]))));}catch{}
    busy=false;status.textContent=failed?'Some forecasts could not refresh. Retrieval dates are shown above.':'';draw();
  }
  more.onclick=()=>{expanded=!expanded;draw();};
  country.onchange=()=>{expanded=false;draw();};
  window.addEventListener('snowreport-units',e=>{imperial=e.detail;draw();});
  document.addEventListener('visibilitychange',update);
  setInterval(update,60000);
  draw();update();
}
