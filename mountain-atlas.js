import {createSphere,startingView} from './sphere.js';
import {bindMapZoom} from './map-gestures.js';
import {createTerrain} from './terrain-render.js';
import {regions} from './weather.js';
import {icon} from './icons.js';
import {createGlobeReport} from './globe-report.js';

const $ = id => document.getElementById(id);
const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const simplify = value => String(value).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[’'-]/g,' ');
const featureKind = {resort:'Ski area',peak:'Summit',town:'Settlement'};
const glyph = {resort:'mountain',peak:'piste',town:'city'};
const regionView = {
  'North America':[48,-107,2.5],Europe:[47,11,3.2],Asia:[45,105,1.65],
  'South America':[-36,-70,3.6],Oceania:[-39,159,2.65],Africa:[1,14,1.25]
};
const coords=(lat,lon,places=2)=>Math.abs(lat).toFixed(places)+'° '+(lat<0?'S':'N')+'  /  '+Math.abs(lon).toFixed(places)+'° '+(lon<0?'W':'E');
const escapeId=s=>encodeURIComponent(s);
function initialOrder(list) {
  const first=['chamonix','whistler','niseko','valle-nevado','remarkables','afriski'];
  return [...list].sort((a,b)=>(first.includes(a.id)?first.indexOf(a.id):99)-(first.includes(b.id)?first.indexOf(b.id):99));
}

export function makeMountainAtlas({resorts,places,labels,summary,format,art,openReport,onRoute}){
  const available=initialOrder(resorts.filter(r=>places[r.id]?.some(p=>p.kind==='resort')).map(r=>{
    const point=places[r.id].find(p=>p.kind==='resort');
    return {...r,mapLat:point.lat,mapLon:point.lon};
  }));
  const byId=new Map(available.map(r=>[r.id,r]));
  let mode='world',region='All regions',query='',bySnow=false,cluster=null,labelsOn=true,drawer=false;
  let active=null,feature=null,featureGroup='all',switchToken=0,shown=true,noticeTimer=0;
  const report=createGlobeReport(summary,format);
  const rows=available.flatMap(r=>places[r.id].map(p=>({r,p,search:simplify([p.name,p.mappedName,r.name,r.country,r.region,r.area].filter(Boolean).join(' '))})));
  $('globe-region').innerHTML=regions.map(name=>'<option>'+name+'</option>').join('');
  const notice=(message,delay=0)=>{
    clearTimeout(noticeTimer);$('scene-notice').textContent=message;$('scene-notice').hidden=!message;
    if(delay)noticeTimer=setTimeout(()=>notice(''),delay);
  };
  const sphere=createSphere($('sphere-stage'),{
    resorts:available,labels,localPlaces:[...new Map(rows.filter(({p})=>p.kind!=='resort').map(({p})=>[p.id,p])).values()],getSignal:id=>summary(id)?.signal||'neutral',
    onPick:r=>selectResort(r.id),onClear:()=>{if(active)clearSelection();},
    onCluster:members=>{
      cluster=members;query='';$('place-query').value='';bySnow=false;
      const first=members[0];const next=Math.min(8,sphere.view.zoom*2.4);
      sphere.fly(first.mapLat,first.mapLon,next);renderDirectory();
      if(matchMedia('(max-width:760px)').matches)setDrawer(true);
    },
    onChange:view=>{if(mode==='world')$('scene-coordinates').textContent=coords(view.lat,view.lon);},
    onReady:err=>{if(err)notice(err);}
  });
  const terrain=createTerrain($('terrain-stage'),{
    onPick:p=>selectFeature(p),
    onZoomOut:()=>world(false),
    onView:v=>{if(mode==='terrain'){ $('home-view').style.setProperty('--heading',(-v.heading)+'deg');$('scene-coordinates').textContent=coords(v.lat,v.lon,4);}}
  });
  bindMapZoom($('scene-area'),(factor,x,y)=>{
    if(!shown)return;
    if(mode==='world')sphere.zoom(factor,x,y);
    else terrain.zoomAtClient(factor,x,y);
  });
  function setDrawer(open){
    drawer=open;$('atlas-sidebar').classList.toggle('drawer-open',open);
    $('mobile-directory').setAttribute('aria-expanded',String(open));
    const label=mode==='world'?(open?'Close place finder':'Find a resort, peak or town'):(open?'Close terrain details':'Places & snow report');
    $('mobile-directory').querySelector('span').textContent=label;
  }
  function syncMode(){
    const world=mode==='world';$('overview').dataset.mode=mode;
    $('atlas-directory').hidden=!world;$('atlas-local').hidden=world;
    $('sphere-stage').hidden=!world;$('terrain-stage').hidden=world;
    $('view-world').setAttribute('aria-pressed',String(world));$('view-terrain').setAttribute('aria-pressed',String(!world));
    $('scene-area').setAttribute('aria-label',world?'3D Snowglobe, use arrow keys to rotate and plus or minus to zoom':'3D mountain terrain, use arrow keys to orbit and plus or minus to zoom');
    $('map-hint-text').textContent=matchMedia('(pointer:coarse), (max-width:760px)').matches?'Drag to rotate · Pinch to zoom':(world?'Drag to rotate · Scroll or pinch to zoom':'Drag to orbit & tilt · Scroll or pinch to zoom');
    $('mobile-scene-heading').innerHTML=world?'<h2>Snowglobe</h2><small>'+available.length+' featured resorts</small>':'<h2>'+safe(active?.name)+'</h2><small>'+safe(active?.country)+'</small>';
    setDrawer(false);
  }
  function resortRow(r){
    const s=summary(r.id);
    return '<button class="atlas-place" aria-pressed="'+(active?.id===r.id)+'" data-enter="'+safe(r.id)+'"><img src="'+art(r)+'" alt="" loading="lazy"><span class="place-name"><strong>'+safe(r.name)+'</strong><small>'+safe(r.country)+'</small></span><span class="place-snow">'+(Number.isFinite(s?.snow)?safe(format(s.snow,'snow')):'—')+'<i class="condition-dot '+(s?.signal||'neutral')+'"></i></span></button>';
  }
  function localResult({r,p}){
    if(p.kind==='resort')return resortRow(r);
    return '<button class="atlas-place" data-enter="'+safe(r.id)+'" data-feature="'+safe(p.id)+'"><span class="feature-icon">'+icon(glyph[p.kind])+'</span><span class="place-name"><strong>'+safe(p.name)+'</strong><small>'+featureKind[p.kind]+' · '+safe(r.name)+'</small></span></button>';
  }
  function renderDirectory(){
    const q=simplify(query).trim(),group=cluster||available,allowed=new Set(group.filter(r=>region==='All regions'||r.region===region).map(r=>r.id));
    let list=available.filter(r=>allowed.has(r.id));
    let itemRows;
    if(q){
      const matches=rows.filter(x=>allowed.has(x.r.id)&&x.search.includes(q));
      matches.sort((a,b)=>Number(simplify(b.p.name).startsWith(q))-Number(simplify(a.p.name).startsWith(q))||Number(b.p.kind==='resort')-Number(a.p.kind==='resort'));
      const seen=new Set();itemRows=matches.filter(x=>{if(seen.has(x.p.id))return false;seen.add(x.p.id);return true;});
      list=available.filter(r=>matches.some(x=>x.r.id===r.id));
    }else if(bySnow)list.sort((a,b)=>(summary(b.id)?.current?summary(b.id).snow??-1:-1)-(summary(a.id)?.current?summary(a.id).snow??-1:-1));
    const count=q?itemRows.length:list.length;
    $('places-heading').textContent=q?'Matching places':cluster?'Resorts in this area':bySnow?'Most fresh snow':'Resort directory';
    $('places-count').textContent=count+' '+(q?'places':'resorts');
    $('snow-sort').setAttribute('aria-pressed',String(bySnow));$('snow-sort').disabled=Boolean(q);
    const clear=cluster?'<button class="clear-cluster" data-uncluster>Show all resorts</button>':'';
    $('place-results').innerHTML=clear+(count?(q?itemRows.map(localResult):list.map(resortRow)).join(''):'<p class="atlas-empty">No matching places. Try a nearby resort or another region.</p>');
    sphere.setPlaces(available.filter(r=>region==='All regions'||r.region===region));
  }
  function showLeader(){
    const leader=available.filter(r=>{const s=summary(r.id);return s?.current && s.snow>0;}).sort((a,b)=>summary(b.id).snow-summary(a.id).snow)[0];
    $('globe-leader').innerHTML=leader?'<button data-enter="'+safe(leader.id)+'" aria-label="Explore snowfall leader '+safe(leader.name)+'"><img src="'+art(leader)+'" alt=""><span><small>'+icon('snow')+'24h snowfall leader</small><strong>'+safe(leader.name)+' <em>+'+safe(format(summary(leader.id).snow,'snow'))+'</em></strong></span></button>':'';
  }
  function renderLocal(){
    if(!active||!feature)return;
    const s=summary(active.id),features=places[active.id],point=features.find(p=>p.kind==='resort');
    const localFeatures=features.filter(p=>featureGroup==='all'||p.kind===featureGroup);
    const featureRows=localFeatures.map(p=>'<button class="terrain-place" data-pick="'+safe(p.id)+'" aria-pressed="'+(feature.id===p.id)+'">'+icon(glyph[p.kind])+'<span>'+safe(p.name)+'</span><small>'+featureKind[p.kind]+'</small></button>').join('');
    $('atlas-local').innerHTML='<button class="back-world" data-world>'+icon('back')+'Change resort</button><div class="local-title"><p>'+safe(active.country)+' / '+safe(active.area)+'</p><h2>'+safe(active.name)+'</h2><span>'+safe(active.range)+'</span></div>'+
      '<div class="local-feature-head"><strong>Mapped places</strong><select aria-label="Filter terrain places" id="kind-filter"><option value="all">All places</option><option value="peak">Summits</option><option value="town">Settlements</option><option value="resort">Ski area</option></select></div><div class="terrain-list">'+featureRows+'</div>'+
      '<div class="selected-place"><strong>'+safe(feature.name)+'</strong><span>'+featureKind[feature.kind]+(Number.isFinite(feature.elevationM)?' · '+safe(format(feature.elevationM,'elevation')):'')+'</span><code>'+coords(feature.lat,feature.lon,5)+'</code>'+(feature.kind==='resort'&&point.mappedName&&point.mappedName!==active.name?'<small>Mapped sector · '+safe(point.mappedName)+'</small>':'')+'<a href="'+safe(feature.sourceUrl)+'" target="_blank" rel="noopener">Source · '+safe(feature.source)+'</a></div>';
    $('kind-filter').value=featureGroup;
    $('kind-filter').onchange=e=>{featureGroup=e.target.value;renderLocal();};
  }
  function setFeatureRoute(){onRoute('#terrain/'+escapeId(active.id)+(feature.kind==='resort'?'':'/'+escapeId(feature.id)));}
  function selectFeature(p,move=true){
    if(!p||!active||mode!=='terrain')return;
    feature=p;if(move)terrain.focus(p);
    $('scene-coordinates').textContent=coords(p.lat,p.lon,4);renderLocal();setFeatureRoute();setDrawer(false);
    notice(p.name+' · '+featureKind[p.kind],1800);
  }
  function clearSelection(){
    if(mode==='terrain'){world();return;}
    switchToken++;active=null;feature=null;report.select(null);sphere.select(null);
    renderDirectory();onRoute('#overview');notice('');
  }
  function selectResort(id,restore=false){
    const next=byId.get(id);if(!next)return;
    if(active?.id===id&&mode==='world'&&!restore){clearSelection();return;}
    switchToken++;
    active=next;feature=places[id].find(p=>p.kind==='resort');
    query='';cluster=null;$('place-query').value='';
    if(region!=='All regions'&&region!==next.region){region='All regions';$('globe-region').value=region;}
    if(mode==='terrain'){terrain.stop();mode='world';syncMode();sphere.resume();}
    report.select(next);sphere.select(id);renderDirectory();setDrawer(false);
    const selectedRow=$('place-results').querySelector('[aria-pressed="true"]');
    if(selectedRow){
      const bounds=$('place-results').getBoundingClientRect(),box=selectedRow.getBoundingClientRect();
      if(box.top<bounds.top||box.bottom>bounds.bottom)$('place-results').scrollTop+=box.top-bounds.top;
    }
    sphere.fly(next.mapLat,next.mapLon,Math.max(2.4,sphere.view.zoom));
    onRoute('#globe/'+escapeId(id));notice('');
  }
  function enterTerrain(id,featureId=null,direct=false){
    const r=byId.get(id);if(!r)return;
    const list=places[id],p=list.find(x=>x.id===featureId)||list.find(x=>x.kind==='resort');
    if(mode==='terrain'&&active?.id===id){selectFeature(p);return;}
    const token=++switchToken;
    function arrive(){
      if(token!==switchToken)return;
      active=r;feature=p;featureGroup='all';mode='terrain';sphere.pause();syncMode();report.select(r);
      $('scene-coordinates').textContent=coords(p.lat,p.lon,4);renderLocal();setFeatureRoute();notice('');
      terrain.setLabels?.(labelsOn);
      Promise.resolve(terrain.show(r,list,p)).catch(()=>{if(token===switchToken)notice('Terrain could not load. Return to the Snowglobe and select this resort to retry.');});
    }
    setDrawer(false);sphere.select(r.id);
    if(mode==='world'&&!direct){notice('Flying to '+r.name+'…',1500);sphere.fly(r.mapLat,r.mapLon,Math.max(2.5,sphere.view.zoom),arrive);}
    else arrive();
  }
  function world(reset=true){
    switchToken++;terrain.stop();mode='world';syncMode();notice('');$('home-view').style.setProperty('--heading','0deg');sphere.resume();
    if(reset){query='';region='All regions';cluster=null;$('place-query').value='';$('globe-region').value=region;clearSelection();sphere.home();}
    else if(active){selectResort(active.id,true);}else{renderDirectory();onRoute('#overview');}
  }
  function zoomBy(factor){if(mode==='world')sphere.zoom(factor);else terrain.zoom(factor);}
  $('view-world').onclick=()=>world(mode==='world');$('view-terrain').onclick=()=>{const candidate=active||available.find(r=>region==='All regions'||r.region===region);if(mode==='world'&&candidate)enterTerrain(candidate.id);};
  $('scene-in').onclick=()=>zoomBy(1.45);$('scene-out').onclick=()=>zoomBy(1/1.45);
  $('home-view').onclick=()=>{if(mode==='world')world();else{const point=places[active.id].find(p=>p.kind==='resort');selectFeature(point);terrain.reset();}};
  $('scene-labels').onclick=()=>{labelsOn=!labelsOn;$('scene-labels').setAttribute('aria-pressed',String(labelsOn));sphere.setLabels(labelsOn);terrain.setLabels?.(labelsOn);};
  $('mobile-directory').onclick=()=>{setDrawer(!drawer);if(drawer&&mode==='world')$('place-query').focus();};
  $('place-query').addEventListener('input',e=>{query=e.target.value;cluster=null;renderDirectory();$('place-results').scrollTop=0;});
  $('globe-region').onchange=e=>{
    region=e.target.value;if(active&&region!=='All regions'&&active.region!==region)clearSelection();query='';cluster=null;$('place-query').value='';renderDirectory();
    const v=regionView[region];if(v)sphere.fly(...v);else sphere.home();
  };
  $('snow-sort').onclick=()=>{bySnow=!bySnow;renderDirectory();$('place-results').scrollTop=0;};
  $('overview').addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.hasAttribute('data-clear-resort'))clearSelection();
    else if(b.dataset.enter){if(b.dataset.feature)enterTerrain(b.dataset.enter,b.dataset.feature);else selectResort(b.dataset.enter);}
    else if(b.hasAttribute('data-world')){world(false);if(matchMedia('(max-width:760px)').matches)setDrawer(true);$('place-query').focus();}
    else if(b.hasAttribute('data-uncluster')){cluster=null;renderDirectory();}
    else if(b.dataset.pick)selectFeature(places[active.id].find(p=>p.id===b.dataset.pick));
    else if(b.hasAttribute('data-atlas-report'))openReport(active.id);
  });
  $('overview').addEventListener('keydown',e=>{if(e.key==='Escape'&&active){e.preventDefault();clearSelection();$('scene-area').focus();}});
  $('scene-area').onkeydown=e=>{
    if(e.target!==$('scene-area'))return;
    const steps={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-8],ArrowDown:[0,8]};
    if(steps[e.key]){e.preventDefault();const [x,y]=steps[e.key];if(mode==='world')sphere.orbit(x,y);else terrain.orbit?.(x,y);}
    else if(['+','=','-'].includes(e.key)){e.preventDefault();zoomBy(e.key==='-'?.77:1.3);}
    else if(e.key==='Home'){e.preventDefault();$('home-view').click();}
  };
  new ResizeObserver(()=>{if(mode==='terrain')terrain.resize();}).observe($('scene-area'));
  syncMode();renderDirectory();showLeader();
  return {
    enter:enterTerrain,select:id=>selectResort(id,true),clearSelection,world,
    page(open){shown=open;if(!open){switchToken++;notice('');sphere.pause();if(mode==='terrain')terrain.stop();}
      else if(mode==='world'){sphere.resume();}else{terrain.show(active,places[active.id],feature);}},
    refresh(){if(!shown)return;report.refresh();showLeader();renderDirectory();if(mode==='terrain')renderLocal();sphere.refresh();},
    get mode(){return mode;}
  };
}
