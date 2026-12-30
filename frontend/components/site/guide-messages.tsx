import {Fragment} from 'react';
import Link from 'next/link';
import {RotateCw} from 'lucide-react';
import {articleHref,isSlug,type Entry} from '../../lib/content';
import {bubbles,type Saved} from './neo-transcript';
import {BriefCard} from './trips';

// Only label a continuous stretch of post messages once it includes a user turn.
// Older local transcripts stored just the slug and revision, without a title.
function postDividers(items:Saved[],entries:Entry[]){
  const dividers=new Map<string,{slug:string;title:string}>();
  for(let i=0;i<items.length;){
    const start=items[i];
    const slug=start.scope.split(':')[0];
    let title='',sent=false;
    do{
      const item=items[i++];
      if(typeof item.postTitle==='string')title=item.postTitle;
      if(item.role==='user')sent=true;
    }while(i<items.length&&items[i].scope.split(':')[0]===slug);
    if(!sent||!start.scope.includes(':')||!isSlug(slug))continue;
    dividers.set(start.id,{slug,title:title||entries.find(e=>e.slug===slug)?.title||'历史贴文'});
  }
  return dividers;
}

const date=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'long',day:'numeric'});
const time=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});

type Props={
  messages:Saved[];
  entries:Entry[];
  queued:number;
  retryScope:string|null;
  busy:boolean;
  retry:(item:Saved)=>void;
  openPost:(id:string)=>void;
};

export function GuideMessages({messages,entries,queued,retryScope,busy,retry,openPost}:Props){
  const latest=messages.at(-1);
  const dividers=postDividers(messages,entries);
  const latestBrief=new Map<string,Saved>();
  for(const item of messages){
    if(item.run&&(item.run.status==='done'||item.run.status==='draft'))latestBrief.set(item.run.id,item);
  }

  // Keep native links for new tabs. In-tab navigation shares the map's history and focus handling.
  function openSource(id:string){
    return (event:{preventDefault:()=>void})=>{
      event.preventDefault();
      openPost(id);
    };
  }

  return messages.map((item,i)=>{
    const canRetry=item.role==='user'&&item.failed&&item.scope===retryScope;
    const parts=item.role==='user'?[item.content]:bubbles(item.content);
    const post=dividers?.get(item.id);
    const prev=messages[i-1];
    const run=item.run;
    const currentCard=run&&latestBrief.get(run.id)===item?run:null;
    const newDay=!prev||date.format(prev.at)!==date.format(item.at);
    return <Fragment key={item.id}>
      {(newDay||item.at-prev.at>=300000)&&<time className="bubble-date" dateTime={new Date(item.at).toISOString()}>
        {newDay?date.format(item.at)+'  ':''}{time.format(item.at)}
      </time>}
      {post&&<div className="bubble-post">
        <span title={post.title}>《{post.title}》</span>
        <Link href={articleHref({kind:'post',id:post.slug})} prefetch={false}
          aria-label={'查看原帖：'+post.title}
          onNavigate={openSource(post.slug)}>
          查看原帖
        </Link>
      </div>}
      {parts.slice(0,parts.length-(item===latest?queued:0)).map((part,j)=>
       <div className="chat-bubble" key={j} data-role={item.role} data-failed={canRetry||undefined} title={date.format(item.at)+' '+time.format(item.at)}>
         {canRetry&&<button className="bubble-retry" type="button" title="重试发送" aria-label="重试发送"
           disabled={busy} onClick={()=>retry(item)}><RotateCw size={17} aria-hidden="true"/></button>}
         <span className="sr-only">{item.role==='user'?'你说':'Neo说'} </span>{part}
         {j===parts.length-1&&Array.isArray(item.sources)&&item.sources.filter(s=>s&&isSlug(s.id)&&typeof s.title==='string').map((s,k)=>
           <Link key={s.id} href={articleHref({kind:'post',id:s.id})} prefetch={false} title={s.title} onNavigate={openSource(s.id)}
             aria-label={'查看原文：'+s.title}>{' 原文'+(k+1)}</Link>)}

         {item.link&&<Link href={item.link}>{'前往我的'}</Link>}
       </div>)}
      {currentCard&&<div className="chat-bubble" data-role="assistant"><BriefCard run={currentCard}/></div>}
    </Fragment>;
  });
}
