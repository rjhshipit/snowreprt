import { escapeHtml as esc } from './directory.js';
import { getStationObservation } from './observations.js';

const entries = JSON.parse(document.getElementById('home-observations').textContent);
const host = document.querySelector('.wx-home-readings');
const date = new Intl.DateTimeFormat('en-GB', {day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'UTC'});
const number = new Intl.NumberFormat('en-GB', {maximumFractionDigits:1});
function render() {
  const now=Date.now();
  const current=entries.filter(({observation:o})=>{
    const age=now-Date.parse(o.periodEnd);
    return Number.isFinite(o.snow24hCm) && age>=0 && age<=(o.source==='Japan Meteorological Agency'?3:36)*3600000;
  }).sort((a,b)=>b.observation.snow24hCm-a.observation.snow24hCm);
  host.innerHTML=current.slice(0,4).map(({path,name,observation:o})=>
    '<a href="'+esc(path)+'"><small>'+esc(o.station||o.source)+'</small><b>'+esc(name)+'</b><strong>'+number.format(o.snow24hCm)+' cm</strong><span>24h to '+esc(date.format(new Date(o.periodEnd)))+' UTC</span></a>'
  ).join('') || '<p>No comparable recent station totals are available.</p>';
}
render();
Promise.all(entries.map(async r=>{
  const o=await getStationObservation(r.id).catch(()=>null);
  if(o && Number.isFinite(o.snow24hCm) && Date.parse(o.periodEnd)>Date.parse(r.observation.periodEnd)) r.observation=o;
})).then(render);
