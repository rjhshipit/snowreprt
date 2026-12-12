import {dailyTable, amount, weatherCondition, conditionGlyph} from './weather-rows.js';
import {setupHourly} from './resort-hourly.js';
import { weeklyEndpoint, unpackWeek, datesForWeek } from './week.js';
import { escapeHtml as esc, externalUrl } from './directory.js';
import { getStationObservation } from './observations.js';

import {observationHtml, operationsHtml} from './pilot-report.js';

const config = JSON.parse(document.getElementById('wx-point').textContent);
const values = document.getElementById('wx-values');
const status = document.getElementById('wx-status');

const retry = document.getElementById('wx-refresh');
const store = 'sr-week-' + config.id;
let forecast = config.seed;
let imperial = false;
let pending = false;
let failed = false;
let lastAttempt = 0;
try {
  imperial = JSON.parse(localStorage.getItem('sr-imperial')) === true;
  const saved = JSON.parse(localStorage.getItem(store));
  if (saved?.daily?.time?.length === 7 && saved.timezone && Date.parse(saved.fetchedAt) <= Date.now() &&
      (!forecast || Date.parse(saved.fetchedAt) > Date.parse(forecast.fetchedAt))) forecast = saved;
} catch {}
const numbers = new Intl.NumberFormat('en-GB',{maximumFractionDigits:1});
function show(x,kind){
  if (!Number.isFinite(x)) return '—';
  return numbers.format(imperial ? ({snow:x/2.54, temp:x*9/5+32, wind:x*.621371, level:x*3.28084})[kind] : x);
}
const stamp = (s,zone='UTC') => new Date(s).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:zone,timeZoneName:'short'});
const switcher=document.createElement('div');
switcher.className='sr-switch';
switcher.setAttribute('role','group');
switcher.setAttribute('aria-label','Seven-day forecast view');
switcher.innerHTML='<button type="button" aria-pressed="true">Daily</button><button type="button" aria-pressed="false">Detailed</button>';
values.before(switcher);
const [dailyButton,detailButton]=switcher.children;
let detailed=false, periods=null;
function selectView(enabled){
  detailed=enabled;
  dailyButton.setAttribute('aria-pressed',String(!enabled));
  detailButton.setAttribute('aria-pressed',String(enabled));
  if(enabled && (!periods || Date.now()-periods.fetched>=900000))refreshDetail();
  render();
}
dailyButton.onclick=()=>selectView(false);
detailButton.onclick=()=>selectView(true);

function localBlock(zone, now){
  const hour=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',hourCycle:'h23'}).format(now);
  return Math.floor(Number(hour)/6);
}
function mountainGrid(raw,now=Date.now()){
  const h=raw.hourly;
  const dates=datesForWeek(raw.timezone,now);
  const first=localBlock(raw.timezone,now);
  const labels=['Overnight','Morning','Afternoon','Evening'];
  const ranges=['00:00–06:00','06:00–12:00','12:00–18:00','18:00–00:00'];
  const slots=dates.flatMap(date=>[0,6,12,18].map(start=>{
    const indices=[];
    h.time.forEach((time,i)=>{
      const hour=Number(time.slice(11,13));
      if(time.startsWith(date) && hour>=start && hour<start+6)indices.push(i);
    });
    function metric(key,reduce,accumulation=false){
      const data=indices.map(i=>h[key]?.[i+(accumulation?1:0)]);
      return data.length && data.every(Number.isFinite)?reduce(...data):null;
    }
    const sum=(...a)=>a.reduce((v,x)=>v+x,0);
    return {start,snow:metric('snowfall',sum,true),rain:metric('rain',sum,true),
      low:metric('temperature_2m',Math.min),high:metric('temperature_2m',Math.max),
      wind:metric('wind_speed_10m',Math.max),level:metric('freezing_level_height',Math.min),
      code:metric('weather_code',Math.max)};
  })).slice(first);
  const times=slots.map(({start},i)=>'<th scope="col"'+(start===0?' class="day-start"':'')+
    (i===0?' aria-current="time">Now · ':'>')+labels[start/6]+'<small>'+ranges[start/6]+'</small></th>').join('');
  const headings=dates.map((date,i)=>'<th colspan="'+(i===0?4-first:4)+'" scope="colgroup">'+new Date(date+'T12:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'})+'</th>').join('');
  function row(title,cell){
    return '<tr><th scope="row">'+title+'</th>'+slots.map(s=>'<td'+(s.start===0?' class="day-start"':'')+'>'+cell(s)+'</td>').join('')+'</tr>';
  }
  const snow=imperial?'in':'cm',temp=imperial?'°F':'°C';
  return '<div class="snow-grid" tabindex="0" role="region" aria-label="Seven days in six-hour periods"><table><thead><tr><th>Local time</th>'+headings+'</tr><tr><th>Hours</th>'+
    times+'</tr></thead><tbody>'+
    row('Weather',s=>'<span>'+conditionGlyph(s.code)+'</span><small>'+weatherCondition(s.code)+'</small>')+
    row('Snow · '+snow,s=>'<b style="display:block;padding:9px 0;border-radius:4px;background:'+(s.snow>=5?'#125da6;color:white':s.snow>0?'#c6e6ff':'#eef4f7')+'">'+amount(s.snow,'snow',imperial)+'</b>')+
    row('Rain · '+(imperial?'in':'mm'),s=>s.rain==null?'—':numbers.format(imperial?s.rain/25.4:s.rain))+
    row('High · '+temp,s=>show(s.high,'temp'))+row('Low · '+temp,s=>show(s.low,'temp'))+
    row('Max wind · '+(imperial?'mph':'km/h'),s=>show(s.wind,'wind'))+
    row('Freeze min · '+(imperial?'ft':'m'),s=>amount(s.level,'level',imperial))+
    '</tbody></table></div><small>Scroll across for all seven days. Times are local to the resort. Snow and rain totals cover each full period, including hours already passed.</small>';
}
let detailPending=false,detailFailed=false;
async function refreshDetail(){
  if(detailPending)return;
  detailPending=true;
  render();
  try{
    const url=new URL(weeklyEndpoint(config));
    url.searchParams.delete('daily');
    url.searchParams.set('forecast_days','8');
    url.searchParams.set('hourly','snowfall,temperature_2m,wind_speed_10m,weather_code,freezing_level_height,rain');
    const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(14000)});
    if(!response.ok)throw Error();
    const raw=await response.json();
    if(raw.hourly_units?.snowfall!=='cm'||!raw.hourly?.time?.includes(datesForWeek(raw.timezone)[6]+'T18:00'))throw Error();
    periods={raw,fetched:Date.now()};
    detailFailed=false;
  }catch{ detailFailed=true; }
  finally{detailPending=false;if(detailed)render();}
}
function checkDetail(){
  if(detailed && !document.hidden && periods && localBlock(periods.raw.timezone,Date.now())!==localBlock(periods.raw.timezone,periods.fetched))render();
  if(detailed&&!document.hidden&&(detailFailed||!periods||Date.now()-periods.fetched>=900000))refreshDetail();
}
setInterval(checkDetail,60000);
document.addEventListener('visibilitychange',checkDetail);
window.addEventListener('online',checkDetail);

function render(){
  if (config.pilot) {
    document.getElementById('wx-observation').innerHTML=observationHtml(config,imperial);
    document.getElementById('wx-operations').innerHTML=operationsHtml(config);
  }
  if(detailed){
    const scroll=values.querySelector('.snow-grid')?.scrollLeft||0;
    values.innerHTML=periods?mountainGrid(periods.raw):'<div class="wx-empty">'+(detailPending?'Loading mountain forecast…':'Could not load detailed weather. Try Refresh forecast or select Daily.')+'</div>';
    if(periods)values.querySelector('.snow-grid').scrollLeft=scroll;
    status.textContent=(periods?'Model forecast · '+show(periods.raw.elevation,'level')+(imperial?' ft':' m')+' · Retrieved '+stamp(periods.fetched,periods.raw.timezone):'')+(detailFailed?' Update delayed. Retrying automatically.':'');
    return;
  }
  const d=forecast?.daily, zone=forecast?.timezone;
  let days;
  try{days=zone && datesForWeek(zone);}catch{}
  const covered=days?.filter(date=>d?.time.includes(date))||[];
  const notice=pending?' Checking live forecast…':failed?' Live update delayed. Retrying automatically.':'';
  const coverage=covered.length && covered.length<7?' Saved coverage through '+covered.at(-1)+'.':'';
  if (!covered.length) {
    values.innerHTML='<div class="wx-empty">'+(pending?'Retrieving this week’s forecast…':'No current seven-day forecast available.')+'</div>';
    status.textContent=forecast?.fetchedAt ? 'Last saved forecast retrieved '+stamp(forecast.fetchedAt)+'.' : 'Forecasts use the mapped mountain location.';
    status.textContent+=notice;
    return;
  }
  values.innerHTML=dailyTable(d,covered,{imperial,today:days[0]});
  status.textContent=(Date.now()-Date.parse(forecast.fetchedAt)>86400000?'Archived model forecast · ':'Model forecast · ')+(Number.isFinite(forecast.elevation)?show(forecast.elevation,'level')+(imperial?' ft':' m')+' · ':'')+'Retrieved '+stamp(forecast.fetchedAt,zone)+' · '+zone.replaceAll('_',' ')+'.'+coverage+notice;
}
async function refresh(){
  if(pending)return;
  lastAttempt=Date.now();pending=true;retry.disabled=true;render();
  try {
    const res=await fetch(weeklyEndpoint(config),{cache:"no-store",signal:AbortSignal.timeout(14000)});
    if(!res.ok)throw Error();
    forecast=unpackWeek(await res.json());
    try{localStorage.setItem(store,JSON.stringify(forecast));}catch{}
    failed=false;
  }catch{
    failed=true;
  }finally{pending=false;retry.disabled=false;render();}
}
const hourly=setupHourly(config,()=>imperial);
window.addEventListener('snowreport-units',e=>{imperial=e.detail;render();hourly.render();});
retry.hidden=false;retry.onclick=()=>detailed?refreshDetail():refresh();render();
refresh();
function checkLive() {
  if (document.hidden || pending) return;
  const rolled = forecast && forecast.daily.time[0] !== datesForWeek(forecast.timezone)[0];
  if (Date.now()-lastAttempt >= (failed || rolled ? 60000 : 900000)) refresh();
}
setInterval(checkLive,60000);
document.addEventListener('visibilitychange',checkLive);
window.addEventListener('online',refresh);

getStationObservation(config.id).then(o=>{
  if(!o)return;
  const old=config.observation;
  const reference = r=>Math.max(...[r?.periodEnd,r?.depthTime].map(x=>Date.parse(x)||0));
  if(reference(o)<reference(old))return;
  if(config.pilot){ config.observation=o; render(); return; }
  let html='';
  if(Number.isFinite(o.snow24hCm)&&o.periodEnd)html+='<p><b>'+numbers.format(o.snow24hCm)+' cm</b> reported snowfall in 24 hours to '+esc(stamp(o.periodEnd))+'.</p>';
  if(Number.isFinite(o.snowDepthCm)&&o.depthTime)html+='<p><b>'+numbers.format(o.snowDepthCm)+' cm</b> measured depth at '+esc(stamp(o.depthTime))+'.</p>';
  if(html)document.getElementById('wx-observation').innerHTML=html+'<p class="wx-meta">'+esc(o.station)+' · <a href="'+externalUrl(o.sourceUrl)+'">'+esc(o.source)+'</a></p>';
}).catch(()=>{});
