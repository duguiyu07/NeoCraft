import type {GuideMessage} from '../../lib/guide-actions';
import type {Run} from './trips';

export type Source={id:string;revision:number;title:string};
export type Turn=GuideMessage & {run?:Run;offerTrip?:boolean;topics?:boolean;sources?:Source[];local?:boolean;link?:string;suggestions?:string[]};
export type Saved=Turn & {at:number;scope:string;id:string;postTitle?:string;failed?:boolean};
export type Transcript={items:Saved[];unread:number};
export type Exchange={seq:number;id:string;question:string;refs:string[];at:number;answer?:{
  text:string;answeredAt?:number;postId?:string;deletedRun?:boolean;run?:Run;sources?:Source[];suggestions?:string[];skipped?:string[]}};

const MAX_BUBBLES=100;
const DELETED_TRIP='该简报已删除。';

// A whole assistant turn stays intact for follow-ups even when displayed as several bubbles.
export function bubbles(text:string){
  const parts=text.split(/\n{2,}/).map(t=>t.trim()).filter(Boolean);
  return parts.length>4?[...parts.slice(0,3),parts.slice(3).join('\n\n')]:parts;
}
function count(turn:Turn){return turn.role==='assistant'?bubbles(turn.content).length:1;}
function recent(items:Saved[]){
  let remaining=MAX_BUBBLES;
  let start=items.length;
  while(start&&(remaining-=count(items[start-1]))>=0)start--;
  return items.slice(start);
}

// Clean up old responses too, without rewriting anything the member typed.
export function prose(value:string){
  return value.replace(/(?:^|\s+|\[\[NEXT\]\]|(?<=[。！？!?]))(?:```(?:json)?\s*)?\{?\s*["']?suggest(?:ion)?s?["']?\s*(?:[:：=]|(?=\[))[\s\S]*$/i,'')
    .replace(/(?:^|\n+|\[\[NEXT\]\])\s*\[\s*["'“][\s\S]*$/,'').trim();
}
export const unavailable=/^((?:Neo|俊达萌)暂时无法回复，请稍后重试。?|暂时连不上，稍后再试试吧。?)$/;
function cleanHistory(saved:Saved[]){
  const items:Saved[]=[];
  for(const m of saved){
    if(m.role==='assistant'){
      m.content=prose(m.content);
      if(!m.content||unavailable.test(m.content)){
        const previous=items.at(-1);
        if(previous?.role==='user'&&previous.scope===m.scope)previous.failed=true;
        continue;
      }
    }
    items.push(m);
  }
  return recent(items);
}
export function parseTranscript(raw:string|null):Transcript{
  try{
    const data=JSON.parse(raw??'null');
    if(Array.isArray(data?.items)){
      const items=cleanHistory(data.items.filter((m:Saved)=>m&&['user','assistant'].includes(m.role)&&
        typeof m.content==='string'&&m.content.trim()&&Number.isFinite(m.at)&&typeof m.scope==='string'&&
        typeof m.id==='string'&&(!m.link||m.link==='/mine/')&&
        (!m.suggestions||(Array.isArray(m.suggestions)&&m.suggestions.every(v=>typeof v==='string')))));
      return {items,unread:Number.isInteger(data.unread)?Math.max(0,Math.min(data.unread,MAX_BUBBLES)):0};
    }
  }catch{/* Corrupt browser storage should not block chat. */}
  return {items:[],unread:0};
}

function expandExchange(row:Exchange):Saved[]{
  const {answer,at,id,question}=row;
  const scope=answer?.postId?answer.postId+':saved':'cloud';
  const user:Saved={role:'user',content:question,id,at,scope};
  if(!answer)return [user];
  const content=answer.deletedRun?DELETED_TRIP:prose(answer.text)+(answer.skipped?.length?'\n部分引用已不可用。':'');
  return [user,{
    role:'assistant',id:id+'-reply',scope,at:answer.answeredAt??at,content,
    suggestions:answer.suggestions,sources:answer.sources,run:answer.run,
  }];
}

// A poll can replace an optimistic turn, while pagination prepends an older page.
export function mergeExchanges(previous:Transcript,rows:Exchange[],older:boolean):Transcript{
  const incoming=rows.flatMap(expandExchange);
  // A live invitation survives polling, but never replay it from old history.
  const last=previous.items.at(-1);
  if(last?.offerTrip&&incoming.at(-1)?.id===last.id)incoming[incoming.length-1].offerTrip=true;
  const ids=new Set(incoming.map(m=>m.id));
  const prior=previous.items.filter(m=>!ids.has(m.id));
  const items=older?[...incoming,...prior]:[...prior,...incoming].sort((a,b)=>a.at-b.at);
  return JSON.stringify(items)===JSON.stringify(previous.items)?previous:{items,unread:previous.unread};
}

export function appendMessage(previous:Transcript,item:Saved,cloud:boolean,replyTo?:string):Transcript{
  const items=[...previous.items];
  const index=replyTo?items.findIndex(m=>m.id===replyTo):-1;
  if(index>=0){
    items[index]={...items[index],failed:false};
    items.splice(index+1,0,item);
  }else items.push(item);
  const unread=previous.unread+(item.role==='assistant'?count(item):0);
  return {items:cloud?items:recent(items),unread:Math.min(MAX_BUBBLES,unread)};
}

export function removeTrip(previous:Transcript,id:string):Transcript{
  const items=previous.items.map(m=>m.run?.id===id?{...m,run:undefined,suggestions:[],content:DELETED_TRIP}:m);
  return {...previous,items};
}
