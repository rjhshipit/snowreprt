import {readImperial} from './site-header.js';
import {escapeHtml as esc} from './directory.js';
import {getStationObservation} from './observations.js';
const rows=JSON.parse(document.querySelector('#pow-data').textContent);
const host=document.querySelector('#pow-list'), status=document.querySelector('#pow-status');
const country=document.querySelector('#pow-country'), buttons=[...document.querySelectorAll('[data-mode]')];
const hour=3600000, stamp=s=>new Date(s).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'UTC'})+' UTC';
let imperial=readImperial();
let mode='incoming', revision=0, busy=false;
const n=v=>new Intl.NumberFormat('en-GB',{maximumFractionDigits:1}).format(v);
function relevant(){return rows.filter(r=>!country.value||r.country===country.value);}
function current(r,m){
  if(m==='incoming'){const x=r.incoming;return Number.isFinite(x?.snow72hCm)&&Math.abs(Date.parse(x.start)-Date.now())<=6*hour&&Date.parse(x.end)-Date.parse(x.start)===72*hour;}
  const x=r.observed,end=Date.parse(x?.periodEnd);return Number.isFinite(x?.snow24hCm)&&end<=Date.now()&&Date.now()-end<=(x.source==='Japan Meteorological Agency'?3:36)*hour;
}
function render(){
  const incoming=mode==='incoming', field=incoming?'snow72hCm':'snow24hCm';
  let list=relevant().filter(r=>current(r,mode));
  if(incoming&&list.length){const latest=Math.max(...list.map(r=>Date.parse(r.incoming.start)));list=list.filter(r=>Date.parse(r.incoming.start)===latest);}
  const covered=list.length;
  list=list.filter(r=>r[mode][field]>0);
  list.sort((a,b)=>b[mode][field]-a[mode][field]||a.name.localeCompare(b.name));
  buttons.forEach(b=>b.setAttribute('aria-pressed',String(mode===b.dataset.mode)));
  const window=incoming&&list.length?' Forecast window '+stamp(list[0].incoming.start)+' – '+stamp(list[0].incoming.end)+'.':'';
  status.textContent=(busy?'Updating… ':'')+n(list.length)+' resorts with '+(incoming?'snow forecast':'fresh snow reported')+' out of '+n(covered)+' current '+(incoming?'forecasts':'station reports')+'. Ranked by snowfall.'+window;
  if(!list.length){
    host.innerHTML='<p class="wx-empty">'+(covered?'No positive snowfall in the current '+(incoming?'forecasts.':'station reports.'):busy?'Checking for current data.':'No current data for this selection.')+'</p>';return;
  }
  const body=list.map(r=>{
    const o=r[mode];
    const detail=incoming?(Number.isFinite(r.elevation)?n(imperial?Math.round(r.elevation*3.28084):r.elevation)+(imperial?' ft':' m')+' forecast point':'Resort forecast point'):'<a href="'+esc(o.sourceUrl||r.path)+'">'+esc(o.station||o.source)+'</a><small>'+esc(stamp(o.periodEnd))+'</small>';
    return '<tr><th scope="row"><a href="'+esc(r.path)+'">'+esc(r.name)+'</a><small>'+esc([r.area,r.country].filter(Boolean).join(' · '))+'</small></th><td class="snow-value">'+n(imperial?o[field]/2.54:o[field])+(imperial?' in':' cm')+'</td><td>'+detail+'</td></tr>';
  }).join('');
  host.innerHTML='<div class="wx-scroll"><table class="wx-table"><thead><tr><th>Resort</th><th>'+(incoming?'Forecast snow':'Reported snow')+'</th><th>'+(incoming?'Elevation':'Station &amp; period end')+'</th></tr></thead><tbody>'+body+'</tbody></table></div>';
}
function restore(r){try{const row=JSON.parse(localStorage.getItem('sr-72h-'+r.id));if(row&&(!r.incoming||Date.parse(row.start)>Date.parse(r.incoming.start)))r.incoming=row;}catch{}}
rows.forEach(restore);
const checked=new Map();
async function update(){
  const ticket=++revision;busy=false;render();
  const possible=relevant();
  const signature=mode+'-'+country.value;
  if(Date.now()-(checked.get(signature)||0)<45*60000)return;

  if(mode==='observed'){
    busy=true;render();
    await Promise.all(possible.map(async r=>{
      const newer=await getStationObservation(r.id).catch(()=>null);
      if(newer && Number.isFinite(newer.snow24hCm)&&Date.parse(newer.periodEnd)>(Date.parse(r.observed?.periodEnd)||0))r.observed=newer;
    }));
  }else{
    const endOfHour=Math.ceil(Date.now()/hour)*hour;
    const list=possible.filter(r=>Date.parse(r.incoming?.start)!==endOfHour && Number.isFinite(r.lat) && Number.isFinite(r.lon));
    busy=list.length>0;render();
    for(let i=0;i<list.length&&ticket===revision;i+=24){
      const batch=list.slice(i,i+24);
      const p=new URLSearchParams({latitude:batch.map(r=>r.lat).join(','),longitude:batch.map(r=>r.lon).join(','),elevation:batch.map(r=>Number.isFinite(r.elevation)?r.elevation:'nan').join(','),hourly:'snowfall',timeformat:'unixtime',timezone:'GMT',forecast_hours:74});
      try{const res=await fetch('https://api.open-meteo.com/v1/forecast?'+p,{signal:AbortSignal.timeout(10000)});if(!res.ok)throw Error();const raw=await res.json();const result=Array.isArray(raw)?raw:[raw];
        result.forEach((v,k)=>{const first=v.hourly?.time?.indexOf(endOfHour/1000+3600);if(first==null||first<0||v.hourly_units?.snowfall!=='cm')return;const snow=v.hourly.snowfall.slice(first,first+72);if(snow.length!==72||!snow.every((cm,i)=>Number.isFinite(cm)&&cm>=0&&v.hourly.time[first+i]===endOfHour/1000+(i+1)*3600))return;
          const row={start:new Date(endOfHour).toISOString(),end:new Date(endOfHour+72*hour).toISOString(),snow72hCm:snow.reduce((a,b)=>a+b,0)};batch[k].incoming=row;try{localStorage.setItem('sr-72h-'+batch[k].id,JSON.stringify(row));}catch{}
        });
      }catch{}
      if(ticket===revision)render();
    }
  }
  if(ticket===revision){busy=false;if(possible.every(r=>current(r,mode)) || mode==='observed')checked.set(signature,Date.now());render();}
}
window.addEventListener('snowreport-units',e=>{imperial=e.detail;render();});
buttons.forEach(b=>b.onclick=()=>{mode=b.dataset.mode;update();});country.onchange=update;
setInterval(()=>{if(!document.hidden&&!busy)update();}, 5*60000);
update();
