export function weatherCondition(code){
  if(!Number.isFinite(code))return 'Unavailable';
  return ({0:'Clear sky',1:'Mostly clear',2:'Partly cloudy',3:'Overcast',45:'Fog',48:'Freezing fog',
    51:'Light drizzle',53:'Drizzle',55:'Heavy drizzle',56:'Freezing drizzle',57:'Freezing drizzle',
    61:'Light rain',63:'Rain',65:'Heavy rain',66:'Freezing rain',67:'Freezing rain',71:'Light snow',
    73:'Snow',75:'Heavy snow',77:'Snow grains',80:'Light rain showers',81:'Rain showers',
    82:'Heavy showers',85:'Snow showers',86:'Heavy snow showers',95:'Thunderstorms',
    96:'Thunderstorms with hail',99:'Thunderstorms with hail'})[code] ?? 'Unavailable';
}
export function conditionGlyph(code) {
  if (!Number.isFinite(code)) return '—';
  if (code===0) return '☀️';
  if (code===1 || code===2) return '🌤️';
  if (code===3) return '☁️';
  if (code===45||code===48) return '🌫️';
  if ([71,73,75,77,85,86].includes(code)) return '❄️';
  if (code>=95) return '⛈️';
  return [51,53,55,56,57,61,63,65,66,67,80,81,82].includes(code)?'🌧️':'—';
}
const names=new Intl.NumberFormat('en-GB',{maximumFractionDigits:1});
export function amount(value,kind,imperial) {
  if(!Number.isFinite(value))return '—';
  const v=!imperial?value:({snow:value/2.54,temp:value*1.8+32,wind:value*.621371,level:value*3.28084})[kind];
  if(kind==='snow'&&v>0&&v<.1)return '&lt;0.1';
  return names.format(kind==='level'?Math.round(v):v);
}
function compass(deg) {
  const directions=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
  return Number.isFinite(deg)?directions[Math.round(deg/22.5)%16]:'';
}
export function dailyTable(d,dates,{imperial=false,today=''}={}) {
  const indices=dates.map(x=>d.time.indexOf(x));
  const lows=indices.map(i=>d.temperature_2m_min?.[i]).filter(Number.isFinite);
  const highs=indices.map(i=>d.temperature_2m_max?.[i]).filter(Number.isFinite);
  const min=Math.min(...lows),span=Math.max(1,Math.max(...highs)-min);
  const snowUnit=imperial?'in':'cm',tempUnit=imperial?'°F':'°C',windUnit=imperial?'mph':'km/h',levelUnit=imperial?'ft':'m';
  const body=dates.map((iso,k)=>{
    const i=indices[k],get=key=>d[key]?.[i];
    const obj=new Date(iso+'T12:00Z'),label=opt=>obj.toLocaleDateString('en-GB',{...opt,timeZone:'UTC'});
    const low=get('temperature_2m_min'),high=get('temperature_2m_max'),code=get('weather_code'),prob=get('precipitation_probability_max');
    const range=Number.isFinite(low)&&Number.isFinite(high)?'<i style="left:'+100*(low-min)/span+'%;width:'+100*(high-low)/span+'%"></i>':'';
    const direction=compass(get('wind_direction_10m_dominant'));
    return '<tr><th scope="row" class="fc-day"><time datetime="'+iso+'"><b>'+(iso===today?'Today':label({weekday:'short'}))+'</b><small>'+label({day:'numeric',month:'short'})+'</small></time></th>'+
      '<td class="fc-condition"><div><span aria-hidden="true">'+conditionGlyph(code)+'</span><div><strong>'+weatherCondition(code)+'</strong>'+(Number.isFinite(prob)?'<small>'+prob+'% precip.</small>':'')+'</div></div></td>'+
      '<td class="fc-snow"><b>'+amount(get('snowfall_sum'),'snow',imperial)+'</b> '+snowUnit+'</td>'+
      '<td class="fc-temp"><div><span>'+amount(low,'temp',imperial)+'°</span><span class="fc-track" aria-hidden="true">'+range+'</span><b>'+amount(high,'temp',imperial)+'°</b></div></td>'+
      '<td class="fc-wind"><span class="fc-mobile-label">Wind </span>'+amount(get('wind_speed_10m_max'),'wind',imperial)+' '+windUnit+(direction?' <small>'+direction+'</small>':'')+'</td>'+
      '<td class="fc-level"><span class="fc-mobile-label">Freezing level </span>'+amount(get('freezing_level_height_mean'),'level',imperial)+' '+levelUnit+'</td></tr>';
  }).join('');
  return '<div class="fc-panel"><table class="fc-table"><caption class="sr-only">Daily forecast in resort local time</caption><thead><tr>'+['Day','Conditions','❄️ New snow','Low / high ('+tempUnit+')','Max wind','Freezing level'].map(x=>'<th scope="col">'+x+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
}
