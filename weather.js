const HOUR = 3600;
export const UTC_HOUR = () => Math.floor(Date.now() / 3600000) * HOUR;
const finite = Number.isFinite;
export const fresh = record => Boolean(record && record.asOf <= UTC_HOUR() && UTC_HOUR() - record.asOf <= 2 * HOUR);
const sum = values => values.length && values.every(finite) ? values.reduce((a,b) => a+b,0) : null;
export const regions = ['All regions','North America','Europe','Asia','South America','Oceania','Africa'];

export function season(r) {
  // Broad destination planning windows; actual operating dates are set by each resort.
  const south = r.lat < 0;
  if (r.id === 'afriski') return [6,8,'June–August'];
  if (south) return [6,10,'June–October'];
  if (r.id === 'oukaimeden' || r.id === 'gulmarg') return [1,3,'January–March'];
  if (['are','trysil','banff','mammoth'].includes(r.id)) return [11,5,'November–May'];
  return [11,4,'November–April'];
}
export function inSeason(r,unix) {
  const month = new Date(unix*1000).getUTCMonth()+1;
  const [start,end] = season(r);
  return start <= end ? month>=start && month<=end : month>=start || month<=end;
}
export function summarize(r, record) {
  if (!record?.hourly || !finite(record.asOf)) return null;
  const h = record.hourly, i = h.time.indexOf(record.asOf);
  if (i<0) return null;
  const hours = Array.from({length:24},(_,k)=>record.asOf-(23-k)*HOUR);
  const at = (key,time) => {
    const index=h.time.indexOf(time), value=h[key]?.[index];
    return finite(value) ? value : null;
  };
  const values = hours.map(t=>at('snowfall',t));
  const snow = sum(values), depthMetres = at('snow_depth',record.asOf);
  const temp = at('temperature_2m',record.asOf), wind=at('wind_speed_10m',record.asOf);
  const depth=depthMetres===null?null:depthMetres*100;
  const rain6 = sum(hours.slice(-6).map(t=>{const a=at('rain',t), b=at('showers',t);return a===null||b===null?null:a+b;}));
  const ahead=Array.from({length:24},(_,j)=>record.asOf+(j+1)*HOUR);
  const nextSnow=sum(ahead.map(t=>at('snowfall',t))), nextTemps=ahead.map(t=>at('temperature_2m',t));
  const current=fresh(record), inWindow=inSeason(r,record.asOf);
  const reasons=[];
  if(depth!==null && depth<25) reasons.push('Natural snow depth is below 25 cm.');
  if(temp!==null && temp>=4) reasons.push('Air temperature is at least 4°C.');
  let signal='neutral', label='Mixed conditions';
  if(!current) label='Saved report';
  else if(reasons.length){signal='warning';label=reasons.length===2?'Thin cover + warmth':(depth!==null && depth<25?'Thin cover':'Warm conditions');}
  else if(!inWindow) label='Outside usual season';
  else if([snow,depth,temp,wind].some(v=>v===null)) label='Partial report';
  else if(snow>=10 && temp<=0 && wind<=35){signal='powder';label='Powder alert';}
  else if(depth>=50 && temp>=-10 && temp<=0 && wind<=25 && snow<10 && rain6!==null && rain6<=1){signal='piste';label='Piste alert';}
  return {asOf:record.asOf,current,snow,depth,temp,wind,signal,label,reasons,values,nextSnow,
    minTemp:nextTemps.every(finite)?Math.min(...nextTemps):null,maxTemp:nextTemps.every(finite)?Math.max(...nextTemps):null};
}
export function weatherUrl(batch) {
  const p = new URLSearchParams({latitude:batch.map(x=>x.lat).join(','),longitude:batch.map(x=>x.lon).join(','),elevation:batch.map(x=>x.elevation).join(','),hourly:'snowfall,temperature_2m,snow_depth,wind_speed_10m,rain,showers',past_hours:'24',forecast_hours:'25',timeformat:'unixtime',timezone:'GMT'});
  if(batch.every(r=>!Number.isFinite(r.elevation)))p.delete('elevation');
  return 'https://api.open-meteo.com/v1/forecast?'+p;
}
export async function fetchBatch(batch) {
  const fetchedHour=UTC_HOUR(), ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),14000);
  try {
    const res=await fetch(weatherUrl(batch),{signal:ctrl.signal});
    if(!res.ok) throw new Error('Weather feed unavailable');
    const raw=await res.json(), list=Array.isArray(raw)?raw:[raw];
    if(list.length!==batch.length) throw new Error('Incomplete response');
    const out={};
    list.forEach((row,k)=>{
      const h=row.hourly;
      if(row.hourly_units?.snowfall!=='cm' || row.hourly_units?.snow_depth!=='m' || !h?.time?.includes(fetchedHour))return;
      out[batch[k].id]={asOf:fetchedHour,hourly:h};
    });
    return out;
  } finally {clearTimeout(timer);}
}
