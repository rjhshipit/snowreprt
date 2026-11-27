import {regions} from './weather.js';
const palette={powder:'#327ab0',piste:'#348a66',warning:'#d46c36',neutral:'#71828b'};
const project=r=>[(r.lon+180)*3,(83-r.lat)*3];
const original={x:0,y:0,w:1080,h:445};
export function makeAtlas(resorts,paths,summary,open,labels) {
  const svg=document.querySelector('#atlas'), list=document.querySelector('#map-list'), picker=document.querySelector('#map-region');
  const ns='http://www.w3.org/2000/svg';
  const node=(tag,attrs)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
  const land=node('g',{'aria-hidden':'true'});
  for(const path of paths)land.append(node('path',{d:path,class:'land'}));
  const markers=node('g',{});svg.append(land,markers);
  picker.innerHTML=regions.map((region,i)=>'<option value="'+region+'">'+(i===0?'Whole world':region)+'</option>').join('');
  let view={...original},region=regions[0],drag=null,moved=false;
  function places(){return resorts.filter(r=>region===regions[0]||r.region===region);}
  function clamp(){view.x=Math.max(0,Math.min(1080-view.w,view.x));view.y=Math.max(-6,Math.min(455-view.h,view.y));}
  function frame(members){
    if(!members.length)return;
    const points=members.map(project),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
    const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
    const w=Math.min(1080,Math.max(17,(maxX-minX)*1.32,(maxY-minY)*2.43*1.38)),h=w*445/1080;
    view={x:(minX+maxX-w)/2,y:(minY+maxY-h)/2,w,h};clamp();paint();
  }
  function zoom(factor,center){
    const w=Math.max(4,Math.min(1080,view.w*factor)),h=w*445/1080;
    const x=center?.[0]??view.x+view.w/2,y=center?.[1]??view.y+view.h/2;
    view={x:x-w/2,y:y-h/2,w,h};clamp();paint();
  }
  function svgPosition(e){const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(svg.getScreenCTM().inverse());}
  function paint(){
    svg.setAttribute('viewBox',[view.x,view.y,view.w,view.h].join(' '));markers.replaceChildren();
    const scale=1/(svg.getScreenCTM()?.a||1),nearby=places().filter(r=>{const [x,y]=project(r);return x>=view.x&&x<=view.x+view.w&&y>=view.y&&y<=view.y+view.h;});
    const clusters=[];
    for(const item of nearby){
      const [x,y]=project(item);const c=clusters.find(g=>Math.hypot(g.x-x,g.y-y)<19*scale);
      if(c)c.items.push(item);else clusters.push({x,y,items:[item]});
    }
    for(const c of clusters){
      const n=c.items.length,multi=n>1,r=c.items[0],color=multi?'#223f52':palette[summary(r.id)?.signal||'neutral'];
      const title=multi?'Zoom to '+n+' nearby resorts':r.name;
      const g=node('g',{class:'marker',transform:'translate('+c.x+' '+c.y+') scale('+scale+')',role:'button',tabindex:'0','aria-label':title});
      const t=node('title',{});t.textContent=title;g.append(t,node('circle',{r:multi?12:9,fill:color,'fill-opacity':'.15'}),node('circle',{r:multi?9.5:5.1,fill:color,stroke:'white','stroke-width':'1.6'}));
      if(multi){const t=node('text',{'text-anchor':'middle',y:3.3,fill:'white','font-size':9,'font-family':'Barlow, sans-serif','font-weight':700});t.textContent=n;g.append(t);}
      const action=()=>{if(moved)return;if(!multi)open(r.id);else if(view.w<18)zoom(.4,[c.x,c.y]);else frame(c.items);};
      g.addEventListener('click',action);g.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();moved=false;action();}});markers.append(g);
    }
    list.innerHTML=nearby.length?nearby.map(r=>'<button class="map-list-row" data-resort="'+r.id+'"><b class="dot '+(summary(r.id)?.signal||'neutral')+'"></b><span><strong>'+r.name+'</strong><small>'+r.country+' · '+labels(summary(r.id)?.snow)+'</small></span></button>').join(''):'<p class="small-text" style="padding:15px">No tracked resorts in this view.</p>';
    document.querySelector('#map-count').textContent=nearby.length;
    document.querySelector('#zoom-in').disabled=view.w<=4;document.querySelector('#zoom-out').disabled=view.w>=1080;
  }
  picker.addEventListener('change',()=>{region=picker.value;if(region===regions[0]){view={...original};paint();}else frame(places());});
  document.querySelector('#zoom-in').onclick=()=>zoom(.55);document.querySelector('#zoom-out').onclick=()=>zoom(1.8);
  document.querySelector('#zoom-home').onclick=()=>{view={...original};region=regions[0];picker.value=region;paint();};
  svg.addEventListener('pointerdown',e=>{moved=false;if(e.target.closest('.marker')||view.w>=1080)return;const p=svgPosition(e);drag={x:p.x,y:p.y,clientX:e.clientX,clientY:e.clientY,left:view.x,top:view.y};svg.setPointerCapture(e.pointerId);svg.classList.add('drag');});
  svg.addEventListener('pointermove',e=>{if(!drag)return;const dx=(e.clientX-drag.clientX)/svg.getScreenCTM().a,dy=(e.clientY-drag.clientY)/svg.getScreenCTM().d;if(Math.abs(dx)+Math.abs(dy)>1)moved=true;view.x=drag.left-dx;view.y=drag.top-dy;clamp();paint();});
  for(const event of ['pointerup','pointercancel'])svg.addEventListener(event,()=>{drag=null;svg.classList.remove('drag');});
  list.addEventListener('click',e=>{const b=e.target.closest('[data-resort]');if(b)open(b.dataset.resort);});
  new ResizeObserver(()=>paint()).observe(svg);paint();return paint;
}
