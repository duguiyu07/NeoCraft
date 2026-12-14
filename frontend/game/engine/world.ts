import * as Phaser from 'phaser';
import {scenes,walkable,type Hotspot} from '../config/scenes';
import type {Place,Point,Target} from '../core/model';
import {heading,walkFrame} from '../core/gait';

type Events = {
  ready:()=>void; fail:()=>void;
  arrive:(point:Point, target?:Target)=>void;
};
export function createWorld(board:HTMLElement, start:Place, events:Events) {
  const scene=start.scene;
  const map = scenes[scene];
  const host=board.parentElement!;
  const firstVisit=scene==='town' && start.version===0;
  let current=walkable(scene,firstVisit && host.clientWidth<host.clientHeight?{...start,x:655}:start);
  let scale=1, offsetX=0, offsetY=0;
  let walk:(point:Point,spot?:Hotspot)=>void=()=>{};
  let stopped=false;
  const guide=map.spots.find(s=>s.actor)?.actor;

  // The canvas and accessible HTML markers share a camera, including in portrait mode.
  function frame(focus:Point,follow=true) {
    const w=host.clientWidth,h=host.clientHeight;
    scale=Math.max(w/1600,h/900);
    let center=focus.x;
    if(follow && guide && w<h) {
      const gap=guide.x-focus.x;
      const blend=Phaser.Math.Clamp((w/scale-Math.abs(gap))/180,0,1);
      center+=gap*.5*blend;
    }
    offsetX=Phaser.Math.Clamp(w/2-center*scale,w-1600*scale,0);
    offsetY=Phaser.Math.Clamp(h*.67-focus.y*scale,h-900*scale,0);
    board.style.transform='translate('+offsetX+'px,'+offsetY+'px) scale('+scale+')';
    board.style.setProperty('--inverse',String(1/scale));
    for(const spot of map.spots){
      const el=board.querySelector<HTMLElement>('[data-spot="'+spot.id+'"]');
      if(!el)continue;
      const x=spot.x*scale+offsetX,y=spot.y*scale+offsetY;
      const active=el.dataset.active==='true';
      let left=Phaser.Math.Clamp(x,68,w-68);
      const top=Phaser.Math.Clamp(y,98,h-106);
      // Short screens push both signs against the same top inset.
      if(spot.id==='shop' && guide && w>h){
        const vendor=map.spots.find(s=>s.id==='vendor')!;
        const vendorTop=Phaser.Math.Clamp(vendor.y*scale+offsetY,98,h-106);
        if(Math.abs(vendorTop-top)<52){
          left=Math.min(w-68,Math.max(left,guide.x*scale+offsetX+120));
        }
      }
      el.hidden=!active && (x<0||x>w||y<0||y>h);
      el.dataset.edge=x<0?'left':x>w?'right':'';
      el.style.left=(left-offsetX)/scale+'px';
      el.style.top=(top-offsetY)/scale+'px';
    }
  }
  const resize=new ResizeObserver(()=>frame(current));
  resize.observe(host);
  frame(current);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  class Village extends Phaser.Scene {
    preload(){
      this.load.on('loaderror',events.fail);
      this.load.image('land',map.background);
      if(scene==='paper')this.load.image('artist','/game/artist.webp');
      if(!reduced)for(const dir of ['side','front','back']){
        this.load.spritesheet(dir,'/game/walk-'+dir+'.webp',{frameWidth:256,frameHeight:384});
      }
      this.load.spritesheet('cast','/game/cast.webp',{frameWidth:591,frameHeight:887});
    }
    create(){
      if(stopped || !this.textures.exists('land') || !this.textures.exists('cast')) return;
      this.add.image(0,0,'land').setOrigin(0).setDisplaySize(1600,900);
      const person=(p:Point,index:number)=>{
        const shade=this.add.ellipse(0,-5,116,25,0x3d2318,.29);
        const image=this.add.image(0,0,index===3?'artist':'cast',index===3?0:index).setOrigin(.5,1).setDisplaySize(137,206);
        if(index>1)image.setFlipX(true);
        const body=this.add.container(p.x,p.y,[shade,image]).setDepth(p.y);
        if(index && !reduced) this.tweens.add({targets:image,y:-4,duration:1300+index*125,ease:'Sine.easeInOut',yoyo:true,repeat:-1});
        return {image,body};
      };
      for(const spot of map.spots) if(spot.actor) person(spot.actor,spot.actor.frame);
      const {body,image}=person(current,0);
      let distance=0;
      if(!reduced) for(let i=0;i<23;i++){
        const particle=this.add.ellipse(Math.random()*1600,Math.random()*900,4+Math.random()*7,4,
          scene==='town'?0xffdbd6:0xfff1a5,.88).setDepth(910);
        this.tweens.add({targets:particle,x:'+=120',y:scene==='town'?'+=240':'-=140',angle:370,
          alpha:0,duration:4500+Math.random()*6100,repeat:-1,delay:Math.random()*2000});
      }
      const marker=this.add.ellipse(0,0,69,28,0xffedb0,.22).setStrokeStyle(3,0xfff6c8).setVisible(false);
      walk=(point,spot)=>{
        const dest=walkable(scene,point);
        this.tweens.killTweensOf(body);
        const dir=heading(body,dest);
        const texture=dir==='left'||dir==='right'?'side':dir;
        image.setFlipX(dir==='left');
        marker.setPosition(dest.x,dest.y).setVisible(true);
        const length=Math.hypot(dest.x-body.x,dest.y-body.y);
        this.tweens.add({targets:body,x:dest.x,y:dest.y,duration:reduced?1:Math.max(90,length*2.7),
          onUpdate:()=>{
            distance+=Math.hypot(body.x-current.x,body.y-current.y);
            current={x:body.x,y:body.y};
            body.setDepth(body.y);
            if(!reduced && length>10){
              image.setTexture(texture,walkFrame(distance)).setDisplaySize(163,220).setOrigin(.5,.95);
            }
            frame(current);
          },
          onComplete:()=>{
            marker.setVisible(false);
            distance=0;
            image.setTexture('cast',0).setDisplaySize(137,206).setOrigin(.5,1);
            if(spot?.actor) image.setFlipX(spot.actor.x<dest.x);
            if(!stopped)events.arrive({x:Math.round(dest.x),y:Math.round(dest.y)},spot?.id);
          },
        });
      };
      events.ready();
    }
  }
  const game = new Phaser.Game({type:Phaser.AUTO, width:1600,height:900,parent:board,scene:Village,
    backgroundColor:'#254746',banner:false,audio:{noAudio:true},input:{keyboard:false,mouse:false,touch:false},
    fps:{target:60},render:{antialias:true}});
  let drag:{x:number;y:number;left:number;top:number}|undefined;
  function down(e:PointerEvent){
    if(e.target!==game.canvas || !e.isPrimary) return;
    drag={x:e.clientX,y:e.clientY,left:offsetX,top:offsetY};
    board.setPointerCapture(e.pointerId);
  }
  const hovered=(x:number,y:number)=>map.spots.find(({hit:[l,t,w,h]})=>x>=l&&x<=l+w&&y>=t&&y<=t+h);
  function move(e:PointerEvent){
    const spot=hovered((e.clientX-offsetX)/scale,(e.clientY-offsetY)/scale);
    game.canvas.style.cursor=spot?'pointer':'default';
    board.querySelectorAll('[data-spot]').forEach(el=>el.classList.toggle('lit',el.getAttribute('data-spot')===spot?.id));
    if(drag && e.isPrimary){
      frame({x:(host.clientWidth/2-drag.left+drag.x-e.clientX)/scale,y:(host.clientHeight*.67-drag.top+drag.y-e.clientY)/scale},false);
    }
  }
  function up(e:PointerEvent){
    if(!drag || !e.isPrimary)return;
    const tap=Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<10;
    drag=undefined;
    if(!tap)return;
    const x=(e.clientX-offsetX)/scale,y=(e.clientY-offsetY)/scale;
    const spot=hovered(x,y);
    walk(spot?.stop??{x,y},spot);
  }
  const cancel=()=>{drag=undefined;};
  board.addEventListener('pointerdown',down);
  board.addEventListener('pointermove',move);
  board.addEventListener('pointerup',up);
  board.addEventListener('pointercancel',cancel);
  return {
    refresh(){frame(current);},
    visit(id:Target){
      const spot=map.spots.find(s=>s.id===id);
      if(spot)walk(spot.stop,spot);
    },
    pause(value:boolean){if(value)game.loop.sleep();else game.loop.wake();},
    destroy(){
      stopped=true;
      resize.disconnect();
      board.removeEventListener('pointerdown',down);
      board.removeEventListener('pointermove',move);
      board.removeEventListener('pointerup',up);
      board.removeEventListener('pointercancel',cancel);
      game.loop.wake();
      game.destroy(true);
    },
  };
}
