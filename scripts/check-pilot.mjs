import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {observationHtml,operationsHtml} from '../pilot-report.js';
const root=new URL('../',import.meta.url);
const paths=JSON.parse(readFileSync(new URL('pilot-paths.json',import.meta.url)));
const sitemap=readFileSync(new URL('sitemap.xml',root),'utf8');
const entries=[...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(x=>x[1]);
assert.equal(new Set(entries).size,entries.length);
function get(path){return readFileSync(new URL(path.slice(1)+'index.html',root),'utf8');}
for(const url of entries){
  const path=new URL(url).pathname;
  assert(existsSync(new URL(path.slice(1)+(path.endsWith('/')?'index.html':''),root)),path);
}
for(const path of paths){
  const html=get(path);
  assert.equal(html.match(/<h1[ >]/g)?.length,1,path);
  assert(html.includes('rel="canonical" href="https://snowreprt.com'+path+'"'));
  const r=JSON.parse(html.match(/id="wx-point">(.*?)<\/script>/s)[1]);
  assert.equal(r.path,path);
  const first=html.indexOf('class="wx-section" id="forecast"'), snow=html.indexOf('id="snow"');
  assert(first>0 && snow>0);
  assert.equal(first<snow,r.pilot.zone.startsWith('Europe/'));
  for(const id of ['wx-values','wx-observation','wx-operations','wx-point'])assert.equal(html.split('id="'+id+'"').length,2);
  assert(!html.includes('id="wx-observation"></div>')&&!html.includes('id="wx-operations"></div>'));
  assert(html.includes(r.pilot.operator));
}
const now=Date.parse('2026-11-28T18:00:00Z');
const r={id:'mammoth', name:'Mammoth Mountain',pilot:{zone:'America/Los_Angeles',operator:'https://www.mammothmountain.com/'}};
assert.match(observationHtml(r,false,now),/unavailable/);
r.observation={station:'Main Lodge',snow24hCm:0,snowDepthCm:null,periodStart:'2026-11-27T08:00:00Z',periodEnd:'2026-11-28T08:00:00Z'};
assert.match(observationHtml(r,false,now),/local calendar day\)<\/strong> · <b>0 cm/);
r.observation.periodEnd='2026-11-28T15:00:00Z';
assert.match(observationHtml(r,false,now),/No midnight-to-midnight total/);
r.observation.periodEnd='2026-11-25T15:00:00Z';
assert.match(observationHtml(r,false,now),/archived reading/);
r.observation.periodEnd='2026-11-29T15:00:00Z';
assert.doesNotMatch(observationHtml(r,false,now),/in the 24 hours/);
r.operating={liftsOpen:0,liftsTotal:20,trailsOpen:0,trailsTotal:30,checkedAt:'2026-11-28T17:15:00Z'};
assert.match(operationsHtml(r,now),/0 of 20 lifts/);
assert.match(operationsHtml(r,now+8*3600000),/unconfirmed/);
const hokkaido=get('/resorts/by-region/japan-hokkaido-prefecture/').split('<main')[1].split('</main>')[0];
assert.equal(new Set([...hokkaido.matchAll(/href="([^"]+\/snow-report\/)"/g)].map(x=>x[1])).size,132);
for(const [old,dest] of [['/resorts/switzerland/avoriaz/snow-report/','/resorts/france/avoriaz/snow-report/'],['/resorts/by-region/hokkaido/','/resorts/by-region/japan-hokkaido-prefecture/']]){
  assert(!entries.includes('https://snowreprt.com'+old));assert(entries.includes('https://snowreprt.com'+dest));
  assert(get(old).includes('content="0;url='+dest+'"'));
}
console.log('Pilot reports, calendar-day and status fixtures, geography and '+entries.length+' sitemap targets passed.');
