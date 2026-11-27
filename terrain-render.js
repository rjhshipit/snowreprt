// Local tangent-plane terrain in metres. Rows of the packaged DEM run north to south.
const DEG = Math.PI / 180;
const RELIEF = 1.4;
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const mix = (a,b,t) => a + (b-a)*t;
const asset = name => new URL('./terrain/'+name, import.meta.url);
let indexPromise;
const grids = new Map();

export async function loadGrid(id) {
  if (!/^[a-z0-9-]+$/.test(id)) throw Error('Unknown terrain');
  if (!indexPromise) indexPromise = fetch(asset('index.json')).then(r => {
    if (!r.ok) throw Error('Terrain index unavailable');
    return r.json();
  }).catch(e => { indexPromise = null; throw e; });
  const info = (await indexPromise)[id];
  if (!info) throw Error('Missing terrain');
  if (!grids.has(id)) {
    const pending = fetch(asset(id+'.dem')).then(async r => {
      if (!r.ok) throw Error('Elevation grid unavailable');
      const bytes = await r.arrayBuffer();
      if (bytes.byteLength !== 2 * info.n * info.n) throw Error('Incomplete elevation grid');
      return prepare(info, new Int16Array(bytes));
    }).catch(e => {grids.delete(id); throw e;});
    grids.set(id, pending);
  }
  return grids.get(id);
}

function prepare(meta, h) {
  const n = meta.n, step = meta.side/(n-1);
  const rgb = new Uint8ClampedArray(h.length*3);
  const palette = [
    [0,45,78,78], [.22,66,103,98], [.46,109,138,135],
    [.67,162,178,171], [.85,198,209,205], [1,226,231,225]
  ];
  const low = meta.p10 - .21*(meta.p95-meta.p10), high = meta.p95 + .06*(meta.max-meta.p95);
  const directions = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[-1,1],[1,-1]];
  const at = (i,j) => h[clamp(j,0,n-1)*n+clamp(i,0,n-1)];
  for (let j=0;j<n;j++) for(let i=0;i<n;i++) {
    const idx=j*n+i, z=h[idx];
    const dx=(at(i+1,j)-at(i-1,j))/(2*step);
    const north=(at(i,j-1)-at(i,j+1))/(2*step);
    const normal=1/Math.sqrt(1+dx*dx+north*north);
    // Oblique daylight from the north-west, plus horizon shadowing in narrow valleys.
    const direct=clamp((.67*dx-.42*north+.55)*normal,-.3,1);
    let horizon=0;
    for (const [a,b] of directions) {
      let slope=0;
      for(const reach of [4,12,30]) {
        const drop=at(i+a*reach,j+b*reach)-z;
        slope=Math.max(slope,drop/(reach*step*(a&&b?1.4142:1)));
      }
      horizon+=Math.min(slope,.9);
    }
    const towardLight = Math.max(...[3,9,21,45].map(reach =>
      (at(i-reach,j-Math.round(reach*.65))-z)/(reach*step*1.19)));
    const shadow=clamp((towardLight-.47)*1.8,0,.31);
    const shade=clamp(.62 + Math.min(.98,direct)*.73 - horizon*.021 - shadow,.48,1.21);
    const f=clamp((z-low)/Math.max(high-low,100),0,1);
    let k=1;while(k<palette.length-1 && palette[k][0]<f)k++;
    const p=palette[k-1],q=palette[k],t=(f-p[0])/(q[0]-p[0]);
    for(let c=0;c<3;c++) {
      const base=mix(p[c+1],q[c+1],t);
      const blueShade= c===0 ? 0 : c===1 ? 10 : 29;
      rgb[3*idx+c]=base*shade+blueShade*Math.max(0,1.1-shade);
    }
  }
  return {...meta,h,rgb};
}

function groundXY(g, feature) {
  const [west,south,east,north]=g.bounds;
  return [((feature.lon-west)/(east-west)-.5)*g.side, ((feature.lat-south)/(north-south)-.5)*g.side];
}
function groundHeight(g,x,y) {
  const gx=clamp((x/g.side+.5)*(g.n-1),0,g.n-1),gy=clamp((.5-y/g.side)*(g.n-1),0,g.n-1);
  const ix=Math.min(g.n-2,Math.floor(gx)),iy=Math.min(g.n-2,Math.floor(gy)),i=iy*g.n+ix;
  return mix(mix(g.h[i],g.h[i+1],gx-ix),mix(g.h[i+g.n],g.h[i+g.n+1],gx-ix),gy-iy);
}
const themes = {
  resort: {color:'#ff9155',line:'#ffb17c'}, peak:{color:'#f3f7f4',line:'#e5f1ef'},
  town:{color:'#95d9e6',line:'#98cdd8'}
};
function drawTag(ctx, point, feature, selected, placed, bounds, labels) {
  const theme=themes[feature.kind]||themes.resort, {x,y}=point;
  ctx.font=(selected?'600 ':'500 ')+'12px Barlow, system-ui, sans-serif';
  const width=Math.ceil(ctx.measureText(feature.name).width+24);
  const stem=selected?22:14, top=y-stem;
  const options=[[x+7,top-12],[x-width-7,top-12],[x-width/2,top-29],[x-width/2,y+12]];
  const choose=labels && options.find(([left,upper])=>{
    if(left<5||upper<5||left+width>bounds.w-5||upper+23>bounds.h-5)return false;
    return placed.every(p=>left>p.right+3||left+width<p.left-3||upper>p.bottom+2||upper+23<p.top-2);
  });
  ctx.beginPath();ctx.strokeStyle='rgba(16,35,47,.74)';ctx.lineWidth=3;
  ctx.moveTo(x,y+1);ctx.lineTo(x,top);ctx.stroke();
  ctx.strokeStyle=theme.line;ctx.lineWidth=1;ctx.stroke();
  ctx.beginPath();ctx.fillStyle='#162d3d';ctx.strokeStyle=theme.color;ctx.lineWidth=selected?2.6:1.7;
  if(feature.kind==='peak'){ctx.moveTo(x,top-4);ctx.lineTo(x+4,top+3);ctx.lineTo(x-4,top+3);ctx.closePath();}
  else if(feature.kind==='town')ctx.rect(x-3,top-3,6,6);
  else ctx.arc(x,top,selected?5:4,0,2*Math.PI);
  ctx.fill();ctx.stroke();
  const hit={x,y:top,feature};
  if(choose){
    const [left,upper]=choose;
    ctx.beginPath();ctx.roundRect(left,upper,width,23,4);
    ctx.fillStyle=selected?'rgba(24,47,60,.97)':'rgba(18,38,52,.88)';ctx.fill();
    ctx.lineWidth=1;ctx.strokeStyle=selected?theme.color:'rgba(193,222,226,.3)';ctx.stroke();
    ctx.fillStyle=theme.color;ctx.beginPath();ctx.arc(left+8,upper+11.5,2,0,2*Math.PI);ctx.fill();
    ctx.fillStyle='#f2f6f4';ctx.textBaseline='middle';ctx.fillText(feature.name,left+14,upper+11.5);
    Object.assign(hit,{left,right:left+width,top:upper,bottom:upper+23});placed.push(hit);
  }
  return hit;
}

// Pixel-centre rasterization with a depth buffer lets north-facing walls hide geometry behind them.
function rasterTriangle(a,b,c, sx,sy,sz, colors, elev, width,height, pixel,depth, contourStep) {
  let ax=sx[a],ay=sy[a],bx=sx[b],by=sy[b],cx=sx[c],cy=sy[c];
  const abx=bx-ax,aby=by-ay,acx=cx-ax,acy=cy-ay;
  const det=abx*acy-aby*acx;
  if(Math.abs(det)<.02)return;
  const minx=clamp(Math.ceil(Math.min(ax,bx,cx)-.5),0,width-1);
  const maxx=clamp(Math.floor(Math.max(ax,bx,cx)-.5),0,width-1);
  const miny=clamp(Math.ceil(Math.min(ay,by,cy)-.5),0,height-1);
  const maxy=clamp(Math.floor(Math.max(ay,by,cy)-.5),0,height-1);
  if(minx>maxx||miny>maxy)return;
  const ux=acy/det,uy=-acx/det,vx=-aby/det,vy=abx/det;
  const za=sz[a],dzb=sz[b]-za,dzc=sz[c]-za;
  const ea=elev[a],eb=elev[b]-ea,ec=elev[c]-ea;
  const ar=colors[a*3],ag=colors[a*3+1],al=colors[a*3+2];
  const br=colors[b*3]-ar,bg=colors[b*3+1]-ag,bl=colors[b*3+2]-al;
  const cr=colors[c*3]-ar,cg=colors[c*3+1]-ag,cl=colors[c*3+2]-al;
  const dHeight=Math.max(1.8,Math.min(13, .30*(Math.abs(ux*eb+vx*ec)+Math.abs(uy*eb+vy*ec))));
  let uRow=(minx+.5-ax)*ux+(miny+.5-ay)*uy;
  let vRow=(minx+.5-ax)*vx+(miny+.5-ay)*vy;
  for(let y=miny;y<=maxy;y++,uRow+=uy,vRow+=vy){
    let u=uRow,v=vRow,pos=y*width+minx;
    for(let x=minx;x<=maxx;x++,u+=ux,v+=vx,pos++) {
      if(u<-.00005||v<-.00005||u+v>1.00005)continue;
      const z=za+dzb*u+dzc*v;
      if(z>=depth[pos])continue;
      depth[pos]=z;
      const h=ea+eb*u+ec*v, delta=Math.abs(h-Math.round(h/contourStep)*contourStep);
      const contour=delta<dHeight ? .90+.10*delta/dHeight : 1;
      const r=clamp((ar+br*u+cr*v)*contour,0,255),g=clamp((ag+bg*u+cg*v)*contour,0,255),l=clamp((al+bl*u+cl*v)*contour,0,255);
      pixel[pos]=(255<<24)|(l<<16)|(g<<8)|r;
    }
  }
}

export function createTerrain(canvas,{onPick=()=>{},onView=()=>{},onZoomOut=()=>{}}={}) {
  const ctx=canvas.getContext('2d',{alpha:true});
  const off=document.createElement('canvas'),buf=off.getContext('2d',{alpha:true});
  let g=null, features=[],selected=null,active=false,revision=0,frame=0,tween=0,labels=true;
  let width=1,height=1,dpr=1,angle=-26,elevation=36,magnify=1,tx=0,ty=0,tz=0;
  let picks=[],depth=null,image=null,packed=null,sx,sy,sz,projection=null,wheelEnd=0;
  const pointers=new Map();let initial=null,drawnMode='',status='';
  const localSelected=()=>features.find(f=>f.id===(selected?.id??selected))||features.find(f=>f.kind==='resort');
  function refreshSize(){
    const rect=canvas.getBoundingClientRect();width=Math.max(1,Math.round(rect.width));height=Math.max(1,Math.round(rect.height));
    dpr=Math.min(2,window.devicePixelRatio||1);
    if(canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(height*dpr)) {
      canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
    }
  }
  function notify(){
    if(!g)return;
    const [west,south,east,north]=g.bounds;
    onView({heading:((angle%360)+360)%360,pitch:elevation,zoom:magnify,
      lat:mix(south,north,ty/g.side+.5),lon:mix(west,east,tx/g.side+.5)});
  }
  function camera(w,h) {
    const yaw=angle*DEG,pitch=elevation*DEG;
    const cs=Math.cos(yaw),sn=Math.sin(yaw),ce=Math.cos(pitch),se=Math.sin(pitch);
    const d=33500/magnify, focal=Math.min(h*1.26,w*1.38),ox=w*.5,oy=h*.54;
    return {cs,sn,ce,se,d,focal,ox,oy};
  }
  function project(x,y,z,cam) {
    const rx=x-tx,ry=y-ty,rz=(z-tz)*RELIEF,across=rx*cam.cs-ry*cam.sn,along=rx*cam.sn+ry*cam.cs;
    const depth=cam.d + along*cam.ce-rz*cam.se;
    return {x:cam.ox+across*cam.focal/depth,y:cam.oy-(along*cam.se+rz*cam.ce)*cam.focal/depth,z:depth};
  }
  function render(){
    frame=0;if(!active)return;
    refreshSize();
    const busy=pointers.size>0 || !!tween || !!wheelEnd;
    const w=Math.max(1,Math.round(width*Math.min(1.1, (busy?690:1200)/Math.max(width,height))));
    const h=Math.max(1,Math.round(height*w/width));
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
    const gradient=ctx.createLinearGradient(0,0,0,height);
    gradient.addColorStop(0,'#152b3b');gradient.addColorStop(.50,'#35525d');gradient.addColorStop(1,'#203845');
    ctx.fillStyle=gradient;ctx.fillRect(0,0,width,height);
    if(!g){
      if(status){ctx.fillStyle='#dbe8e8';ctx.font='500 15px Barlow, sans-serif';ctx.textAlign='center';ctx.fillText(status,width/2,height*.53);ctx.textAlign='left';}
      return;
    }
    if(off.width!==w||off.height!==h||!image){
      off.width=w;off.height=h;image=buf.createImageData(w,h);
      packed=new Uint32Array(image.data.buffer);depth=new Float32Array(w*h);
    }
    packed.fill(0);depth.fill(Infinity);
    const cam=camera(w,h),n=g.n,last=n-1,unit=g.side/last;
    const stride=busy ? (magnify>1.9?2:4) : 1;
    const cols=1+last/stride,vertexCount=cols*cols;
    if(!sx || sx.length<g.h.length){sx=new Float32Array(g.h.length);sy=new Float32Array(g.h.length);sz=new Float32Array(g.h.length);}
    for(let j=0;j<n;j+=stride){
      const ry=g.side*.5-j*unit-ty;
      for(let i=0;i<n;i+=stride) {
        const idx=j*n+i,rx=i*unit-g.side*.5-tx,rz=(g.h[idx]-tz)*RELIEF,along=rx*cam.sn+ry*cam.cs;
        const zv=cam.d+along*cam.ce-rz*cam.se;
        sz[idx]=zv;sx[idx]=cam.ox+(rx*cam.cs-ry*cam.sn)*cam.focal/zv;
        sy[idx]=cam.oy-(along*cam.se+rz*cam.ce)*cam.focal/zv;
      }
    }
    const contourInterval = g.max-g.min>2200?200:100;
    for(let row=0;row<vertexCount-cols;row+=cols){
      const j=row/cols*stride;
      for(let i=0;i<last;i+=stride){
        const a=j*n+i,b=a+stride,c=a+n*stride,d=c+stride;
        if(sz[a]<100||sz[b]<100||sz[c]<100||sz[d]<100)continue;
        if((sx[a]<0&&sx[b]<0&&sx[c]<0&&sx[d]<0)||(sx[a]>=w&&sx[b]>=w&&sx[c]>=w&&sx[d]>=w)||
           (sy[a]<0&&sy[b]<0&&sy[c]<0&&sy[d]<0)||(sy[a]>=h&&sy[b]>=h&&sy[c]>=h&&sy[d]>=h))continue;
        rasterTriangle(a,b,c,sx,sy,sz,g.rgb,g.h,w,h,packed,depth,contourInterval);
        rasterTriangle(b,d,c,sx,sy,sz,g.rgb,g.h,w,h,packed,depth,contourInterval);
      }
    }
    buf.putImageData(image,0,0);ctx.imageSmoothingEnabled=true;ctx.drawImage(off,0,0,width,height);
    projection={cam,r:w/width,w,h};
    const displayCam=camera(width,height),hot=localSelected();
    const shown=features.map(f=>{
      const [x,y]=groundXY(g,f);
      if(Math.abs(x)>g.side*.501 || Math.abs(y)>g.side*.501)return null;
      const p=project(x,y,groundHeight(g,x,y),displayCam);
      if(p.z<100||p.x<2||p.x>width-2||p.y<12||p.y>height-6)return null;
      const px=clamp(Math.floor(p.x*w/width),0,w-1),py=clamp(Math.floor(p.y*h/height)-1,0,h-1);
      if(f.id!==hot?.id && depth[py*w+px]+190<p.z)return null;
      return {f,p};
    }).filter(Boolean).sort((a,b)=>a.f.id===hot?.id?-1:b.f.id===hot?.id?1:a.f.kind==='resort'?-1:b.f.kind==='resort'?1:a.p.z-b.p.z);
    const placed=[];picks=shown.map(({f,p})=>drawTag(ctx,p,f,f.id===hot?.id,placed,{w:width,h:height},labels));
    // The scale bar is sampled on the terrain plane across the centre of the camera.
    const mPerPx=displayCam.d/displayCam.focal,ideal=85*mPerPx;
    const decade=Math.pow(10,Math.floor(Math.log10(ideal)));
    const metres=(ideal/decade>=5?5:ideal/decade>=2?2:1)*decade,bar=metres/mPerPx;
    const left=14,bottom=height-19;
    ctx.font='10px "IBM Plex Mono", monospace';ctx.textAlign='left';ctx.textBaseline='alphabetic';
    ctx.fillStyle='rgba(11,29,40,.68)';ctx.fillRect(left-4,bottom-16,bar+10,20);
    ctx.fillStyle='#e7f1f2';ctx.fillText(metres>=1000?metres/1000+' km':metres+' m',left,bottom-4);
    ctx.strokeStyle='#d5e4e6';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(left,bottom-2);ctx.lineTo(left,bottom+1);ctx.lineTo(left+bar,bottom+1);ctx.lineTo(left+bar,bottom-2);ctx.stroke();
    drawnMode=busy?'draft':'fine';
  }
  function draw(){if(active&&!frame)frame=requestAnimationFrame(render);}
  function cancelTween(){if(tween)cancelAnimationFrame(tween);tween=0;}
  function reset(){
    if(!g)return;
    cancelTween();angle=-26;elevation=36;magnify=1;
    const f=localSelected();[tx,ty]=f?groundXY(g,f):[0,0];tz=groundHeight(g,tx,ty);
    draw();notify();
  }
  function focus(feature){
    if(!feature)return;
    selected=feature;
    if(!g || !active)return;
    cancelTween();
    const [x,y]=groundXY(g,feature),edge=g.side*.50;
    if(Math.abs(x)>edge||Math.abs(y)>edge)return;
    const startX=tx,startY=ty,startZ=tz,z=groundHeight(g,x,y);
    const start=performance.now(),reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function step(now){
      const progress=reduced?1:Math.min(1,(now-start)/430),t=1-(1-progress)**3;
      tx=mix(startX,x,t);ty=mix(startY,y,t);tz=mix(startZ,z,t);
      if(progress<1)tween=requestAnimationFrame(step);else tween=0;
      notify();draw();
    }
    step(start);
  }
  function zoom(factor){
    if(!active || !g || !(factor>0))return;
    if(factor<1&&magnify*factor<.58){onZoomOut();return;}
    cancelTween();magnify=clamp(magnify*factor,.58,16);
    draw();notify();
  }
  function zoomAt(x,y,factor) {
    if(!projection||!depth){zoom(factor);return;}
    const {cam,r,w,h}=projection,px=clamp(Math.floor(x*r),0,w-1),py=clamp(Math.floor(y*r),0,h-1);
    const z=depth[py*w+px],prior=magnify;
    zoom(factor);
    if(!active)return;
    if(!Number.isFinite(z) || magnify===prior)return;
    // Anchor wheel zoom at the terrain point under the pointer.
    const across=(px-cam.ox)*z/cam.focal,up=(cam.oy-py)*z/cam.focal,forward=z-cam.d;
    const along=up*cam.se+forward*cam.ce;
    const blend=clamp(1-prior/magnify,-.28,.63);
    tx=clamp(tx+(across*cam.cs+along*cam.sn)*blend,-g.side*.46,g.side*.46);
    ty=clamp(ty+(-across*cam.sn+along*cam.cs)*blend,-g.side*.46,g.side*.46);
    tz=groundHeight(g,tx,ty);draw();notify();
  }
  function orbit(deg,pitchDelta=0) {
    if(!active||!g)return;
    cancelTween();angle=(angle+deg)%360;elevation=clamp(elevation+pitchDelta,14,78);draw();notify();
  }
  function pan(dx,dy){
    if(!g)return;
    const cam=camera(width,height),k=cam.d/cam.focal;
    const left=-dx*k,up=dy*k/Math.max(cam.se,.35);
    tx=clamp(tx+left*cam.cs+up*cam.sn,-g.side*.46,g.side*.46);
    ty=clamp(ty-left*cam.sn+up*cam.cs,-g.side*.46,g.side*.46);
    tz=groundHeight(g,tx,ty);draw();notify();
  }
  const localPoint=e=>{const r=canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};};
  canvas.addEventListener('pointerdown',e=>{
    if(!active||!g)return;
    cancelTween();const pos=localPoint(e);
    if(!pointers.size)initial={...pos,changed:false};
    else if(initial)initial.changed=true;
    pointers.set(e.pointerId,pos);canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',e=>{
    if(!active||!g||!pointers.has(e.pointerId))return;
    const old=pointers.get(e.pointerId),next=localPoint(e),dx=next.x-old.x,dy=next.y-old.y;
    const other=[...pointers.entries()].find(([id])=>id!==e.pointerId)?.[1];
    pointers.set(e.pointerId,next);
    if(initial && Math.hypot(next.x-initial.x,next.y-initial.y)>4)initial.changed=true;
    if(other){
      const a=Math.hypot(old.x-other.x,old.y-other.y),b=Math.hypot(next.x-other.x,next.y-other.y);
      if(a>6&&b>6){zoom(b/a);pan(dx*.5,dy*.5);}
    }else if(e.shiftKey||e.buttons===2)pan(dx,dy);
    else orbit(-dx*.32,dy*.20);
  });
  function finish(e,cancelled=false){
    if(!active || !pointers.has(e.pointerId))return;
    pointers.delete(e.pointerId);
    if(initial&&!initial.changed&&!cancelled){
      const {x,y}=localPoint(e);
      const hit=picks.find(p=>(p.left!==undefined&&x>=p.left&&x<=p.right&&y>=p.top&&y<=p.bottom)||Math.hypot(x-p.x,y-p.y)<11);
      if(hit)onPick(hit.feature);
    }
    if(!pointers.size){initial=null;if(drawnMode==='draft')draw();}
  }
  canvas.addEventListener('pointerup',e=>finish(e));
  canvas.addEventListener('pointercancel',e=>finish(e,true));
  canvas.addEventListener('lostpointercapture',e=>finish(e,true));
  canvas.addEventListener('contextmenu',e=>{if(active)e.preventDefault();});
  function zoomAtClient(factor,clientX,clientY){
    if(!active||!g)return;
    clearTimeout(wheelEnd);
    wheelEnd=setTimeout(()=>{wheelEnd=0;draw();},110);
    const rect=canvas.getBoundingClientRect();
    zoomAt(clientX-rect.left,clientY-rect.top,factor);
  }
  canvas.addEventListener('dblclick',e=>{if(active){const p=localPoint(e);zoomAt(p.x,p.y,1.65);}});
  canvas.addEventListener('keydown',e=>{
    if(!active)return;
    const actions={ArrowLeft:()=>orbit(-12),ArrowRight:()=>orbit(12),ArrowUp:()=>orbit(0,7),ArrowDown:()=>orbit(0,-7),
      '+':()=>zoom(1.3),'=':()=>zoom(1.3),'-':()=>zoom(1/1.3),Home:reset};
    if(actions[e.key]){e.preventDefault();actions[e.key]();}
  });
  function stop(){
    clearTimeout(wheelEnd);wheelEnd=0;revision++;active=false;g=null;pointers.clear();initial=null;picks=[];projection=null;
    cancelTween();if(frame)cancelAnimationFrame(frame);frame=0;
  }
  async function show(resort,items,selection){
    stop();const token=revision;active=true;features=Array.isArray(items)?items:[];selected=selection||null;
    status='Loading elevation…';draw();
    try{
      const data=await loadGrid(resort.id);
      if(!active||token!==revision)return false;
      g=data;status='';reset();return true;
    }catch{
      if(active&&token===revision){status='Terrain could not load. Reopen this resort to retry.';draw();}
      return false;
    }
  }
  return {show,focus,zoom,zoomAtClient,reset,stop,resize:draw,orbit,tilt:deg=>orbit(0,deg),
    setLabels(visible){labels=Boolean(visible);draw();}};
}
