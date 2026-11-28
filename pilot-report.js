import {escapeHtml as esc, externalUrl} from './directory.js';
import {amount} from './weather-rows.js';
import {datesForWeek} from './week.js';

function when(value, zone) {
  const date = new Date(value);
  const label = new Intl.DateTimeFormat('en-GB', {timeZone:zone, day:'numeric', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit', timeZoneName:'short'}).format(date);
  return '<time datetime="'+esc(date.toISOString())+'">'+esc(label)+'</time>';
}
function link(url, label) {
  const href = externalUrl(url);
  return href ? '<a href="'+href+'">'+esc(label)+'</a>' : esc(label);
}
function usable(value, time, now) {
  return Number.isFinite(value) && value >= 0 && Number.isFinite(Date.parse(time)) && Date.parse(time) <= now;
}
function previousDayEnd(start, end, zone, day) {
  const at = new Intl.DateTimeFormat('en-GB',{timeZone:zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  return [start,end].every(t=>Number.isFinite(Date.parse(t)) && at.format(new Date(t))==='00:00:00') &&
    datesForWeek(zone, Date.parse(start))[1]===day && datesForWeek(zone, Date.parse(end))[0]===day;
}
export function observationHtml(r, imperial=false, now=Date.now()) {
  const o=r.observation || {}, zone=r.pilot.zone, day=datesForWeek(zone,now)[0];
  const unit=imperial?' in':' cm', height=imperial?' ft':' m';
  const amt=v=>'<b>'+amount(v,'snow',imperial)+unit+'</b>';
  const maxAge=(o.source==='Japan Meteorological Agency'?3:36)*3600000;
  const older=t=>now-Date.parse(t)>maxAge?' · archived reading':'';
  const snow=usable(o.snow24hCm,o.periodEnd,now), depth=usable(o.snowDepthCm,o.depthTime,now);
  let html='';
  if(snow) html+='<p>'+amt(o.snow24hCm)+' of snowfall in the 24 hours to '+when(o.periodEnd,zone)+older(o.periodEnd)+'.</p>';
  if(depth) html+='<p>'+amt(o.snowDepthCm)+' measured snow depth · '+when(o.depthTime,zone)+older(o.depthTime)+'.</p>';
  if(snow||depth) html+='<p class="wx-meta">'+esc(o.station||r.name)+(Number.isFinite(o.elevationM)?' · '+amount(o.elevationM,'level',imperial)+height:'')+' · '+link(o.sourceUrl,o.source||'Observation source')+'</p>';
  else html+='<p>A verified station reading is unavailable for this report.</p>';
  if(r.id==='mammoth'){
    const yesterday=new Date(Date.parse(day+'T12:00Z')-86400000).toISOString().slice(0,10);
    html+='<p><strong>Snowfall on '+yesterday+' (local calendar day)</strong> · '+(snow&&previousDayEnd(o.periodStart,o.periodEnd,zone,day)?amt(o.snow24hCm)+'.':'No midnight-to-midnight total has been verified.')+'</p>';
  }
  return html;
}
export function operationsHtml(r, now=Date.now()) {
  const v=r.operating, zone=r.pilot.zone;
  const sameDay=v && Number.isFinite(Date.parse(v.checkedAt)) && datesForWeek(zone,Date.parse(v.checkedAt))[0]===datesForWeek(zone,now)[0];
  const fresh=sameDay && now>=Date.parse(v.checkedAt) && now-Date.parse(v.checkedAt)<6*3600000;
  const counts=fresh && ['lifts','trails'].every(k=>Number.isInteger(v[k+'Open'])&&Number.isInteger(v[k+'Total'])&&v[k+'Open']>=0&&v[k+'Total']>0&&v[k+'Open']<=v[k+'Total']);
  const report=counts?'<p><b>'+v.liftsOpen+' of '+v.liftsTotal+' lifts</b> and '+v.trailsOpen+' of '+v.trailsTotal+' trails reported open · checked '+when(v.checkedAt,zone)+'.</p>':'<p>Current lift and terrain counts are unconfirmed here.</p>';
  return report+'<p>'+link(r.pilot.operator,r.name+' official mountain status')+'</p>';
}
