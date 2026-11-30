import {dailyTable} from './weather-rows.js';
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
function render(){
  if (config.pilot) {
    document.getElementById('wx-observation').innerHTML=observationHtml(config,imperial);
    document.getElementById('wx-operations').innerHTML=operationsHtml(config);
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
retry.hidden=false;retry.onclick=refresh;render();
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
