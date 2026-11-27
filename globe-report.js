import { getStationObservation } from './observations.js';
import { escapeHtml } from './directory.js';

const stamp=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'UTC'});
const valid=(value,time)=>Number.isFinite(value) && Date.now()>=Date.parse(time) && Date.now()-Date.parse(time)<=36*3600000;

export function createGlobeReport(summary, format) {
  const card=document.getElementById('atlas-report-card');
  const destinations=JSON.parse(document.getElementById('globe-reports')?.textContent||'{}');
  let selected=null;
  const checked=new Map();
  function draw() {
    card.hidden=!selected;
    document.getElementById('overview').toggleAttribute('data-selected',!!selected);
    if(!selected)return;
    const info=destinations[selected.id]||{}, model=summary(selected.id), station=info.observation||{};
    const fresh=valid(station.snow24hCm,station.periodEnd);
    const measuredDepth=valid(station.snowDepthCm,station.depthTime);
    const reportPath=info.path||'/7-day/?resort='+encodeURIComponent(selected.id);
    const nameLink=card.querySelector('.globe-report-name');
    nameLink.textContent=selected.name;
    nameLink.href=reportPath;
    card.querySelector('.globe-report-link').href=reportPath;
    card.querySelector('.globe-report-place').textContent=[selected.area,selected.country].filter(Boolean).join(' · ');
    const rows=[
      ['Snow · last 24h',format(fresh?station.snow24hCm:model?.snow,'snow'),fresh?'Reported':'Modelled'],
      ['Snow · next 24h',format(model?.nextSnow,'snow'),'Forecast'],
      ['Snow depth',format(measuredDepth?station.snowDepthCm:model?.depth,'depth'),measuredDepth?'Measured':'Modelled'],
      ['Air temperature',format(model?.temp,'temp'),'Modelled']
    ];
    card.querySelector('dl').innerHTML=rows.map(([label,value,source])=>'<div><dt>'+escapeHtml(label)+'</dt><dd>'+escapeHtml(value)+'</dd><small>'+source+'</small></div>').join('');
    const notes=[];
    if(fresh||measuredDepth)notes.push((station.station||station.source)+' · '+stamp.format(new Date(fresh?station.periodEnd:station.depthTime))+' UTC');
    if(model?.asOf)notes.push((model.current?'Weather model':'Saved weather model')+' · '+format(selected.elevation,'elevation')+' · '+stamp.format(model.asOf*1000)+' UTC');
    card.querySelector('.globe-report-time').textContent=notes.join(' / ')||'Weather data is currently unavailable.';
  }
  function select(r) {
    selected=r;draw();
    if(!r||!destinations[r.id]||Date.now()-(checked.get(r.id)||0)<1800000)return;
    checked.set(r.id,Date.now());
    getStationObservation(r.id).then(o=>{
      if(!o)return;
      const info=destinations[r.id];
      const newest=row=>Math.max(Date.parse(row?.periodEnd)||0,Date.parse(row?.depthTime)||0);
      if(newest(o)>newest(info.observation))info.observation=o;
      if(selected?.id===r.id)draw();
    }).catch(()=>{});
  }
  return {select,refresh:draw};
}
