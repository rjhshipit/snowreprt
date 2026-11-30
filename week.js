import {dailyTable} from './weather-rows.js';
import {escapeHtml as esc, externalUrl, photoTag, photoCaption, suggestions} from './directory.js';
import {icon} from './icons.js';

const metrics=['snowfall_sum','temperature_2m_min','temperature_2m_max','wind_speed_10m_max','weather_code'];
const finite=Number.isFinite, hour=3600000, DAY=86400000;
const dateOf=iso=>new Date(iso+'T12:00:00Z');
const dayLabel=(iso,opts)=>dateOf(iso).toLocaleDateString('en-GB',{...opts,timeZone:'UTC'});
function localToday(zone, now=Date.now()){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const get=k=>parts.find(p=>p.type===k).value;
  return [get('year'),get('month'),get('day')].join('-');
}
export function datesForWeek(zone,now=Date.now()){
  const t=+dateOf(localToday(zone,now));
  return Array.from({length:7},(_,i)=>new Date(t+i*DAY).toISOString().slice(0,10));
}
export function weeklyEndpoint(r){
  const p=new URLSearchParams({latitude:r.lat,longitude:r.lon,timezone:'auto',forecast_days:7,
    daily:[...metrics,'precipitation_probability_max','wind_direction_10m_dominant'].join(','),hourly:'freezing_level_height'});
  if(finite(r.elevation))p.set('elevation',r.elevation);
  return 'https://api.open-meteo.com/v1/forecast?'+p;
}
export function unpackWeek(raw) {
  const d=raw.daily, units=raw.daily_units;
  if(!raw.timezone || d?.time?.length!==7 || !metrics.every(key=>d[key]?.length===7)
    ||units?.snowfall_sum!=='cm'||units.temperature_2m_min!=='°C'||units.wind_speed_10m_max!=='km/h')
    throw Error('Incomplete weekly forecast');
  if(!d.time.every((date,i)=>date===datesForWeek(raw.timezone)[i]))throw Error('Forecast dates do not cover this week');
  const groups=new Map(d.time.map(date=>[date,[]]));
  if(raw.hourly_units?.freezing_level_height==='m')
    raw.hourly.time.forEach((time,i)=>groups.get(time.slice(0,10))?.push(raw.hourly.freezing_level_height[i]));
  const means=[...groups.values()].map(a=>a.length>=23&&a.every(finite)?Math.round(a.reduce((n,v)=>n+v,0)/a.length):null);
  return {fetchedAt:new Date().toISOString(),timezone:raw.timezone,elevation:raw.elevation,daily:{...d,freezing_level_height_mean:means}};
}

export function createWeek({rows,lookup,navigate,permalink,seed,reading,format,units,number}) {
  const body=document.getElementById('week-body'),input=document.getElementById('week-query'),options=document.getElementById('week-options');
  const league=document.getElementById('week-league');
  let current=null, record=null, message='', pending=null, choice=-1, found=[], lastChecked=0;
  function cached(id) {
    let local;
    try{local=JSON.parse(localStorage.getItem('sr-week-'+id));}catch{}
    return [local,seed[id]].filter(item=>item?.daily?.time?.length===7 && item.timezone && finite(Date.parse(item.fetchedAt)))
      .sort((a,b)=>Date.parse(b.fetchedAt)-Date.parse(a.fetchedAt))[0];
  }
  function draw(){
    if(!current)return;
    const r=current, d=record?.daily, zone=record?.timezone, dates=zone?datesForWeek(zone):[];
    const indices=dates.map(date=>d?.time.indexOf(date)??-1);
    const hasData=indices.some(i=>i>=0);
    const amounts=indices.map(i=>d?.snowfall_sum?.[i]), total=amounts.length===7&&amounts.every(finite)?amounts.reduce((n,v)=>n+v,0):null;
    const elevation=record?.elevation??r.elevation;
    const place=[r.country,r.area].filter(Boolean).join(' / ');
    const weekRange=dates.length?dayLabel(dates[0],{day:'numeric',month:'short'})+' – '+dayLabel(dates[6],{day:'numeric',month:'short',year:'numeric'}):'';
    const fetched=record?new Date(record.fetchedAt).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:zone}):'';
    const method=finite(elevation)?'Forecast elevation '+format(elevation,'elevation'):'Resort location';
    body.innerHTML='<div class="week-hero" data-picture>'+photoTag(r,true)+'<div class="week-shade"></div><div class="week-identity"><p>'+esc(place)+'</p><h2>'+esc(r.name)+'</h2><span>'+icon('mountain')+esc(method)+'</span></div>'+
      (finite(total)?'<div class="week-total"><strong>'+number(total,'snow')+'<small>'+units('snow')+'</small></strong><span>7-day snowfall</span></div>':'')+
      '<div class="photo-credit">'+photoCaption(r)+'</div></div>'+
      '<div class="week-table-head"><div><h2>Daily forecast</h2><p>'+esc(weekRange)+'</p></div>'+(record?'<span>'+icon('clock')+'Retrieved '+esc(fetched)+'<small>'+esc(zone.replaceAll('_',' '))+'</small></span>':'')+'</div>'+
      (message?'<p class="week-message" role="status">'+esc(message)+(pending?'':' <button type="button" data-week-retry>Retry forecast</button>')+'</p>':'')+
      (hasData?dailyTable(d,dates.filter(date=>d.time.includes(date)),{imperial:units('snow')==='in',today:dates[0]})+
      '<p class="week-note">Snowfall is the amount of new snow forecast for each local calendar day. Freezing level is the daily mean altitude of 0°C air. A dash means the value is unavailable.</p>':'')+
      '<div class="week-links"><a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather by Open-Meteo</a>'+
      (externalUrl(r.official)?'<a href="'+externalUrl(r.official)+'" target="_blank" rel="noopener">Resort website</a>':'')+
      (r.featured?'<button class="text-link" data-open="'+esc(r.id)+'">24-hour snow report</button>':'')+'</div>';
    const guides=Object.entries(reading[r.id]||{});
    if(guides.length)body.insertAdjacentHTML('beforeend','<section class="week-reading"><h3>Guides featuring '+esc(r.name)+'</h3>'+guides.map(([slug,title])=>'<a href="/guides/'+encodeURIComponent(slug)+'/">'+esc(title)+'</a>').join('')+'</section>');
    body.setAttribute('aria-busy',String(!!pending && !hasData));
  }
  async function refresh(){
    if(!current)return;
    pending?.abort();
    const r=current,ctrl=new AbortController();pending=ctrl;lastChecked=Date.now();
    const timer=setTimeout(()=>ctrl.abort(),14000);
    const usable=record && record.daily.time.includes(localToday(record.timezone));
    message=usable?'Checking live forecast…':'Fetching the seven-day forecast…';draw();
    try{
      const response=await fetch(weeklyEndpoint(r),{cache:'no-store',signal:ctrl.signal});
      if(!response.ok)throw Error('Weather feed unavailable');
      const data=unpackWeek(await response.json());
      if(pending!==ctrl)return;
      record=data;message='';
      try{localStorage.setItem('sr-week-'+r.id,JSON.stringify(data));}catch{}
    }catch{
      if(pending!==ctrl)return;
      message=usable?'The live feed is unavailable. Showing the saved forecast for the dates available.':'The forecast feed is unavailable for this resort.';
    }finally{clearTimeout(timer);if(pending===ctrl){pending=null;draw();}}
  }
  function dismiss(){options.hidden=true;choice=-1;input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false');}
  function suggest(){
    if(!input.value.trim()){found=[];dismiss();return;}
    found=suggestions(rows(),input.value);choice=-1;
    input.removeAttribute('aria-activedescendant');
    options.innerHTML=found.map((r,i)=>'<a role="option" id="week-opt-'+i+'" aria-selected="false" href="'+permalink(r.id)+'" data-week-pick="'+esc(r.id)+'"><strong>'+esc(r.name)+'</strong><small>'+esc([r.area,r.country].filter(Boolean).join(', '))+'</small></a>').join('')
      ||'<p>No matching resorts</p>';
    options.hidden=false;input.setAttribute('aria-expanded','true');
  }
  input.addEventListener('input',suggest);input.addEventListener('focus',suggest);input.addEventListener('click',suggest);
  input.addEventListener('keydown',e=>{
    if(e.key==='Escape'){dismiss();return;}
    if(['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault();if(options.hidden)suggest();if(!found.length)return;
      choice=(choice+(e.key==='ArrowDown'?1:-1)+found.length)%found.length;
      [...options.children].forEach((el,i)=>el.setAttribute('aria-selected',String(i===choice)));
      const el=options.children[choice];input.setAttribute('aria-activedescendant',el.id);el.scrollIntoView({block:'nearest'});
    }else if(e.key==='Enter' && !options.hidden && found.length){e.preventDefault();navigate(found[Math.max(0,choice)].id);dismiss();input.blur();}
    else if(e.key==='Tab')dismiss();
  });
  document.addEventListener('click',e=>{
    if(!e.target.closest('.week-picker'))dismiss();
    if(e.target.closest('[data-week-retry]'))refresh();
  });
  function enter(id){
    const next=id?lookup(id):null;
    league.hidden=Boolean(id);
    if(!next){
      pending?.abort();pending=null;current=null;record=null;message='';lastChecked=0;
      input.value='';found=[];dismiss();
      body.setAttribute('aria-busy','false');
      body.innerHTML=id?'<p class="week-message">This resort is unavailable. Search for another resort above.</p>':'';
      return;
    }
    if(current?.id===next.id && Date.now()-lastChecked<hour && (pending || (record && record.daily.time[0]===localToday(record.timezone)))){draw();return;}
    current=next;record=cached(next.id);input.value='';dismiss();
    refresh();
  }
  function checkDay(){
    if(document.hidden || !current || pending || league.hidden===false || !body.getClientRects().length)return;
    const rolled=record && record.daily.time[0]!==localToday(record.timezone);
    if(Date.now()-lastChecked >= (message || rolled ? 60000 : 900000))refresh();
  }
  setInterval(checkDay,60000);
  document.addEventListener('visibilitychange',checkDay);
  window.addEventListener('online',()=>{if(current && !pending && body.getClientRects().length)refresh();});
  return {enter,draw};
}
