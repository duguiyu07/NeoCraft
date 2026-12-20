import type {Entry} from '@/lib/content';
import type {GeoGroup} from './globe-clusters';
import type {Style} from './globe-style';

const icons:[RegExp,string,string][]=[
  [/瓷|陶|窑|釉/,'🏺','M7 3h10l-2 4c0 3 5 3 5 8s-4 6-8 6-8-1-8-6 5-5 5-8zM5 14h14M5 17h14'],
  [/绣|针|锦|缂/,'🪡','M3 20L18 3Q23 1 21 6ZM6 5c0 9 13-2 13 11q0 5-7 4'],
  [/染|纺|织|布|丝/,'🧵','M5 4h14M7 5v14M17 5v14M5 20h14M7 8l10 3-10 3 10 3'],
  [/剪纸|刻纸/,'✂️','M3 3l15 15M21 3L6 18M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6M18 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6'],
  [/戏|剧|脸谱|皮影/,'🎭','M3 4q9 4 18 0v7Q20 19 12 22 4 19 3 11zM6 10l3 1M18 10l-3 1M9 16q3 3 6 0'],
  [/乐|琴|曲|歌|笛/,'🪕','M9 17V6l11-3v12M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0M20 15a3 3 0 1 1-6 0 3 3 0 0 1 6 0'],
  [/茶|茗/,'🍵','M4 8h14v5q0 6-7 6t-7-6zM18 9q8 1 0 6M8 2v3M13 2v3'],
  [/节|灯|龙|庆/,'🏮','M7 3h10M7 18h10M12 18v4M12 4a8 7 0 1 0 .1 0M12 4c-5 4-5 10 0 14 5-4 5-10 0-14'],
  [/食|菜|饼|酒|面|烹/,'🥟','M3 11h18q-2 9-9 9t-9-9M6 4l9 7M10 3l8 8'],
  [/画|书|笔|版/,'🖌️','M4 21l2-6L18 3l3 3L9 18zM6 15l3 3'],
  [/建|宅|桥|塔|木/,'🏯','M3 10l9-7 9 7H3M6 11v9M18 11v9M3 20h18M10 20v-6h4v6'],
  [/.*/,'🪭','M12 21L2 9q10-13 20 0zM12 21L8 5M12 21l4-16'],
];
function part(parent:HTMLElement,tag:string,text='',className=''){
  const el=document.createElement(tag);el.className=className;el.textContent=text;parent.append(el);return el;
}
function icon(el:HTMLElement,path:string){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.6');
  const p=document.createElementNS(svg.namespaceURI,'path');p.setAttribute('d',path);svg.append(p);el.append(svg);
}
function media(el:HTMLElement,url:string|null|undefined,fallback:()=>void){
  if(!url||!/^\/api\/(media|uploads|avatars|posts|account)\//.test(url)){fallback();return}
  const img=new Image();img.alt='';img.decoding='async';img.loading='lazy';
  img.onerror=()=>{img.remove();fallback()};img.src=url;el.append(img);
}
export function dress(btn:HTMLButtonElement,group:GeoGroup,style:Style,catalog:Map<string,Entry>,total:number){
  const n=group.items.length,k=style.kind;
  btn.setAttribute('aria-label',n>1?n+' 篇贴文':group.items[0].title);
  btn.replaceChildren();delete btn.dataset.count;delete btn.dataset.symbol;btn.removeAttribute('title');
  if(k==='number'){
    if(n>1){btn.dataset.count=String(n);btn.textContent=String(n)}else{part(btn,'span');btn.title=group.items[0].title}
    return;
  }
  const entries=group.items.map(m=>catalog.get(m.slug)).filter((v):v is Entry=>!!v);
  const rep=entries.find(e=>e.cover&&!/map|\.svg/i.test(e.cover))??entries[0];
  const marker=group.items.find(m=>m.slug===rep?.slug)??group.items[0];
  const location=marker.location;
  const region=(location.region.city||location.region.province||location.name||location.region.country).slice(0,6);
  const [,emoji,path]=icons.find(([re])=>re.test(marker.title+' '+(rep?.tags.join(' ')??'')))!;
  const hash=Array.from(group.id).reduce((a,c)=>(a*31+c.charCodeAt(0))>>>0,1);
  btn.dataset.symbol=k;btn.style.setProperty('--angle',((hash%13)-6)+'deg');
  btn.style.setProperty('--delay',-(hash%2700)+'ms');
  btn.setAttribute('aria-label',(n>1?n+' 篇贴文':marker.title)+(k==='weather'||k==='live'?'（演示）':''));
  const face=part(btn,'i','','nc16-face');face.setAttribute('aria-hidden','true');
  const fallback=()=>icon(face,path);
  switch(k){
    case 'svg':fallback();break;
    case 'emoji':face.textContent=emoji;break;
    case 'photo':case 'round':case 'avatar':case 'card':
      media(face,k==='avatar'?rep?.authorProfile?.avatarUrl:rep?.cover,fallback);
      if(k==='photo')part(face,'b',region.slice(0,5));break;
    case 'live':face.textContent='● LIVE';break;
    case 'weather':face.textContent=['🌤️','🌧️','🌥️','☀️','⛅'][hash%5];part(face,'b',(14+hash%17)+'°');break;
    case 'label':face.textContent=region;break;
    case 'orbit':part(face,'b',emoji);break;
    case 'flight':face.textContent=style.id==='silk'?'✦':'✈';break;
    case 'bar':face.style.height=(10+Math.sqrt(n)*9)+'px';part(face,'b',String(n));break;
    case 'ring':face.style.setProperty('--fraction',360*n/Math.max(1,total)+'deg');part(face,'b',String(n));break;
  }
  if(n>1&&style.badge&&!['ring','bar'].includes(k))part(face,'sup',String(n));
  if(k==='card'){
    const caption=part(btn,'i','','nc16-caption');part(caption,'b',marker.title.slice(0,24));part(caption,'small',region+' · '+n+' 篇　'+(n>1?'放大查看':'阅读原文'));
  }else btn.title=region+' · '+marker.title+(n>1?' 等 '+n+' 篇':'');
}
