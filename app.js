import {reportEvent} from './analytics.js';
import {suggestions,directoryRows,escapeHtml as esc,fold,matches,prettyCount,groundPhoto,photoTag,photoCaption,setPhotoCredits,installImageFallback} from './directory.js';
import {createWeek} from './week.js';
import {regions, UTC_HOUR, summarize, season, inSeason, fetchBatch, weatherUrl} from './weather.js';
import {fillIcons,icon} from './icons.js';
import {getStationObservation,getSavedStationObservation} from './observations.js';

const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const dialog=$('#dialog'), view=$('#dialog-body');
const json=async path=>{const res=await fetch(path);if(!res.ok)throw new Error('Unable to read '+path);return res.json();};
function load(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}}
function save(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{}}
const signalIcon={powder:'snow',piste:'piste',warning:'warning',neutral:'mountain'};
const signalName={powder:'Powder alerts',piste:'Piste alerts',warning:'Condition warnings'};
const round=(v,digit=1)=>Number(v.toFixed(digit)).toLocaleString('en-GB');
const dt=(unix,withDay=true)=>new Intl.DateTimeFormat('en-GB',{day:withDay?'2-digit':undefined,month:withDay?'short':undefined,hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'UTC'}).format(new Date(unix*1000)).replace(',','')+' UTC';
const isoTime=s=>s?dt(Date.parse(s)/1000):'unavailable';
let directory=[], lookup=new Map(), weekly=null, catalogueReady=null, primaryPhotos={}, dataCoverage=null;
let pageIndex=0, country='', includeUnnamed=false;
let resortPaths={};
const pageSize=18, weekLink=id=>resortPaths[id]||'/7-day/?resort='+encodeURIComponent(id);
let atlasInputs=null, creatingAtlas=null;
let resorts=[], records={}, summaries={}, atlas=null, loading=false;
let state={region:regions[0],alert:'',q:'',sort:'featured',limit:6,imperial:load('sr-imperial',false)===true,watch:new Set(Array.isArray(load('sr-watch',[]))?load('sr-watch',[]):[])};
let panel=null,previousFocus=null,priorHash='',lastCheck=0;
const units=key=>({snow:state.imperial?'in':'cm',depth:state.imperial?'in':'cm',temp:state.imperial?'°F':'°C',wind:state.imperial?'mph':'km/h',elevation:state.imperial?'ft':'m'})[key];
function number(v,key){
  if(!Number.isFinite(v))return '—';
  const n=!state.imperial?v:key==='temp'?v*9/5+32:key==='wind'?v*.621371:key==='elevation'?v*3.28084:v/2.54;
  if(key==='snow' && n>0 && n<.1)return '<0.1';
  return round(n,key==='elevation'||key==='depth'||key==='wind'?0:1);
}
const value=(v,k)=>Number.isFinite(v)?number(v,k)+' '+units(k):'Unavailable';
const art=r=>groundPhoto(r)?.src || './photos/'+r.id+'.webp';
const kpi=(title,kind,val,glyph)=>'<div class="kpi"><span>'+icon(glyph)+title+'</span><strong>'+number(val,kind)+(Number.isFinite(val)?'<small>'+units(kind)+'</small>':'')+'</strong></div>';
const tag=(s,cls='ribbon')=>'<span class="'+cls+' '+(s?.signal||'neutral')+'">'+icon(signalIcon[s?.signal||'neutral'])+(s?.label||'Awaiting report')+'</span>';
const safeIds=new Set();
function card(r){
  const s=summaries[r.id], saved=state.watch.has(r.id), weekUrl=weekLink(r.id);
  const name=esc(r.name),id=esc(r.id), locationLabel=esc([r.country,r.area].filter(Boolean).join(' / ') || 'Mapped ski area');
  const kind=(r.activities||[]).map(k=>({downhill:'Alpine skiing',nordic:'Nordic skiing'})[k]).filter(Boolean).join(' · ');
  const terrain=Number.isFinite(r.base)&&Number.isFinite(r.summit)?value(r.base,'elevation')+' – '+value(r.summit,'elevation'):'';
  const selection=r.featured?'data-open="'+id+'"':'data-week-pick="'+id+'"';
  return '<article class="card"><div class="card-image" data-picture><a class="card-photo-link" href="'+(r.featured?'#resort/'+id:weekUrl)+'" '+selection+' aria-label="Open '+name+'">'+photoTag(r)+'</a><span class="region-label">'+esc(r.continent||'Ski area')+'</span>'+
   '<div class="photo-credit">'+photoCaption(r)+'</div></div><button class="bookmark '+(saved?'saved':'')+'" data-save="'+id+'" aria-label="'+(saved?'Remove ':'Save ')+name+(saved?' from watchlist':' to watchlist')+'" aria-pressed="'+saved+'">'+icon('bookmark')+'</button>'+
   '<div class="card-body"><div class="place">'+locationLabel+'</div><h3><a href="'+weekUrl+'">'+name+'</a></h3>'+
   (r.featured?'<div class="metrics">'+kpi('24h snow','snow',s?.snow,'snow')+kpi('Depth','depth',s?.depth,'layers')+kpi('Temp','temp',s?.temp,'temp')+'</div>':
      '<p class="directory-meta">'+esc([kind,terrain].filter(Boolean).join(' · ') || (r.unnamed?'Mapped at '+r.lat.toFixed(3)+'°, '+r.lon.toFixed(3)+'°':'Mapped ski area'))+'</p>')+
   '<div class="directory-actions"><a data-week-pick="'+id+'" href="'+weekUrl+'">❄️ 7-Day forecast</a>'+(r.featured?'<button data-open="'+id+'">Snow report</button>':'')+'</div></div></article>';
}
function referenceHour(){return Math.max(0,...Object.values(summaries).filter(s=>s?.current).map(s=>s.asOf));}
function matchesCriteria(r){const s=summaries[r.id];return s?.current && s.asOf===referenceHour();}
function filtered(){
  const q=fold(state.q), ref=referenceHour(), weatherSort=['fresh','depth'].includes(state.sort);
  const metric=state.sort==='depth'?'depth':'snow';
  const rows=directory.filter(r=>(!r.unnamed || includeUnnamed) && (!country || r.countries.includes(country)) &&
    (state.region===regions[0] || r.continent===state.region) && matches(r,q) &&
    (!state.alert || (summaries[r.id]?.current && summaries[r.id].asOf===ref && summaries[r.id].signal===state.alert)) &&
    (!weatherSort || (summaries[r.id]?.current && summaries[r.id].asOf===ref && Number.isFinite(summaries[r.id][metric]))));
  if(state.sort==='name') rows.sort((a,b)=>a.name.localeCompare(b.name));
  if(weatherSort)rows.sort((a,b)=>summaries[b.id][metric]-summaries[a.id][metric]);
  return rows;
}
function renderCards(){
  if(!dataCoverage || document.body.dataset.page!=='explorer')return;
  const rows=filtered(),pages=Math.max(1,Math.ceil(rows.length/pageSize));pageIndex=Math.min(pageIndex,pages-1);
  const start=pageIndex*pageSize, current=rows.slice(start,start+pageSize);
  const filtering=state.q||country||state.alert||state.region!==regions[0]||state.sort!=='featured'||includeUnnamed;
  $('#filter-status').innerHTML=filtering?'<div class="filter-info"><span>'+prettyCount(rows.length)+(rows.length===1?' result':' results')+(['fresh','depth'].includes(state.sort)?' with current weather':'')+'</span>'+(state.alert?'<button class="filter-chip" data-clear-alert>'+signalName[state.alert]+icon('close')+'</button>':'')+'<button class="text-link" data-reset>Reset filters</button></div>':'';
  $('#cards').innerHTML=current.length?current.map(card).join(''):'<div class="empty"><p>No ski areas match these filters.</p><button class="reset-button" data-reset>See all resorts</button></div>';
  $('#cards').setAttribute('aria-busy','false');
  $('#more').innerHTML=pages>1?'<div class="pages"><button data-paginate="-1" '+(pageIndex?'':'disabled')+'>Previous</button><span>Page '+(pageIndex+1)+' of '+prettyCount(pages)+'</span><button data-paginate="1" '+(pageIndex===pages-1?'disabled':'')+'>Next</button></div><small>Showing '+prettyCount(start+1)+'–'+prettyCount(start+current.length)+' of '+prettyCount(rows.length)+'</small>':'';
  $$('#regions button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.region===state.region)));
  $$('.alert-card').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.alert===state.alert)));
}
function refreshView(){
  summaries=Object.fromEntries(resorts.map(r=>[r.id,summarize(r,records[r.id])]));
  const ref=referenceHour(), current=Object.values(summaries).filter(s=>s?.current&&s.asOf===ref);
  const times=Object.values(summaries).filter(Boolean).map(s=>s.asOf);
  const last=ref||Math.max(0,...times);
  $('#stamp').textContent=ref?'24h to '+dt(ref)+(current.length<resorts.length?' · '+current.length+'/'+resorts.length:''):last?'Saved · '+dt(last):'Weather unavailable';
  for(const name of Object.keys(signalName))$('#count-'+name).textContent=current.length?String(current.filter(s=>s.signal===name).length).padStart(2,'0'):'–';
  $('#world-stamp').textContent=ref?'24h report · '+dt(ref):last?'Saved · '+dt(last):'Weather unavailable';
  $('#weather-indicator').classList.toggle('stale',!ref);
  const signals=resorts.filter(r=>summaries[r.id]?.asOf===ref&&['powder','piste','warning'].includes(summaries[r.id]?.signal))
    .sort((a,b)=>{const ranks={powder:0,piste:1,warning:2};return ranks[summaries[a.id].signal]-ranks[summaries[b.id].signal]||(summaries[b.id].snow??0)-(summaries[a.id].snow??0);});
  $('#alert-board').innerHTML=signals.length?'<div class="alert-board-title"><h3>Resorts with active alerts</h3><small>Current reporting hour</small></div><div class="alert-board-rows">'+signals.map(r=>{const s=summaries[r.id];return '<div class="alert-board-row"><div><strong>'+r.name+'</strong><small>'+r.country+'</small></div>'+tag(s,'legend-pill')+'<span class="row-amount">'+value(s.snow,'snow')+' / 24h</span><div class="row-actions"><button data-map-resort="'+r.id+'">3D terrain</button><button data-open="'+r.id+'">Report</button></div></div>';}).join('')+'</div>':'<p class="alert-board-empty">No active alerts for the current reporting hour.</p>';
  renderCards();atlas?.refresh();
}
function clearFilters(){pageIndex=0;country='';includeUnnamed=false;$('#include-unnamed').checked=false;$('#directory-country').value='';state.region=regions[0];state.q='';state.alert='';state.limit=6;state.sort='featured';$('#sort').value='featured';$('#query').value='';renderCards();}
function toggleSave(id){
  if(!lookup.has(id)&&!safeIds.has(id))return;
  if(state.watch.has(id))state.watch.delete(id);else {
    state.watch.add(id);
    reportEvent('save_resort',{resort_id:id});
  }
  save('sr-watch',[...state.watch]);$('#watch-count').textContent=state.watch.size;renderCards();
  if(panel==='watch')showWatch();
  else if(panel===id)renderReport(id,false);
}
function showDialog(html,mode){
  if(!dialog.open){previousFocus=document.activeElement;dialog.showModal();document.body.classList.add('modal');}
  panel=mode;view.innerHTML='<button class="dlg-close" data-close aria-label="Close dialog">'+icon('close')+'</button>'+html;
  if(!dialog.contains(document.activeElement))dialog.querySelector('[data-close]').focus({preventScroll:true});
  dialog.scrollTop=0;
}
function closeDialog(){if(dialog.open)dialog.close();}
dialog.addEventListener('close',()=>{
  document.body.classList.remove('modal');panel=null;
  if(location.hash==='#watchlist')history.replaceState(null,'',location.pathname+location.search);
  if(location.hash.startsWith('#resort/'))history.replaceState(null,'',location.pathname+location.search+(priorHash||''));
  if(previousFocus&&document.contains(previousFocus))previousFocus.focus({preventScroll:true});previousFocus=null;
});
dialog.addEventListener('click',e=>{if(e.target===dialog){const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)closeDialog();}});
function showWatch(){
 const list=(directory.length?directory:resorts).filter(r=>state.watch.has(r.id));
 const content=list.length?'<div class="compare-scroll"><table class="compare"><thead><tr><th>Resort</th><th>Past 24h</th><th>Depth</th><th>Air</th><th>Next 24h</th><th><span class="sr-only">Remove</span></th></tr></thead><tbody>'+list.map(r=>{const s=summaries[r.id];return '<tr><td><button class="compare-name" '+(safeIds.has(r.id)?'data-open':'data-week-pick')+'="'+esc(r.id)+'"><strong>'+esc(r.name)+'</strong><small>'+esc(r.country)+(s&&!s.current?' · Saved':'')+'</small></button></td><td>'+value(s?.snow,'snow')+'</td><td>'+value(s?.depth,'depth')+'</td><td>'+value(s?.temp,'temp')+'</td><td>'+value(s?.current?s.nextSnow:null,'snow')+'</td><td><button class="compare-remove" data-save="'+r.id+'" aria-label="Remove '+esc(r.name)+' from watchlist">'+icon('close')+'</button></td></tr>';}).join('')+'</tbody></table></div><p class="small-text">Past 24h is modelled snowfall. Next 24h is forecast snowfall.</p>' :'<div class="empty"><p>Bookmark a resort to keep its latest conditions here.</p><button class="reset-button" data-explore>Explore resorts</button></div>';
 showDialog('<div class="inner"><div class="strap index-strap">Saved on this device</div><h2 id="dlg-title">Your watchlist</h2>'+content+'</div>','watch');dialog.setAttribute('aria-labelledby','dlg-title');
}
function showMethod(){
 const p=(sym,title,body)=>'<div class="method-row">'+icon(sym)+'<div><strong>'+title+'</strong>'+body+'</div></div>';
 const html='<div class="inner"><div class="strap index-strap">SNOWREPRT.COM / Method</div><h2 id="dlg-title">Map &amp; weather data</h2><h3>Terrain and mapped places</h3><p>The globe uses Natural Earth relief. Each local scene covers 36 × 36 km with elevation samples about 141 m apart. Heights are displayed at 1.4× vertical scale. Land colours show elevation and relief. Use the snow report for current snow.</p><p>Resort pins represent a mapped ski area or sector. SNOWREPRT.COM samples weather separately on the mountain. Select a summit or settlement for its published coordinates and original source.</p><p>Map data © OpenStreetMap contributors via OpenSkiData and SnowGuide. Place data from GeoNames and the Japan Meteorological Agency. Elevation from Mapzen Terrain Tiles.</p><div class="geography-links"><a href="./terrain/sources.html" target="_blank" rel="noopener">Terrain sources</a><a href="./geography/credits.json" target="_blank" rel="noopener">Place data credits</a><a href="./geography/places.json" target="_blank" rel="noopener">Mapped place dataset</a><a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener">Natural Earth</a></div><h3>Snow reports</h3><p>The Snowglobe maps named ski areas from the resort directory. The 24-hour comparison covers 50 featured destinations. Featured order is editorial. “Most fresh snow” ranks the current rolling 24-hour model totals, with the latest common reporting hour first.</p><h3>What triggers an alert?</h3>'+
 p('snow','Powder alert','At least 10 cm of new snow in 24 hours, air at or below freezing, wind at or below 35 km/h and modelled natural depth of at least 25 cm.')+
 p('piste','Piste alert','Natural depth of at least 50 cm, air between −10°C and 0°C, wind up to 25 km/h, under 10 cm of fresh snow and no more than 1 mm of rain and showers in six hours. Check the operator’s report for grooming and open runs.')+
 p('warning','Condition warning','Modelled natural snow below 25 cm or air at 4°C or above at the sample point. Snowmaking can change piste cover. Warmth flags potential softening.')+
 '<p class="small-text">Warnings take priority. Positive alerts apply during the broad local ski-season window. Only fresh reports for the latest comparison hour enter alert counts. These thresholds are editorial weather signals. For off-piste travel, consult the local avalanche bulletin and ski patrol.</p><div class="method-notes"><h3>Sources and timing</h3><p>Each resort uses a named mountain sampling point and an approximate skiing elevation. We add 24 completed hourly snowfall estimates from <a href="https://open-meteo.com/en/docs" target="_blank" rel="noopener">Open-Meteo</a>. Depth represents natural ground cover in a model grid cell. Temperatures are modelled at 2 m and winds at 10 m above ground. Next-day figures come directly from the provider’s forecast.</p><p>Refresh is checked every 30 minutes while this page is open. A report older than two reporting hours becomes a dated saved report. Missing readings show a dash. All times are UTC.</p><p>Ten resort pages also link to measured station snow from MeteoSwiss, Japan’s AMeDAS or US cooperative observers via ACIS. Each station keeps its own elevation and observation period. A change in total depth does not measure fresh snowfall.</p><p>Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>, under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. SNOWREPRT.COM calculates totals and alerts. Map boundaries from <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener">Natural Earth</a>. Resort photographs are credited on their cards and resized for display. For ski areas without a matched photograph we show labelled satellite imagery.</p></div></div>';
 showDialog(html,'method');dialog.setAttribute('aria-labelledby','dlg-title');
}
const stationCache=new Map();
function stationBody(obs){
 if(!obs)return '';
 const snow=Number.isFinite(obs.snow24hCm)?'<p><strong>'+value(obs.snow24hCm,'snow')+' measured snowfall</strong> from '+isoTime(obs.periodStart)+' to '+isoTime(obs.periodEnd)+(obs.snowStale?' · older observation':'')+'.</p>':'<p>Measured 24h snowfall is unavailable.</p>';
 const depth=Number.isFinite(obs.snowDepthCm)?'<p>Measured depth <strong>'+value(obs.snowDepthCm,'depth')+'</strong> at '+isoTime(obs.depthTime)+(obs.depthStale?' · older observation':'')+'.</p>':'';
 return '<div class="station-box"><div class="strap">Station observation'+(obs.mode==='saved'?' · saved':'')+'</div><h3>'+obs.station+' · '+value(obs.elevationM,'elevation')+'</h3>'+snow+depth+'<a href="'+obs.sourceUrl+'" target="_blank" rel="noopener">'+obs.source+'</a>'+(obs.dataUrl?' · <a href="'+obs.dataUrl+'" target="_blank" rel="noopener">Raw reading</a>':'')+'</div>';
}
function chart(s){
 if(!s || s.values.some(v=>v===null))return '<p class="small-text">Hourly series incomplete.</p>';
 const peak=Math.max(...s.values),values=s.values.map((v,k)=>'<span style="height:'+(v===0?1:Math.max(3,Math.round(v/Math.max(peak,.1)*77)))+'px" title="'+dt(s.asOf-(23-k)*3600)+' · '+value(v,'snow')+'"></span>').join('');
 return '<p class="small-text">'+(peak?'Peak hourly snowfall '+value(peak,'snow')+'.':'No modelled snowfall in these 24 hours.')+'</p><div class="chart" role="img" aria-label="Hourly snowfall over the past 24 hours. Total '+value(s.snow,'snow')+', peak hour '+value(peak,'snow')+'">'+values+'</div><div class="chart-label"><span>'+dt(s.asOf-86400)+'</span><span>'+dt(s.asOf)+'</span></div>';
}
function renderReport(id,fetchStation=true){
 const r=resorts.find(item=>item.id===id);if(!r)return;
 const s=summaries[id],saved=state.watch.has(id), obs=stationCache.get(id)||getSavedStationObservation(id);
 const time=s?'<p class="small-text">'+(s.current?'Model estimate':'Saved model report')+' · 24 hours ending '+dt(s.asOf)+'</p>':'<p>Model data unavailable.</p>';
 const why=s?.signal==='warning'?s.reasons.join(' '):s?.signal==='piste'?'The snow depth, temperature and wind meet the piste criteria. Check today’s grooming with the resort.':s?.signal==='powder'?'Cold temperatures and at least 10 cm of new snow meet the powder criteria.':'';
 const forecast=s?.current && s.nextSnow!==null?'<div class="forecast-strip"><h3>Next 24 hours</h3><p><strong>'+value(s.nextSnow,'snow')+'</strong> forecast snowfall'+(s.minTemp!==null?' · '+value(s.minTemp,'temp')+' to '+value(s.maxTemp,'temp'):'')+'.</p><span class="small-text">Open-Meteo forecast ending '+dt(s.asOf+86400)+'</span></div>':'';
 const seasonNotes=season(r)[2]+(s&&!inSeason(r,s.asOf)?' · Outside the usual ski season.':'.');
 const html='<div class="detail-hero" data-picture>'+photoTag(r,true)+'<div class="photo-credit">'+photoCaption(r)+'</div><span class="region-label">'+r.region+'</span></div><div class="inner"><div class="place">'+r.country+' / '+r.area+'</div><h2 id="dlg-title">'+r.name+'</h2><p class="detail-place">'+r.range+' · Model sample at '+value(r.elevation,'elevation')+' ('+Math.abs(r.lat).toFixed(3)+'°'+(r.lat<0?'S':'N')+', '+Math.abs(r.lon).toFixed(3)+'°'+(r.lon<0?'W':'E')+')</p>'+time+'<div class="tag-line"><a class="secondary save-report" href="'+weekLink(id)+'" data-week-pick="'+id+'">❄️ 7-Day forecast</a><button class="secondary save-report" data-map-resort="'+id+'">'+icon('mountain')+'Explore 3D terrain</button>'+tag(s,'legend-pill')+'<button class="save-report text-link" data-save="'+id+'">'+icon(saved?'check':'bookmark')+(saved?'Saved to watchlist':'Save to watchlist')+'</button></div><div class="metrics detail-metrics">'+kpi('24h fresh snow','snow',s?.snow,'snow')+kpi('Natural depth','depth',s?.depth,'layers')+kpi('Air temp','temp',s?.temp,'temp')+kpi('Wind','wind',s?.wind,'wind')+'</div>'+(why?'<p>'+why+'</p>':'')+'<h3>Snowfall by hour</h3>'+chart(s)+forecast+'<div id="station-reading">'+stationBody(obs)+'</div><h3>Planning a trip</h3><p>Typical season · '+seasonNotes+' Check local opening dates, lift operations and grooming before booking.</p><div class="detail-links"><a href="'+r.official+'" target="_blank" rel="noopener">'+(r.id==='oukaimeden'?'Official destination guide':'Visit resort website')+'</a><a href="'+weatherUrl([r])+'" target="_blank" rel="noopener">Raw weather data</a><button class="text-link" data-method>Data &amp; alert criteria</button></div></div>';
 showDialog(html,id);dialog.setAttribute('aria-labelledby','dlg-title');
 if(fetchStation&&obs)getStationObservation(id).then(latest=>{if(!latest)return;stationCache.set(id,latest);if(panel===id&&$('#station-reading'))$('#station-reading').innerHTML=stationBody(latest);}).catch(()=>{});
}
function openReport(id){
 if(!safeIds.has(id))return;
 if(!location.hash.startsWith('#resort/'))priorHash=location.hash||'';
 history.replaceState(null,'',location.pathname+location.search+'#resort/'+id);renderReport(id);
}
function nav(section){$$('.main-nav a').forEach(a=>{const on=a.dataset.nav===section;a.classList.toggle('on',on);if(on)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});}
function showPage(page){
  const changed=document.body.dataset.page!==page;
  document.body.dataset.page=page;nav(page);
  if(changed){
    const sections={overview:'overview','7-day':'week',alerts:'alerts',explorer:'explorer'};
    for(const [view,id] of Object.entries(sections)){
      const section=document.getElementById(id);
      section.hidden=view!==page;
      const heading=section.querySelector('[data-heading]');
      const replacement=document.createElement(view===page?'h1':'p');
      for(const attr of heading.attributes)replacement.setAttribute(attr.name,attr.value);
      replacement.append(...heading.childNodes);
      heading.replaceWith(replacement);
    }
  }
  $('.skip').setAttribute('href',location.pathname+location.search+'#main');
  if(page==='explorer')renderCards();
  if(changed && page!=='7-day')updateWeather();
  if(changed){atlas?.page(page==='overview');window.scrollTo({top:0,behavior:'instant'});}
}
function openTerrain(id,featureId){
  closeDialog();showPage('overview');ensureAtlas().then(view=>view?.enter(id,featureId,true));
}
function openWeek(id){
  closeDialog();
  if(resortPaths[id]){location.assign(resortPaths[id]);return;}
  const url=weekLink(id);
  if(location.pathname+location.search+location.hash!==url)history.pushState({},'',url);
  alignHash();
}
function routeFromPath(){
  return ({'/resorts':'explorer','/7-day':'7-day','/alerts':'alerts'})[location.pathname.replace(/\/$/,'')]||'overview';
}
function ensureAtlas(){
 if(atlas)return Promise.resolve(atlas);
 if(!atlasInputs)return Promise.resolve(null);
 if(!creatingAtlas)creatingAtlas=Promise.all([import('./mountain-atlas.js'),loadMapDirectory()]).then(([{makeMountainAtlas}])=>{
  atlas=makeMountainAtlas({resorts:directory,reportLink:weekLink,...atlasInputs,summary:id=>summaries[id],format:value,art,openReport,
   onRoute:hash=>{if(location.hash!==hash)history.replaceState(null,'','/'+hash);}
  });atlas.page(document.body.dataset.page==='overview');return atlas;
 }).catch(()=>{creatingAtlas=null;$('#scene-notice').hidden=false;$('#scene-notice').textContent='The 3D atlas could not load.';return null;});
 return creatingAtlas;
}
function alignHash(){
  const target=location.hash.slice(1) || routeFromPath();
  if(target==='watchlist'){showPage('explorer');ensureDirectory().then(()=>{renderCards();showWatch();}).catch(directoryFailure);return;}
  if(target==='main' || target==='sitemap-footer'){showPage(routeFromPath());if(routeFromPath()==='explorer')ensureDirectory().then(renderCards).catch(directoryFailure);if(routeFromPath()==='7-day')ensureDirectory().then(()=>weekly.enter(new URLSearchParams(location.search).get('resort')));if(routeFromPath()==='overview')ensureAtlas();return;}
  if(target==='7-day'||target.startsWith('7-day/')){
    if(location.pathname!=='/7-day/'){const id=target.split('/')[1];location.replace('/7-day/'+(id?'?resort='+encodeURIComponent(id):''));return;}
    closeDialog();showPage('7-day');
    const specified=target.split('/')[1]||new URLSearchParams(location.search).get('resort'), requestedURL=location.href;
    ensureDirectory().then(()=>{if(document.body.dataset.page==='7-day'&&requestedURL===location.href){if(specified&&resortPaths[specified])location.replace(resortPaths[specified]);else weekly.enter(specified);}}).catch(directoryFailure);
    return;
  }
  if(target.startsWith('resort/')){const id=target.slice(7);if(safeIds.has(id))openReport(id);return;}
  if(target.startsWith('globe/country/')){
    const name=target.slice('globe/country/'.length);
    closeDialog();showPage('overview');
    ensureAtlas().then(view=>{if(location.hash.slice(1)===target){try{view?.chooseRegion(decodeURIComponent(name));}catch{view?.world();}}});
    return;
  }
  if(target.startsWith('globe/')){const id=target.slice(6);closeDialog();showPage('overview');ensureAtlas().then(view=>{if(location.hash.slice(1)===target)view?.select(id);});return;}
  if(target.startsWith('terrain/')){
    const parts=target.split('/');if(safeIds.has(parts[1])){openTerrain(parts[1],parts[2]);return;}
  }
  closeDialog();const page=['explorer','alerts'].includes(target)?target:'overview';
  showPage(page);
  if(page==='explorer')ensureDirectory().then(renderCards).catch(directoryFailure);
  if(page==='overview'){ensureAtlas();if(atlas?.mode==='terrain')atlas.world();}
}
async function updateWeather(force=false){
 if((!force&&document.body.dataset.page==='7-day')||loading||!resorts.length || (!force&&Date.now()-lastCheck<29*60000))return;
 loading=true;lastCheck=Date.now();
 const refreshButton=$('#refresh-report');refreshButton.disabled=true;refreshButton.classList.add('working');
 if(force){$('#feed-status').hidden=false;$('#feed-status').textContent='Checking the latest hourly estimates…';}
 const batch=[];for(let i=0;i<resorts.length;i+=10)batch.push(resorts.slice(i,i+10));
 const results=await Promise.allSettled(batch.map(fetchBatch));
 for(const result of results)if(result.status==='fulfilled')for(const [id,record] of Object.entries(result.value))if(!records[id]||record.asOf>=records[id].asOf)records[id]=record;
 if(results.some(r=>r.status==='fulfilled'))save('sr-weather-v1',records);
 const updated=results.reduce((n,r)=>n+(r.status==='fulfilled'?Object.keys(r.value).length:0),0);
 if(force || updated<resorts.length){
   $('#feed-status').hidden=false;$('#feed-status').textContent=updated===resorts.length?'Checked all 50 resorts. Latest available reporting hour: '+dt(UTC_HOUR())+'.':('Updated '+updated+' of '+resorts.length+' resorts. Other reports retain their original timestamps.');
 }else $('#feed-status').hidden=true;
 refreshView();if(panel&&safeIds.has(panel))renderReport(panel,false);loading=false;
 refreshButton.classList.remove('working');refreshButton.disabled=false;
}
function bind(){
 fillIcons();$('#watch-count').textContent=state.watch.size;
 $('#regions').innerHTML=regions.map((region,i)=>'<button class="tab" data-region="'+region+'" aria-pressed="'+(i===0)+'">'+region+'</button>').join('');
 $('#query').oninput=e=>{state.q=e.target.value;pageIndex=0;renderCards();};
 $('#sort').onchange=e=>{state.sort=e.target.value;pageIndex=0;renderCards();};
 window.addEventListener('snowreport-units',e=>{state.imperial=e.detail;refreshView();weekly?.draw();if(panel==='watch')showWatch();else if(safeIds.has(panel))renderReport(panel,false);});
 $('#watch-open').onclick=e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();ensureDirectory().then(showWatch).catch(directoryFailure);};
 $('#directory-country').onchange=e=>{country=e.target.value;pageIndex=0;renderCards();};
 $('#include-unnamed').onchange=e=>{includeUnnamed=e.target.checked;pageIndex=0;renderCards();};$('#refresh-report').onclick=()=>updateWeather(true);
 document.addEventListener('click',e=>{
  const b=e.target.closest('button,a');if(!b)return;
  if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
  if(b.dataset.weekPick){e.preventDefault();openWeek(b.dataset.weekPick);return;}
  if(b.dataset.paginate){pageIndex+=Number(b.dataset.paginate);renderCards();$('#explore-title').scrollIntoView({block:'start'});return;}
  if(b.hasAttribute('data-close'))closeDialog();
  else if(b.dataset.save)toggleSave(b.dataset.save);
  else if(b.dataset.open){e.preventDefault();openReport(b.dataset.open);}
  else if(b.dataset.mapResort)openTerrain(b.dataset.mapResort);
  else if(b.hasAttribute('data-explore')){closeDialog();location.hash='explorer';$('#explorer').scrollIntoView();}
  else if(b.hasAttribute('data-method'))showMethod();
  else if(b.hasAttribute('data-reset'))clearFilters();
  else if(b.hasAttribute('data-clear-alert')){state.alert='';pageIndex=0;renderCards();}
  else if(b.dataset.region){state.region=b.dataset.region;pageIndex=0;renderCards();}
  else if(b.dataset.alert){const same=state.alert===b.dataset.alert;clearFilters();state.alert=same?'':b.dataset.alert;state.sort=state.alert==='powder'?'fresh':state.alert==='piste'?'depth':'featured';$('#sort').value=state.sort;renderCards();location.hash='explorer';$('#explorer').scrollIntoView();}
  else if(b.id==='show-more'){state.limit+=12;renderCards();}
  else if(b.dataset.nav){if(b.getAttribute('href')!==location.pathname||location.search)return; e.preventDefault();const dest=b.dataset.nav;
    if(dest==='7-day'){if(location.hash){history.pushState({},'',b.getAttribute('href'));alignHash();}document.querySelector('#week-query').focus();return;}
    if(dest==='overview'&&atlas)atlas.world();
    history.pushState({},'',b.getAttribute('href'));alignHash();}
 });
 window.addEventListener('hashchange',alignHash);window.addEventListener('popstate',alignHash);

}
function directoryFailure(){
 const el=document.body.dataset.page==='7-day'?$('#week-body'):$('#cards');
 el.innerHTML='<div class="empty"><p>The resort directory could not load.</p><button class="reset-button" onclick="location.reload()">Reload directory</button></div>';el.setAttribute('aria-busy','false');
}
let mapDataReady=null;
function loadMapDirectory(){
 if(mapDataReady)return mapDataReady;
 mapDataReady=Promise.all([json('/directory/catalog.json'),json('/directory/resort-paths.json'),json('/directory/resort-duplicates.json')]).then(([dataset,paths,duplicates])=>{
   resortPaths=paths;
   directory=directoryRows(resorts,dataset).filter(r=>!duplicates[r.id]);
   lookup=new Map(directory.map(r=>[r.id,r]));
   dataCoverage=dataset.coverage;
   return dataset;
 }).catch(error=>{mapDataReady=null;throw error;});
 return mapDataReady;
}
function ensureDirectory(){
 if(catalogueReady)return catalogueReady;
 catalogueReady=Promise.all([loadMapDirectory(),json('/directory/weekly-snapshot.json').catch(()=>({})),json('/directory/global-photos.json').catch(()=>({})),json('/directory/guide-links.json').catch(()=>({}))]).then(([dataset,seed,extra,reading])=>{
   setPhotoCredits({...extra,...primaryPhotos});
   const totalNamed=directory.filter(r=>!r.unnamed).length;
   $('#directory-count').textContent=prettyCount(totalNamed)+' named ski areas and destinations across '+dataCoverage.countriesAndTerritories+' countries and territories';
   const countries=[...new Set(directory.flatMap(r=>r.countries).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
   $('#directory-country').innerHTML='<option value="">All countries</option>'+countries.map(c=>'<option>'+esc(c)+'</option>').join('');
   const continents=[...new Set(directory.map(r=>r.continent).filter(Boolean))];$('#regions').innerHTML=[...new Set([...regions,...continents])].map(name=>'<button class="tab" data-region="'+esc(name)+'" aria-pressed="'+(name===state.region)+'">'+esc(name)+'</button>').join('');
   $('#catalog-source').innerHTML='Directory snapshot '+esc(dataset.sourceDate.slice(0,10))+' · '+prettyCount(dataCoverage.named)+' named map features consolidated into '+prettyCount(totalNamed)+' named resort reports and '+prettyCount(dataCoverage.unnamed)+' unnamed mapped areas. Coverage follows contributing maps. <a href="https://www.openskidata.org/">OpenSkiData / OpenSkiMap.org</a>, <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>, Skimap.org, Who’s On First, © Mapterhorn · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a href="/directory/catalog.json" download>Download directory data</a>. Images resized for display.';
   weekly=createWeek({rows:()=>directory,lookup:id=>lookup.get(id),navigate:openWeek,permalink:weekLink,seed,reading,format:value,units,number});
   return directory;
 }).catch(e=>{catalogueReady=null;throw e;});return catalogueReady;
}
function installHomeSearch(){
  const desk=$('#overview .atlas-desk');
  desk.insertAdjacentHTML('beforebegin',`
    <div class="sr-switch home-switch" role="group" aria-label="Find resorts">
      <button type="button" aria-pressed="true">${icon('globe')} Globe</button>
      <button type="button" aria-pressed="false">${icon('search')} Search</button>
    </div>
    <section class="quick-snow" hidden>
      <div>
        <h2>Find your snow forecast</h2>
        <form role="search"><input autocomplete="off" type="search" aria-label="Resort, country or town" placeholder="Enter a resort, country or town">
          <button aria-label="Open first result">${icon('search')}</button></form>
        <div class="quick-results"></div>
      </div>
      <small>Verbier · ${photoCaption({id:'verbier'})}</small>
    </section>`);
  const panel=$('.quick-snow'), input=panel.querySelector('input'), results=$('.quick-results');
  const [globe,search]=$$('.home-switch button');
  function drawResults(){
    const query=input.value.trim();
    const hits=query?suggestions(directory,query):directory.filter(r=>['verbier','niseko','whistler','chamonix'].includes(r.id));
    results.innerHTML=hits.map(r=>'<a href="'+esc(weekLink(r.id))+'"><b>'+esc(r.name)+'</b><span>'+esc(r.country)+' →</span></a>').join('') || '<p>No matches. Try another resort or country.</p>';
    results.scrollTop=0;
  }
  function switchView(searching){
    panel.hidden=!searching;
    desk.hidden=searching;
    globe.setAttribute('aria-pressed',String(!searching));
    search.setAttribute('aria-pressed',String(searching));
    if(searching){
      input.focus({preventScroll:true});
      results.textContent='Loading resorts…';
      loadMapDirectory().then(drawResults).catch(()=>{results.textContent='Could not load resorts. Tap Search to retry.';});
    }
  }
  globe.onclick=()=>switchView(false);
  search.onclick=()=>switchView(true);
  input.oninput=()=>{if(directory.length)drawResults();};
  panel.querySelector('form').onsubmit=e=>{e.preventDefault();results.querySelector('a')?.click();};
  window.addEventListener('hashchange',()=>{if(!panel.hidden)switchView(false);});
}

async function start(){
 bind();
 const [catalog,seed,places,labels,photos]=await Promise.all([json('./resorts.json'),json('./weather-snapshot.json').catch(()=>({})),json('./geography/places.json'),json('./globe/labels.json').catch(()=>[]),json('/directory/featured-photos.json')]);
 primaryPhotos=photos;setPhotoCredits(photos);installImageFallback(id=>lookup.get(id)||resorts.find(r=>r.id===id));
 resorts=catalog;resorts.forEach(r=>safeIds.add(r.id));records=seed;
 const stored=load('sr-weather-v1',{});
 for(const r of resorts){const local=stored?.[r.id];if(local?.hourly?.time?.includes(local.asOf)&&(!records[r.id]||local.asOf>=records[r.id].asOf)&&local.asOf<=UTC_HOUR())records[r.id]=local;}
 $('#watch-count').textContent=state.watch.size;
 atlasInputs={places,labels};refreshView();alignHash();
 installHomeSearch();
 if(resorts.every(r=>records[r.id]?.asOf===UTC_HOUR()))lastCheck=Date.now();else updateWeather();
 setInterval(()=>{if(!document.hidden)updateWeather();},60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateWeather();});
}
start().catch(()=>{$('#cards').innerHTML='<div class="empty">The resort directory could not load. <button class="text-link" onclick="location.reload()">Try again</button></div>';$('#cards').setAttribute('aria-busy','false');$('#scene-notice').hidden=false;$('#scene-notice').textContent='The mountain atlas could not load. Please reload to try again.';});

