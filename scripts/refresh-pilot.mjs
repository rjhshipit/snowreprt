import {readFileSync, writeFileSync, renameSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {getStationObservation} from '../observations.js';
import {dailyTable} from '../weather-rows.js';
import {observationHtml, operationsHtml} from '../pilot-report.js';
import {datesForWeek} from '../week.js';
import {escapeHtml} from '../directory.js';

const root=new URL('../',import.meta.url);
const paths=JSON.parse(readFileSync(new URL('pilot-paths.json',import.meta.url)));
const pattern=/(<script type="application\/json" id="wx-point">)(.*?)(<\/script>)/s;
const pages=paths.map(path=>{
  const url=new URL(path.slice(1)+'index.html',root), html=readFileSync(url,'utf8');
  const config=JSON.parse(html.match(pattern)[2]);
  if(config.path!==path || !config.pilot) throw Error('Invalid resort record: '+path);
  return {url,html,config};
});
const offline=process.argv.includes('--offline');
let feeds={};
if(!offline){
  const result=spawnSync('python3',[fileURLToPath(new URL('pilot-feeds.py',import.meta.url))],{
    input:JSON.stringify(pages.map(p=>p.config)),encoding:'utf8',timeout:300000,maxBuffer:4000000
  });
  if(result.stderr) process.stderr.write(result.stderr);
  if(result.status!==0) throw Error('Provider collection failed');
  feeds=JSON.parse(result.stdout);
}
const newest=o=>Math.max(Date.parse(o?.periodEnd)||0,Date.parse(o?.depthTime)||0);
let refreshed=0;
await Promise.all(pages.map(async({url,html,config:r})=>{
  const input=feeds[r.id]||{};
  if(input.seed){r.seed=input.seed;refreshed++;}
  const station=offline?null:await getStationObservation(r.id);
  const observation=input.observation || (station?.mode==='feed' && station);
  if(observation && newest(observation)>=newest(r.observation)) r.observation=observation;
  if(input.operating)r.operating=input.operating;
  const seed=r.seed,now=Date.now(),zone=r.pilot.zone;
  const start=datesForWeek(zone,now)[0];
  const recent=seed && now>=Date.parse(seed.fetchedAt) && now-Date.parse(seed.fetchedAt)<=86400000;
  const days=seed?.daily.time.filter(d=>d>=start)||[];
  const table=days.length?dailyTable(seed.daily,days):'<p>Current daily forecasts are unavailable.</p>';
  const stamp=seed?new Intl.DateTimeFormat('en-GB',{timeZone:zone,dateStyle:'medium',timeStyle:'short'}).format(new Date(seed.fetchedAt)):'';
  const forecast=seed?(recent?'Model forecast':'Archived model forecast')+' · retrieved '+stamp+' ('+zone+') · '+seed.elevation+' m.':'Awaiting a dated forecast.';
  function replace(regex,render){
    if(!regex.test(html)) throw Error('Missing report section in '+r.path);
    html=html.replace(regex,render);
  }
  replace(/(<div id="wx-values">).*?(<\/div><p id="wx-status")/s,(_,a,b)=>a+table+b);
  replace(/(<p id="wx-status"[^>]*>).*?(<\/p>)/s,(_,a,b)=>a+escapeHtml(forecast)+b);
  replace(/(<div id="wx-observation">).*?(<\/div>)/s,(_,a,b)=>a+observationHtml(r)+b);
  replace(/(<div id="wx-operations">).*?(<\/div>)/s,(_,a,b)=>a+operationsHtml(r)+b);
  replace(pattern,(_,a,b,c)=>a+JSON.stringify(r).replaceAll('<','\\u003c')+c);
  const temp=fileURLToPath(url)+'.tmp';writeFileSync(temp,html);renameSync(temp,url);
}));
console.log(pages.length+' resort reports rendered; '+refreshed+' new provider forecasts.');
if(!offline && refreshed===0) process.exitCode=2;

if(!offline){
  // Update the comparison from the same attributed observations as the report pages.
  const powder=new URL('powder/index.html',root);
  let html=readFileSync(powder,'utf8');
  const data=/(<script type="application\/json" id="pow-data">)(.*?)(<\/script>)/s;
  const rows=JSON.parse(html.match(data)[2]);
  for(const {config:r} of pages){
    let row=rows.find(x=>x.id===r.id);
    if(!row){row={id:r.id,name:r.name,path:r.path,country:r.country,area:r.area,lat:r.lat,lon:r.lon,elevation:r.elevation};rows.push(row);}
    if(r.observation && newest(r.observation)>=newest(row.observed)) row.observed=r.observation;
    if(feeds[r.id]?.incoming) row.incoming=feeds[r.id].incoming;
  }
  const now=Date.now(), esc=escapeHtml;
  const fresh=rows.filter(r=>{
    const age=now-Date.parse(r.observed?.periodEnd);
    return Number.isFinite(r.observed?.snow24hCm) && age>=0 && age<=(r.observed?.source==='Japan Meteorological Agency'?3:36)*3600000;
  }).sort((a,b)=>b.observed.snow24hCm-a.observed.snow24hCm||a.name.localeCompare(b.name));
  const current=rows.filter(r=>r.incoming && Number.isFinite(r.incoming.snow72hCm) &&
    Date.parse(r.incoming.end)-Date.parse(r.incoming.start)===72*3600000 &&
    Math.abs(now-Date.parse(r.incoming.start))<=6*3600000);
  const start=Math.max(...current.map(r=>Date.parse(r.incoming.start)));
  const comparable=current.filter(r=>Date.parse(r.incoming.start)===start).sort((a,b)=>b.incoming.snow72hCm-a.incoming.snow72hCm);
  function ranking(list,model){
    if(!list.length) return '<p>No comparable dated reports are available for this window.</p>';
    const summary=model?list.length+' model points for the same 72 hours starting '+new Date(start).toISOString():
      list.length+' stations with a dated 24-hour snowfall measurement';
    const display=list.slice(0,10).map(r=>'<tr><th scope="row"><a href="'+esc(r.path)+'">'+esc(r.name)+'</a></th><td>'+
      (model?r.incoming.snow72hCm:Number(r.observed.snow24hCm.toFixed(2)))+' cm</td><td>'+
      (model?esc(r.elevation)+' m model point':esc(r.observed.station)+' · '+esc(r.observed.periodEnd))+'</td></tr>').join('');
    return '<p>'+summary+'. Showing '+Math.min(list.length,10)+'.</p><div class="wx-scroll"><table class="wx-table"><thead><tr><th>Resort</th><th>'+
      (model?'Forecast snow':'Reported snow')+'</th><th>'+(model?'Elevation':'Station and period end')+'</th></tr></thead><tbody>'+display+'</tbody></table></div>';
  }
  html=html.replace(data,(_,a,b,c)=>a+JSON.stringify(rows).replaceAll('<','\\u003c')+c)
    .replace(/(<div id="pow-list">).*?(<\/div><noscript>).*?(<\/noscript>)/s,(_,a,b,c)=>a+ranking(fresh,false)+b+'<h3>Incoming snowfall</h3>'+ranking(comparable,true)+c);
  writeFileSync(powder,html);

  const home=new URL('index.html',root);
  const homeData=/(<script type="application\/json" id="home-observations">)(.*?)(<\/script>)/s;
  let homepage=readFileSync(home,'utf8');
  const entries=JSON.parse(homepage.match(homeData)[2]);
  for(const row of rows){
    if(!row.observed || !Number.isFinite(row.observed.snow24hCm))continue;
    const existing=entries.find(x=>x.id===row.id);
    if(existing){
      if(newest(row.observed)>=newest(existing.observation)) existing.observation=row.observed;
    }else entries.push({id:row.id,name:row.name,path:row.path,observation:row.observed});
  }
  const cards=fresh.slice(0,4).map(row=>'<a href="'+esc(row.path)+'"><small>'+esc(row.observed.station)+'</small><b>'+esc(row.name)+'</b><strong>'+
    esc(Number(row.observed.snow24hCm.toFixed(2)))+' cm</strong><span>24h to '+esc(row.observed.periodEnd)+'</span></a>').join('');
  homepage=homepage.replace(homeData,(_,a,b,c)=>a+JSON.stringify(entries).replaceAll('<','\\u003c')+c)
    .replace(/(<div class="wx-home-readings">).*?(<\/div><script type="application\/json" id="home-observations")/s,(_,a,b)=>a+(cards||'<p>No comparable recent station totals are available.</p>')+b);
  writeFileSync(home,homepage);

  const colorado=new URL('snow-reports/colorado/open-resorts/index.html',root);
  const board=readFileSync(colorado,'utf8');
  const ids=['vail','skimap-510','osm-way-531000583','osm-way-530521512','skimap-497'];
  const names=['Vail','Breckenridge','Keystone','Crested Butte','Beaver Creek'];
  const body=ids.map((id,i)=>{
    const r=feeds[id]?.operating;
    if(!r) return '<tr><th>'+names[i]+'</th><td>Awaiting operator update</td><td>—</td><td>—</td><td>—</td></tr>';
    return '<tr><th scope="row"><a href="'+esc(r.sourceUrl)+'">'+esc(r.name)+'</a></th><td>'+
      (r.liftsOpen?'Operating at check':'No lifts reported open at check')+'</td><td>'+r.liftsOpen+' / '+r.liftsTotal+'</td><td>'+r.trailsOpen+' / '+r.trailsTotal+'</td><td>'+esc(r.checkedAt)+'</td></tr>';
  }).join('');
  writeFileSync(colorado,board.replace(/(<tbody>).*?(<\/tbody>)/s,(_,a,b)=>a+body+b)
    .replace('These are published snapshots. Follow the operator link for the latest lift and terrain status.',
      'Five tracked operators. Each figure is a dated snapshot. Overnight counts can differ from daytime operation. Check the operator for changes.'));
}
