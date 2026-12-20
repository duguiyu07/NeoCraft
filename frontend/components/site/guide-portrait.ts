type Context = CanvasRenderingContext2D;

// Coordinates in a 4x enlargement of the original 194 x 365 portrait.
const width = 776, height = 1460;


function eye(ctx:Context, image:HTMLImageElement, right:boolean, x:number, y:number, blink:number){
 ctx.save();
 ctx.translate(right?342:203,right?304:308);
 if(right)ctx.scale(-1,1);
 // Keep the fringe and eyebrows above the lid. Mirror only the mask, not the highlights.
 const mask = new Path2D(right
  ? 'M-57 22 Q-56 -69 4 -65 Q35 -61 35 -36 L35 38 Q4 53 -57 28Z'
  : 'M-51 24 Q-57 -69 7 -64 Q16 -31 34 -15 L34 35 Q12 54 -51 30Z');
 ctx.clip(mask);
 ctx.fillStyle='#ffedda';
 ctx.fillRect(-60,-65,105,120);
 const outer=right?-50:-45, inner=right?29:32;
 const top=-49+blink*73;
 const lid=new Path2D();
 lid.moveTo(outer,16);
 lid.bezierCurveTo(outer,top,7,top-19*(1-blink),inner,-20+blink*32);
 const opening=new Path2D(lid);
 opening.quadraticCurveTo(30,49-blink*24,-14,40-blink*22);
 opening.quadraticCurveTo(-39,35-blink*12,outer,16);
 if(blink<.96){
  ctx.save();
  ctx.clip(opening);
  ctx.fillStyle='#fffdfc';
  ctx.fillRect(-60,-60,105,110);
  if(right)ctx.scale(-1,1);
  ctx.translate(x*12,y*8);
  ctx.beginPath();
  ctx.ellipse(0,0,right?31:29,39,0,0,Math.PI*2);
  ctx.clip();
  ctx.drawImage(image,(right?310:171)/4,(right?264:268)/4,16,20,-32,-40,64,80);
  ctx.restore();
 }
 ctx.strokeStyle='#533d40';
 ctx.lineCap='round';
 ctx.lineWidth=10-3*blink;
 ctx.stroke(lid);
 ctx.restore();
}

export function animatePortrait(image:HTMLImageElement,canvas:HTMLCanvasElement){
 const context=canvas.getContext('2d');
 if(!context||typeof Path2D==='undefined')return;
 const ctx=context;
 const head = new Path2D('M0 0H776V446H380L366 455L352 430L294 443L279 455L262 466L238 476L208 458H0Z');
 canvas.width=width/2;
 canvas.height=height/2;
 ctx.scale(.5,.5);
 function draw(c:Context,x:number,y:number,hx:number,hy:number,blink:number){
  c.clearRect(0,0,width,height);
  c.save();
  // Extend the neck behind the moving chin.
  c.fillStyle='#f59c9d';
  c.beginPath();
  c.moveTo(269,410);c.lineTo(363,410);c.lineTo(356,451);c.lineTo(269,480);c.fill();
  const body=new Path2D(head);
  body.rect(0,0,width,height);
  c.clip(body,'evenodd');
  c.drawImage(image,0,0,width,height);
  c.restore();
  c.save();
  c.translate(300+hx*8,440+hy*5);
  c.rotate(.045*hx);
  c.translate(-300,-440);
  c.clip(head);
  c.drawImage(image,0,0,width,height);
  eye(c,image,false,x,y,blink);
  eye(c,image,true,x,y,blink);
  c.restore();
 }
 let tx=0,ty=0,x=0,y=0,hx=0,hy=0,last=0,frame=0;
 let blinkAt=Infinity,timer=0,touchTimer=0,visible=false;
 function wake(){
  if(visible&&!document.hidden&&!frame)frame=requestAnimationFrame(tick);
 }
 function scheduleBlink(){
  window.clearTimeout(timer);
  timer=window.setTimeout(()=>{blinkAt=performance.now();wake();},2600+Math.random()*3600);
 }
 function tick(now:number){
  frame=0;
  if(!visible||document.hidden)return;
  const dt=last?Math.min(now-last,50):16;
  last=now;
  const follow=(v:number,target:number,tau:number)=>target+(v-target)*Math.exp(-dt/tau);
  x=follow(x,tx,75);y=follow(y,ty,75);
  hx=follow(hx,tx,195);hy=follow(hy,ty,195);
  const t=now-blinkAt;
  const blink=t<0?0:t<85?t/85:t<116?1:Math.max(0,1-(t-116)/145);
  draw(ctx,x,y,hx,hy,blink*blink*(3-2*blink));
  canvas.hidden=false;
  image.style.visibility='hidden';
  if(t>=261){blinkAt=Infinity;scheduleBlink();}
  if(blinkAt!==Infinity||Math.hypot(tx-hx,ty-hy,tx-x,ty-y)>.002)wake();
  else last=0;
 }
 function reset(){tx=ty=0;wake();}
 function point(e:PointerEvent){
  if(!visible||!e.isPrimary)return;
  const r=canvas.getBoundingClientRect();
  const scale=Math.min(r.width/width,r.height/height);
  const top=r.top+(getComputedStyle(canvas).objectPosition.endsWith('100%')?r.height-height*scale:0);
  const dx=e.clientX-(r.left+r.width/2-116*scale),dy=e.clientY-(top+306*scale);
  const distance=Math.hypot(110,dx,dy);
  tx=dx/distance;ty=dy/distance;
  window.clearTimeout(touchTimer);
  if(e.pointerType==='touch')touchTimer=window.setTimeout(reset,1700);
  wake();
 }
 function leave(e:PointerEvent){if(!e.relatedTarget&&e.pointerType!=='touch')reset();}
 function sync(){
  window.clearTimeout(timer);
  blinkAt=Infinity;
  if(visible&&!document.hidden){scheduleBlink();wake();}
  else reset();
 }
 const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();});
 observer.observe(canvas.parentElement!);
 window.addEventListener('pointermove',point,{passive:true});
 window.addEventListener('pointerdown',point,{passive:true});
 window.addEventListener('pointerout',leave);
 window.addEventListener('blur',reset);
 document.addEventListener('visibilitychange',sync);
 return ()=>{
  observer.disconnect();
  window.removeEventListener('pointermove',point);
  window.removeEventListener('pointerdown',point);
  window.removeEventListener('pointerout',leave);
  window.removeEventListener('blur',reset);
  document.removeEventListener('visibilitychange',sync);
  cancelAnimationFrame(frame);
  window.clearTimeout(timer);
  window.clearTimeout(touchTimer);
  canvas.hidden=true;
  image.style.visibility='';
 };
}
