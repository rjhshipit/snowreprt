import {amount,conditionGlyph,weatherCondition} from './weather-rows.js';
import {escapeHtml as esc} from './directory.js';
const fields={temperature_2m:'°C',weather_code:'wmo code',snowfall:'cm',wind_speed_10m:'km/h'};
const HOUR=3600000;

export function nextHours(data,now=Date.now()){
  const h=data?.hourly;
  if(!h?.time||!data.timezone)return [];
  const start=h.time.findIndex(t=>t*1000<=now&&now<t*1000+HOUR);
  if(start<0)return [];
  const slice=h.time.slice(start,start+24);
  if(slice.length!==24||!slice.every((v,i)=>v===slice[0]+i*3600))return [];
  return slice.map((t,i)=>({t,...Object.fromEntries(Object.keys(fields).map(k=>[k,h[k]?.[start+i]]))}));
}
export function setupHourly(r,isImperial){
  const host=document.getElementById('hourly-view'),key='sr-hourly-'+r.id;
  let data=r.hourlySeed,chosen=0,pending=false,visible=false,failed=false,lastAttempt=0,windowStart=0;
  try{const saved=JSON.parse(localStorage.getItem(key));if(saved&&(!data||Date.parse(saved.fetchedAt)>Date.parse(data.fetchedAt)))data=saved;}catch{}
  function render(){
    const hours=nextHours(data),imperial=isImperial();
    if(!hours.length){host.innerHTML='<p class="wx-empty">'+(pending?'Retrieving hourly weather…':failed?'Hourly weather is unavailable for this resort.':'Hourly weather loads at this forecast point.')+'</p>'+(failed?'<button class="fc-action" type="button" data-hour-retry>Retry hourly forecast</button>':'');return;}
    const index=hours[0].t;
    if(windowStart&&windowStart!==index)chosen=Math.max(0,Math.min(23,chosen-Math.round((index-windowStart)/3600)));
    windowStart=index;
    const format=(t,opts)=>new Date(t*1000).toLocaleString('en-GB',{timeZone:data.timezone,...opts});
    if(!host.querySelector('input')){
      host.innerHTML='<div class="hour-panel"><div class="hour-current" aria-live="off"></div><div class="hour-controls"><button type="button" data-step="-1" aria-label="Previous hour">‹</button><div><input type="range" min="0" max="23" step="1" value="0" aria-label="Select forecast hour"><div class="hour-ticks" aria-hidden="true"></div></div><button type="button" data-step="1" aria-label="Next hour">›</button></div></div><p class="hour-note wx-meta"></p>';
    }
    const h=hours[chosen],label=format(h.t,{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZoneName:'short'});
    const time=format(h.t,{hour:'2-digit',minute:'2-digit'}),date=format(h.t,{weekday:'short',day:'numeric',month:'short'});
    host.querySelector('.hour-current').innerHTML='<div class="hour-clock"><strong>'+time+'</strong><small>'+esc(date)+'</small></div><div class="hour-weather"><span aria-hidden="true">'+conditionGlyph(h.weather_code)+'</span><div><b>'+amount(h.temperature_2m,'temp',imperial)+'°</b><small>'+weatherCondition(h.weather_code)+'</small></div></div><div><small>Snowfall</small><b>'+amount(h.snowfall,'snow',imperial)+(imperial?' in':' cm')+'</b></div><div><small>Wind</small><b>'+amount(h.wind_speed_10m,'wind',imperial)+(imperial?' mph':' km/h')+'</b></div>';
    const slider=host.querySelector('input');slider.value=chosen;slider.setAttribute('aria-valuetext',label+', '+weatherCondition(h.weather_code));
    host.querySelector('.hour-ticks').innerHTML=[0,6,12,18,23].map(i=>'<span>'+format(hours[i].t,{hour:'2-digit',minute:'2-digit'})+'</span>').join('');
    host.querySelector('[data-step="-1"]').disabled=chosen===0;host.querySelector('[data-step="1"]').disabled=chosen===23;
    host.querySelector('.hour-note').textContent='Resort local time · '+data.timezone.replaceAll('_',' ')+' · Retrieved '+format(Date.parse(data.fetchedAt)/1000,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+(failed?' · Live update unavailable.':'');
  }
  async function update(force=false){
    if(pending||document.hidden||!visible)return;
    render();
    if(!force&&(Date.now()-lastAttempt<15*60000||(nextHours(data).length&&Date.now()-Date.parse(data.fetchedAt)<HOUR)))return;
    lastAttempt=Date.now();pending=true;failed=false;render();
    const p=new URLSearchParams({latitude:r.lat,longitude:r.lon,timezone:'auto',timeformat:'unixtime',forecast_hours:48,hourly:Object.keys(fields).join(',')});
    if(Number.isFinite(r.elevation))p.set('elevation',r.elevation);
    try{
      const res=await fetch('https://api.open-meteo.com/v1/forecast?'+p,{signal:AbortSignal.timeout(14000)});
      if(!res.ok)throw Error();
      const raw=await res.json(),v={timezone:raw.timezone,hourly:raw.hourly,fetchedAt:new Date().toISOString()};
      if(!Object.entries(fields).every(([k,unit])=>raw.hourly_units?.[k]===unit&&raw.hourly[k]?.length===raw.hourly.time.length)||!nextHours(v).length)throw Error();
      data=v;try{localStorage.setItem(key,JSON.stringify(data));}catch{}
    }catch{failed=true;}finally{pending=false;render();}
  }
  host.addEventListener('input',e=>{if(e.target.type==='range'){chosen=Number(e.target.value);render();}});
  host.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.hasAttribute('data-hour-retry'))update(true);else if(b.dataset.step){chosen=Math.max(0,Math.min(23,chosen+Number(b.dataset.step)));render();}});
  const observer=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;if(visible)update();},{rootMargin:'240px'});
  observer.observe(host);render();setInterval(()=>update(),60000);document.addEventListener('visibilitychange',()=>update());
  return {render};
}
