export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[char]);
export const fold = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu,'')
  .toLowerCase().replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const list = value => Array.isArray(value) ? value : value ? [value] : [];
export const prettyCount = n => n.toLocaleString('en-GB');
export function externalUrl(value) {
  try {const url = new URL(value); return ['https:','http:'].includes(url.protocol) ? escapeHtml(url.href) : '';}
  catch {return '';}
}
export function directoryRows(featured, dataset) {
  const models = new Map(featured.map(r => [r.id,r]));
  const joined = new Set();
  const domainNames = new Map([['verbier','4 Vallées'],['valdisere','Tignes – Val d’Isère'],['zermatt','Zermatt – Breuil-Cervinia']]);
  const rows = dataset.resorts.map(source => {
    const domainName = domainNames.get(source.featuredId);
    const f = domainName ? undefined : models.get(source.featuredId);
    if (f) joined.add(f.id);
    const lesArcs = source.id === 'osm-relation-5994162';
    const r = {...source, id:f?.id || (lesArcs ? 'les-arcs' : source.id),
      mappedId:source.id, mapLat:source.lat, mapLon:source.lon, range:f?.range, name:domainName || f?.name || (lesArcs ? 'Les Arcs' : source.name),
      lat:lesArcs ? 45.572 : f?.lat ?? source.lat,
      lon:lesArcs ? 6.827 : f?.lon ?? source.lon,
      elevation:lesArcs ? 2415 : f?.elevation ?? (Number.isFinite(source.base) && Number.isFinite(source.summit)
        ? Math.round((source.base+source.summit)/2) : null),
      countries:list(source.countries?.length ? source.countries : source.country || f?.country),
      country:f?.country || source.country, area:f?.area || source.region || source.locality || '',
      continent:f?.region || source.continent, official:f?.official || source.website,
      aliases:[...list(source.aliases),...list(source.localities),source.name,f?.range], featured:!!f};
    return r;
  });
  for (const f of featured) if (!joined.has(f.id)) rows.push({...f,featured:true,continent:f.region,
    countries:[f.country],aliases:[f.range],activities:['downhill']});
  const priority = new Map(featured.map((r,index)=>[r.id,index]));
  rows.sort((a,b)=>(priority.get(a.id)??999)-(priority.get(b.id)??999)
    || Number(!!a.unnamed)-Number(!!b.unnamed) || a.name.localeCompare(b.name));
  for (const r of rows) {
    r.searchName=fold(r.name);
    r.searchText=fold([r.name,...list(r.aliases),...r.countries,r.countryCode,r.locality,r.area,r.continent].join(' '));
  }
  return rows;
}
export function matches(r, text) {
  return !text || text.split(' ').every(word => r.searchText.includes(word));
}
export function suggestions(rows, text) {
  const q=fold(text);
  if (!q) return [];
  const rank=r=>r.searchName===q ? 0 : r.searchName.startsWith(q) ? 1 : r.searchName.includes(q) ? 2 : 3;
  return rows.filter(r=>matches(r,q)).sort((a,b)=>rank(a)-rank(b)).slice(0,12);
}

let groundPhotos={};
export function setPhotoCredits(credits){groundPhotos=credits;}
export function groundPhoto(r){return groundPhotos[r.id] || groundPhotos[r.sourceId] || groundPhotos[r.mappedId] || list(r.otherSourceIds).map(id=>groundPhotos[id]).find(Boolean);}
// The image bounds are centred on the mapped resort. This is an archival satellite mosaic.
export function satelliteUrl(r) {
  const R=6378137, lat=Math.max(-84,Math.min(84,r.lat))*Math.PI/180;
  const x=R*r.lon*Math.PI/180, y=R*Math.log(Math.tan(Math.PI/4+lat/2));
  const half=2200/Math.cos(lat);
  const bbox=[x-half,y-half/2,x+half,y+half/2].map(Math.round).join(',');
  const params=new URLSearchParams({service:'WMS',version:'1.1.1',request:'GetMap',layers:'s2cloudless-2024_3857',
    styles:'',srs:'EPSG:3857',bbox,width:640,height:320,format:'image/jpeg'});
  return 'https://tiles.maps.eox.at/map?'+params;
}
const esc=escapeHtml;
export function photoTag(r, eager=false) {
  const p=groundPhoto(r);
  return '<img data-place-image data-id="'+esc(r.id)+'" data-type="'+(p?'ground':'satellite')+
    '" src="'+esc(p?.src || satelliteUrl(r))+'" alt="'+esc(p?.title || ('Satellite view centred on '+r.name))+
    '" loading="'+(eager?'eager':'lazy')+'" decoding="async">';
}
export function photoCaption(r, forceSatellite=false) {
  const p=!forceSatellite && groundPhoto(r);
  if(p) return '<a href="'+externalUrl(p.source)+'" target="_blank" rel="noopener">'+esc(p.credit || 'Photo source')+
    '</a>'+(p.licenseUrl?' · <a href="'+externalUrl(p.licenseUrl)+'" target="_blank" rel="noopener">'+esc(p.license)+'</a>':'');
  return 'Satellite · <a href="https://cloudless.eox.at/" target="_blank" rel="noopener">EOxCloudless</a> by <a href="https://eox.at" target="_blank" rel="noopener">EOX IT Services GmbH</a> (Contains modified Copernicus Sentinel data 2024) · <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener">licence</a>';
}
export function installImageFallback(getRow) {
  document.addEventListener('error',event=>{
    const img=event.target;
    if(!img.matches?.('img[data-place-image]'))return;
    const r=getRow(img.dataset.id), wrap=img.closest('[data-picture]'), credit=wrap?.querySelector('.photo-credit');
    if(!r)return;
    if(img.dataset.type==='ground'){
      img.dataset.type='satellite'; img.alt='Satellite view centred on '+r.name; img.src=satelliteUrl(r);
      if(credit)credit.innerHTML=photoCaption(r,true);
    }else{
      img.hidden=true;wrap?.classList.add('no-image');
      if(credit)credit.textContent='Imagery unavailable';
    }
  },true);
}
