// Orthographic earth projection with the same camera convention for texture, labels and picking.
import {createGlobeRelief} from './globe-relief.js';
const RAD = Math.PI / 180;
const TAU = Math.PI * 2;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const wrap = deg => ((deg + 540) % 360) - 180;
export const startingView = {lat:46, lon:8, zoom:1};
const signalColours = {powder:'#8cd9ff',piste:'#9ce3af',warning:'#ffad74',neutral:'#f2e2c0'};

function makeGPU(image) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', {alpha:true,antialias:false,premultipliedAlpha:false,depth:false});
  if (!gl) return null;
  const makeShader=(kind,source)=>{
    const result=gl.createShader(kind);gl.shaderSource(result,source);gl.compileShader(result);
    if(!gl.getShaderParameter(result,gl.COMPILE_STATUS))throw new Error('Earth shader unavailable');
    return result;
  };
  const v=makeShader(gl.VERTEX_SHADER,'attribute vec2 pos;void main(){gl_Position=vec4(pos,0.,1.);}');
  const f=makeShader(gl.FRAGMENT_SHADER,`
    precision highp float;
    uniform vec2 resolution;
    uniform float radius, lat, lon;
    uniform sampler2D earth;
    const float PI=3.14159265;
    void main(){
      vec2 p=(gl_FragCoord.xy-0.5*resolution)/radius;
      float len=dot(p,p);
      if(len>1.){gl_FragColor=vec4(0.);return;}
      float z=sqrt(1.-len);
      float phi=asin(clamp(p.y*cos(lat)+z*sin(lat),-1.,1.));
      float lambda=lon+atan(p.x,z*cos(lat)-p.y*sin(lat));
      vec3 c=texture2D(earth,vec2(fract(lambda/(2.*PI)+.5),.5-phi/PI)).rgb;
      float light=.78+.27*dot(vec3(p,z),vec3(-.42,.57,.70));
      c*=light;
      float rim=pow(1.-z,4.);
      c=mix(c,vec3(.53,.82,.96),rim*.57);
      gl_FragColor=vec4(c,1.);
    }`);
  const program=gl.createProgram();gl.attachShader(program,v);gl.attachShader(program,f);gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))return null;
  gl.useProgram(program);
  const verts=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,verts);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW);
  const position=gl.getAttribLocation(program,'pos');gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0);
  const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,image);
  const uniform=name=>gl.getUniformLocation(program,name);
  const u={resolution:uniform('resolution'), radius:uniform('radius'),lat:uniform('lat'),lon:uniform('lon')};
  return {canvas, draw(w,h,rad,view,dpr){
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);gl.viewport(0,0,canvas.width,canvas.height);}
    gl.uniform2f(u.resolution,canvas.width,canvas.height);gl.uniform1f(u.radius,rad*dpr);
    gl.uniform1f(u.lat,view.lat*RAD);gl.uniform1f(u.lon,view.lon*RAD);gl.drawArrays(gl.TRIANGLES,0,6);
  }};
}
function makeCPU(image) {
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d'),src=document.createElement('canvas');
  src.width=image.width;src.height=image.height;
  const reader=src.getContext('2d',{willReadFrequently:true});reader.drawImage(image,0,0);
  const pixels=reader.getImageData(0,0,src.width,src.height).data;
  const texW=src.width,texH=src.height;
  let frame=null,lookup=null,radPrev=0;
  return {canvas,draw(w,h,r,view,dpr,moving){
    const scale=moving?Math.min(.85,500/Math.max(w,h)):Math.min(dpr,1.42,1250/Math.max(w,h));
    const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale)),radius=r*scale;
    if(!frame||frame.width!==width||frame.height!==height||radPrev!==radius){
      canvas.width=width;canvas.height=height;frame=ctx.createImageData(width,height);
      lookup=new Float32Array(width*height*3);lookup.fill(-2);
      const x0=Math.max(0,Math.floor(width/2-radius)),x1=Math.min(width,Math.ceil(width/2+radius));
      for(let y=0;y<height;y++){
        const north=(height/2-y-.5)/radius;
        for(let x=x0;x<x1;x++){
          const east=(x+.5-width/2)/radius,r2=north*north+east*east;if(r2>=1)continue;
          const k=(y*width+x)*3;lookup[k]=east;lookup[k+1]=north;lookup[k+2]=Math.sqrt(1-r2);
        }
      }
      radPrev=radius;
    }
    const out=frame.data,phi=view.lat*RAD,lambda=view.lon*RAD,cp=Math.cos(phi),sp=Math.sin(phi);
    for(let k=0,o=0;k<lookup.length;k+=3,o+=4){
      const east=lookup[k];if(east===-2)continue;
      const north=lookup[k+1],z=lookup[k+2];
      const lat=Math.asin(clamp(north*cp+z*sp,-1,1)),lon=lambda+Math.atan2(east,z*cp-north*sp);
      let u=(lon/TAU+.5)%1;if(u<0)u++;
      const pixel=4*(Math.min(texH-1,Math.floor((.5-lat/Math.PI)*texH))*texW+Math.min(texW-1,Math.floor(u*texW)));
      const light=.78+.27*(-.42*east+.57*north+.70*z),rim=(1-z)**4*.57,lit=light*(1-rim);
      out[o]=pixels[pixel]*lit+135*rim;out[o+1]=pixels[pixel+1]*lit+209*rim;out[o+2]=pixels[pixel+2]*lit+245*rim;out[o+3]=255;
    }
    ctx.putImageData(frame,0,0);
  }};
}
const rectOverlap=(a,b)=>a.x<b.x+b.w && a.x+a.w>b.x && a.y<b.y+b.h && a.y+a.h>b.y;
export function createSphere(holder, {resorts, labels, localPlaces, getSignal, onPick, onCluster, onChange, onClear, onReady}) {
  const overlay=document.createElement('canvas');
  overlay.className='sphere-overlay';overlay.setAttribute('aria-hidden','true');
  holder.append(overlay);const ctx=overlay.getContext('2d');
  let engine=null,w=0,h=0,radius=0,dpr=1,active=true;
  let view={...startingView}, markers=resorts,selected=null,rAF=0,settled=0,flight=0,moving=false,labelsOn=true;
  const hits=[];
  const relief=createGlobeRelief(resorts.filter(r=>r.hasTerrain),invalidate);
  const vectors=new Map(resorts.map(r=>{
    const lat=r.mapLat*RAD,lon=r.mapLon*RAD,cosLat=Math.cos(lat);
    return [r.id,[cosLat*Math.cos(lon),cosLat*Math.sin(lon),Math.sin(lat)]];
  }));
  const halo=holder.querySelector('.earth-halo');
  const scale=document.createElement('div');
  scale.className='globe-scale';scale.hidden=true;
  holder.append(scale);
  const labelLayer=document.createElement('div');
  labelLayer.className='globe-place-labels';
  labelLayer.setAttribute('role','group');labelLayer.setAttribute('aria-label','Resorts on the globe');
  holder.append(labelLayer);
  const labelNodes=new Map(),priority=new Map(resorts.map((r,i)=>[r.id,i]));
  function pick(group){if(group.members.length>1)onCluster(group.members);else onPick(group.members[0]);}
  function syncLabel(g,box,name){
    const main=g.members[0],isGroup=g.members.length>1;
    let button=labelNodes.get(main.id);
    if(!button){
      button=document.createElement('button');button.type='button';button.className='globe-place-label';
      button.onclick=e=>{if(e.detail===0)pick(button.group);};
      labelLayer.append(button);labelNodes.set(main.id,button);
    }
    button.group=g;
    const accessible=isGroup?'Explore '+g.members.length+' resorts near '+main.name:main.name;
    button.classList.toggle('is-cluster',isGroup);
    button.classList.toggle('count-only',isGroup&&name===String(g.members.length));
    if(isGroup)button.title=accessible;else button.removeAttribute('title');
    if(button.getAttribute('aria-label')!==accessible)button.setAttribute('aria-label',accessible);
    if(isGroup)button.removeAttribute('aria-pressed');else button.setAttribute('aria-pressed',String(main.id===selected));
    if(button.textContent!==name)button.textContent=name;
    button.style.transform='translate('+Math.round(box.x)+'px,'+Math.round(box.y)+'px)';
    button.style.width=box.w+'px';button.style.height=box.h+'px';
  }
  async function loadEarth() {
    for (const file of ['earth-preview.webp', 'earth.webp']) {
      try {
        const image = new Image();
        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = reject;
          image.src = new URL('./globe/' + file, import.meta.url).href;
        });
        let next;
        try { next = makeGPU(image); } catch { /* Use the canvas renderer. */ }
        next ||= makeCPU(image);
        next.canvas.className = 'earth-surface';
        const previous = engine;
        engine = next;
        holder.prepend(next.canvas);
        previous?.canvas.remove();
        next.canvas.addEventListener('webglcontextlost', event => {
          event.preventDefault();
          if (engine !== next) return;
          const fallback = makeCPU(image);
          fallback.canvas.className = 'earth-surface';
          next.canvas.replaceWith(fallback.canvas);
          engine = fallback;
          invalidate();
        });
        if (!previous) onReady?.();
        invalidate();
      } catch {
        // Keep the working preview if the detailed texture is unavailable.
      }
    }
    if (!engine) onReady?.('The globe texture could not load. Reload or choose a resort from the directory.');
  }
  loadEarth();
  const project=(lat,lon)=>{
    const dl=wrap(lon-view.lon)*RAD,p=lat*RAD,c=Math.cos(p),s=Math.sin(p),sp=Math.sin(view.lat*RAD),cp=Math.cos(view.lat*RAD);
    const east=c*Math.sin(dl),north=s*cp-c*Math.cos(dl)*sp,z=s*sp+c*Math.cos(dl)*cp;
    return {x:w/2+radius*east,y:h/2-radius*north,z};
  };
  function drawGrid(){
    ctx.strokeStyle='rgba(209,232,244,.21)';ctx.lineWidth=.6;
    const stroke=points=>{
      ctx.beginPath();let prev=false;
      for(const [lat,lon] of points){const p=project(lat,lon);if(p.z<.015){prev=false;continue;}if(prev)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);prev=true;}
      ctx.stroke();
    };
    const spacing=view.zoom>3?10:30;
    for(let a=-90+spacing;a<90;a+=spacing){const pts=[];for(let b=-180;b<=180;b+=3)pts.push([a,b]);stroke(pts);}
    for(let b=-180;b<180;b+=spacing){const pts=[];for(let a=-90;a<=90;a+=3)pts.push([a,b]);stroke(pts);}
  }
  const chrome=holder.closest('.atlas-viewport').querySelectorAll('.scene-top,.scene-labels,.map-tools,.globe-report,.globe-leader,.mobile-local-report,.scene-notice,.map-hint,.scene-coordinates,.globe-scale');
  function controlBounds(){
    const frame=holder.getBoundingClientRect(),boxes=[];
    for(const element of chrome){
      const b=element.getBoundingClientRect();
      if(b.width&&b.height&&b.bottom>frame.top&&b.top<frame.bottom){
        boxes.push({x:b.left-frame.left-4,y:b.top-frame.top-4,w:b.width+8,h:b.height+8});
      }
    }
    return boxes;
  }
  function placePins(){
    hits.length=0;
    const groups=[],grid=new Map(),visibleLabels=new Set();
    const gap=view.zoom<2?30:view.zoom<12?24:18;
    const individual=view.zoom>=2.35;
    const lng=view.lon*RAD,lat=view.lat*RAD;
    const cl=Math.cos(lng),sl=Math.sin(lng),cp=Math.cos(lat),sp=Math.sin(lat);
    // Group only overlapping screen positions. Each marker checks nearby cells as the camera moves.
    for(const r of markers){
      const [vx,vy,vz]=vectors.get(r.id);
      const forward=vx*cl+vy*sl,z=vz*sp+forward*cp;
      if(z<=.06)continue;
      const x=w/2+radius*(vy*cl-vx*sl),y=h/2-radius*(vz*cp-forward*sp);
      if(x<0||y<0||x>w||y>h)continue;
      const gx=Math.floor(x/gap),gy=Math.floor(y/gap);
      let neighbor,nearest=gap*gap;
      if(r.id!==selected){
        for(let ix=gx-1;ix<=gx+1;ix++)for(let iy=gy-1;iy<=gy+1;iy++){
          for(const g of grid.get(ix+','+iy)||[]){
            const d=(g.x-x)**2+(g.y-y)**2;
            if(d<nearest){nearest=d;neighbor=g;}
          }
        }
      }
      if(neighbor){neighbor.members.push(r);continue;}
      const g={x,y,z,members:[r]};groups.push(g);
      if(r.id!==selected){
        const key=gx+','+gy;
        if(!grid.has(key))grid.set(key,[]);
        grid.get(key).push(g);
      }
    }
    for(const g of groups)g.members.sort((a,b)=>priority.get(a.id)-priority.get(b.id));
    groups.sort((a,b)=>Number(b.members[0].id===selected)-Number(a.members[0].id===selected)||priority.get(a.members[0].id)-priority.get(b.members[0].id));
    const reserved=controlBounds();
    const occupied=[...reserved,...groups.map(g=>({x:g.x-10,y:g.y-10,w:20,h:20,g}))];
    const fits=(box,g)=>box.x>=4&&box.y>=4&&box.x+box.w<=w-4&&box.y+box.h<=h-4&&
      !occupied.some(other=>other.g!==g&&rectOverlap(box,other));
    // Give a group one selectable count. Fall back to a round marker in tight spaces.
    if(labelsOn)for(const g of groups){
      if(g.members.length<2)continue;
      const name=view.zoom>=4?g.members[0].name+' +'+(g.members.length-1):g.members.length+' resorts';
      ctx.font='bold 12px Barlow,sans-serif';
      const width=Math.ceil(ctx.measureText(name).width)+18,height=26;
      const box={x:g.x-width/2,y:g.y-height/2,w:width,h:height};
      if(!fits(box,g))continue;
      syncLabel(g,box,name);visibleLabels.add(g.members[0].id);
      occupied.push(box);hits.push({g,rect:box});g.hasBadge=true;
    }
    for(const g of groups){
      if(g.hasBadge)continue;
      const chosen=g.members.find(r=>r.id===selected)??g.members[0];
      const selectedGroup=g.members.some(r=>r.id===selected),n=g.members.length,c=signalColours[getSignal(chosen.id)]||signalColours.neutral;
      const size=selectedGroup?8:n>1?10.2:5.4;
      ctx.beginPath();ctx.arc(g.x,g.y,size+4,0,TAU);ctx.fillStyle='rgba(10,26,37,.35)';ctx.fill();
      ctx.strokeStyle=selectedGroup?'#ff914e':c;ctx.lineWidth=selectedGroup?3:1.15;ctx.stroke();
      ctx.beginPath();ctx.arc(g.x,g.y,size,0,TAU);ctx.fillStyle=selectedGroup?'#ff914e':n>1?'#182c3b':c;ctx.fill();ctx.strokeStyle='#e8f6ff';ctx.lineWidth=.9;ctx.stroke();
      if(n>1&&labelsOn&&!reserved.some(b=>rectOverlap({x:g.x-size,y:g.y-size,w:size*2,h:size*2},b))){
        const box={x:g.x-size-3,y:g.y-size-3,w:2*(size+3),h:2*(size+3)};
        syncLabel(g,box,String(n));visibleLabels.add(g.members[0].id);
      }else if(n>1){ctx.font='bold 11px Barlow, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='white';ctx.fillText(n,g.x,g.y+.3);}
      hits.push({g,rect:{x:g.x-size-6,y:g.y-size-6,w:2*(size+6),h:2*(size+6)}});
    }
    if(!labelsOn){labelLayer.hidden=true;return;}
    labelLayer.hidden=false;
    // Label collision is evaluated in screen pixels, independent of geographic zoom.
    for(const g of groups){
      if(g.members.length>1)continue;
      const main=g.members[0],name=main.name;
      const isSelected=main.id===selected;
      ctx.font=(isSelected?'800 ':'600 ')+(isSelected?'14':w<440?'11':'12')+'px Barlow, sans-serif';
      const width=Math.ceil(ctx.measureText(name).width)+20,height=w<440?24:26;
      const candidates=[[13,-height-9],[-width-13,-height-9],[13,7],[-width-13,7],[18,-height/2],[-width-18,-height/2]];
      if(individual)for(const distance of [28,54,80,106]){
        candidates.push([17,-height-distance],[-width-17,-height-distance],[17,distance],[-width-17,distance]);
      }
      for(const [dx,dy] of candidates){
        const box={x:g.x+dx,y:g.y+dy,w:width,h:height};
        if(!fits(box,g))continue;
        ctx.beginPath();ctx.moveTo(g.x,g.y);ctx.lineTo(dx<0?box.x+box.w:box.x,box.y+height/2);ctx.strokeStyle='rgba(222,240,248,.8)';ctx.stroke();
        syncLabel(g,box,name);visibleLabels.add(main.id);
        occupied.push(box);hits.push({g,rect:box});break;
      }
    }
    for(const [id,node] of labelNodes)if(!visibleLabels.has(id)){node.remove();labelNodes.delete(id);}
    const labelPool=view.zoom>=80?localPlaces:labels.filter(l=>view.zoom>1.9?l.level==='country':l.level==='region');
    for(const l of labelPool){
      const p=project(l.lat,l.lon);if(p.z<.42||p.x<22||p.x>w-22||p.y<25||p.y>h-25)continue;
      const title=l.kind?l.name:l.name.toUpperCase();ctx.font='500 '+(w<450?9:11)+'px "IBM Plex Mono",monospace';const tw=ctx.measureText(title).width;
      const box={x:p.x-tw/2-6,y:p.y-8,w:tw+12,h:16};if(occupied.some(b=>rectOverlap(box,b)))continue;
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.strokeStyle='rgba(12,30,37,.7)';ctx.lineWidth=2.3;ctx.strokeText(title,p.x,p.y);ctx.fillStyle='rgba(244,250,248,.9)';ctx.fillText(title,p.x,p.y);occupied.push(box);
    }
  }
  function draw(){
    rAF=0;if(!active||!w||!h)return;
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    radius=Math.min(w*.445,h*.423)*view.zoom;
    halo.hidden=radius>Math.hypot(w,h)/2+110;
    if(!halo.hidden)holder.style.setProperty('--earth-size',2*radius+'px');
    engine?.draw(w,h,radius,view,dpr,moving);
    if(engine && view.zoom<20)drawGrid();
    if(view.zoom>=32)relief(ctx,project,radius,w,h,moving);
    scale.hidden=view.zoom<8;
    if(!scale.hidden){
      const metresPerPixel=6371000/radius, target=85*metresPerPixel;
      const unit=10**Math.floor(Math.log10(target));
      const distance=([5,2,1].find(value=>value*unit<=target)??1)*unit;
      scale.textContent=distance>=1000?(distance/1000)+' km':distance+' m';
      scale.style.width=(distance/metresPerPixel)+'px';
    }
    placePins();
    onChange(view);
  }
  function invalidate(){if(!rAF&&active)rAF=requestAnimationFrame(draw);}
  function resize(){const box=holder.getBoundingClientRect();if(!box.width||!box.height)return;
    w=box.width;h=box.height;dpr=Math.min(devicePixelRatio||1,2);overlay.width=Math.round(w*dpr);overlay.height=Math.round(h*dpr);invalidate();}
  const observer=new ResizeObserver(resize);observer.observe(holder);
  function activity(){moving=true;clearTimeout(settled);settled=setTimeout(()=>{moving=false;invalidate();},110);invalidate();}
  const pointers=new Map();let oldDist=0,pressed=null,dragged=false;
  function cancelFlight(){cancelAnimationFrame(flight);flight=0;}
  function orbit(dx,dy){const rate=72/Math.max(70,radius);view.lon=wrap(view.lon-dx*rate/Math.max(.5,Math.cos(RAD*view.lat)));view.lat=clamp(view.lat+dy*rate,-88,88);activity();}
  function zoom(factor,clientX,clientY){
    cancelFlight();
    const nextZoom=clamp(view.zoom*factor,.72,2048);
    if(nextZoom===view.zoom)return;
    // Keep the same geographic point under the mouse or pinch midpoint.
    if(Number.isFinite(clientX)&&Number.isFinite(clientY)){
      const box=holder.getBoundingClientRect(),dx=clientX-box.left-w/2,dy=h/2-(clientY-box.top);
      const baseRadius=Math.min(w*.445,h*.423);
      const from=baseRadius*view.zoom,to=baseRadius*nextZoom;
      const east=dx/from,north=dy/from,nextEast=dx/to,nextNorth=dy/to;
      if(east*east+north*north<1 && nextEast*nextEast+nextNorth*nextNorth<1){
        const lat=view.lat*RAD,z=Math.sqrt(1-east*east-north*north);
        const sinLat=north*Math.cos(lat)+z*Math.sin(lat);
        const lon=view.lon+Math.atan2(east,z*Math.cos(lat)-north*Math.sin(lat))/RAD;
        const nextZ=Math.sqrt(1-nextEast*nextEast-nextNorth*nextNorth);
        const offset=Math.atan2(nextNorth,nextZ),angle=Math.asin(clamp(sinLat/Math.hypot(nextNorth,nextZ),-1,1));
        const possible=[angle-offset,Math.PI-angle-offset,-Math.PI-angle-offset].filter(a=>Math.abs(a)<=Math.PI/2);
        const target=possible.sort((a,b)=>Math.abs(a-lat)-Math.abs(b-lat))[0];
        if(target!==undefined){
          view.lat=clamp(target/RAD,-88,88);
          const phi=view.lat*RAD;
          view.lon=wrap(lon-Math.atan2(nextEast,nextZ*Math.cos(phi)-nextNorth*Math.sin(phi))/RAD);
        }
      }
    }
    view.zoom=nextZoom;activity();
  }
  function hitAt(event){const rect=overlay.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;return hits.find(h=>x>=h.rect.x&&x<=h.rect.x+h.rect.w&&y>=h.rect.y&&y<=h.rect.y+h.rect.h)?.g;}
  holder.onpointerdown=e=>{cancelFlight();holder.setPointerCapture(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pointers.size===1){pressed={x:e.clientX,y:e.clientY};dragged=false;}else{dragged=true;const [a,b]=[...pointers.values()];oldDist=Math.hypot(a.x-b.x,a.y-b.y);}overlay.classList.add('dragging');};
  holder.onpointermove=e=>{const last=pointers.get(e.pointerId);if(!last){overlay.style.cursor=hitAt(e)?'pointer':'grab';return;}
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointers.size>1){const [a,b]=[...pointers.values()],d=Math.hypot(a.x-b.x,a.y-b.y);if(oldDist>0)zoom(d/oldDist,(a.x+b.x)/2,(a.y+b.y)/2);oldDist=d;return;}
    if(pressed&&Math.hypot(e.clientX-pressed.x,e.clientY-pressed.y)>3)dragged=true;
    if(dragged)orbit(e.clientX-last.x,e.clientY-last.y);
  };
  holder.onpointerup=e=>{pointers.delete(e.pointerId);if(!pointers.size){overlay.classList.remove('dragging');if(!dragged){const g=hitAt(e);if(g)pick(g);else onClear?.();}pressed=null;}};
  holder.onpointercancel=e=>{pointers.delete(e.pointerId);dragged=true;overlay.classList.remove('dragging');};
  function fly(lat,lon,z=1.5,done){
    cancelFlight();clearTimeout(settled);const start=performance.now(),from={...view},dLon=wrap(lon-view.lon);
    const duration=matchMedia('(prefers-reduced-motion: reduce)').matches?0:650;
    const tick=now=>{
      const t=duration?clamp((now-start)/duration,0,1):1,f=t*t*(3-2*t);
      view={lat:from.lat+(lat-from.lat)*f,lon:wrap(from.lon+dLon*f),zoom:from.zoom+(z-from.zoom)*f};
      moving=t<1;invalidate();if(t<1)flight=requestAnimationFrame(tick);else{flight=0;done?.();}
    };
    flight=requestAnimationFrame(tick);
  }
  function pause(){active=false;cancelFlight();clearTimeout(settled);moving=false;}
  function resume(){active=true;resize();}
  function fit(items,minZoom=1){
    if(!items.length)return;
    let x=0,y=0,z=0;
    for(const r of items){const v=vectors.get(r.id);x+=v[0];y+=v[1];z+=v[2];}
    const lat=Math.atan2(z,Math.hypot(x,y)),lon=Math.atan2(y,x);
    let ex=.005,ey=.005,behind=false;
    for(const r of items){
      const [vx,vy,vz]=vectors.get(r.id),forward=vx*Math.cos(lon)+vy*Math.sin(lon);
      ex=Math.max(ex,Math.abs(vy*Math.cos(lon)-vx*Math.sin(lon)));
      ey=Math.max(ey,Math.abs(vz*Math.cos(lat)-forward*Math.sin(lat)));
      if(vz*Math.sin(lat)+forward*Math.cos(lat)<0)behind=true;
    }
    const base=Math.max(1,Math.min(w*.445,h*.423));
    const zoom=behind?1:Math.min(w*.40/(ex*base),h*.35/(ey*base),160);
    fly(lat/RAD,lon/RAD,clamp(Math.max(minZoom,zoom),.72,2048));
  }
  return {zoom,fly,fit,orbit,pause,resume,resize,refresh:invalidate,select:id=>{selected=id;invalidate();},
    setPlaces:items=>{markers=items;invalidate();},setLabels:visible=>{labelsOn=visible;invalidate();},
    home:()=>fly(startingView.lat,startingView.lon,startingView.zoom),get view(){return {...view};}};
}
