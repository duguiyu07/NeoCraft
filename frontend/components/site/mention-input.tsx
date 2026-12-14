"use client";

import Link from 'next/link';
import {useEffect, useRef, useState} from 'react';
import {communityRequest, profilePath, type Author} from '@/lib/community';
import {MemberAvatar} from './member-avatar';

export type Mention = {id: string; name: string; start: number};
export type Draft = {body: string; mentions: Mention[]};
export const emptyDraft: Draft = {body:'', mentions:[]};

export function MentionText({body, mentions}: Draft) {
  const end=(index:number)=>index<0 ? 0 : mentions[index].start+mentions[index].name.length+1;
  const parts = mentions.map((m,i) =>
    <span key={m.start}>{body.slice(end(i-1),m.start)}<Link href={profilePath(m.id)}>@{m.name}</Link></span>);
  const start=end(mentions.length-1);
  return <>{parts}{body.slice(start)}</>;
}

export function MentionInput({draft, onChange, cancel, placeholder}: {
  draft: Draft; onChange: (draft: Draft) => void; cancel: () => void; placeholder: string;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [cursor,setCursor] = useState(0);
  const [options,setOptions] = useState<Author[]>([]);
  const [active,setActive] = useState(0);
  const match = draft.body.slice(0,cursor).match(/@([^@\s]{0,30})$/u);
  const query = match?.[1];
  useEffect(() => {area.current?.focus();},[]);
  useEffect(() => {
    if (query === undefined) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      communityRequest<Author[]>('/api/messages/people?q='+encodeURIComponent(query),{signal:abort.signal})
        .then(values => {if (!abort.signal.aborted) {setOptions(values);setActive(0);}})
        .catch(() => {if (!abort.signal.aborted) setOptions([]);});
    },140);
    return () => {clearTimeout(timer);abort.abort();};
  },[query]);
  function change(body:string, pos:number, added?:Mention) {
    // Retain identities only for intact spans outside the edit.
    const old=draft.body;
    let first=0, tail=0;
    while(first<Math.min(old.length,body.length,pos) && old[first]===body[first]) first++;
    while(tail<Math.min(old.length-first,body.length-pos) && old.at(-1-tail)===body.at(-1-tail)) tail++;
    const mentions=draft.mentions.flatMap(m => m.start+m.name.length+1<=first ? [m]
      : m.start>=old.length-tail ? [{...m,start:m.start+body.length-old.length}] : []);
    if (added) mentions.push(added);
    onChange({body,mentions:mentions.sort((a,b)=>a.start-b.start)});
    setOptions([]);setCursor(pos);
  }
  function choose(author:Author) {
    if (!match) return;
    const start=cursor-match[0].length;
    const text='@'+author.nickname+' ';
    const body=draft.body.slice(0,start)+text+draft.body.slice(cursor);
    if(body.length>1500) return;
    const pos=start+text.length;
    change(body,pos,{id:author.id,name:author.nickname,start});
    requestAnimationFrame(()=>{area.current?.focus();area.current?.setSelectionRange(pos,pos);});
  }
  const open=match && options.length>0;
  return <div className="mention-input">
    {open && <div className="mention-options" role="listbox" aria-label="提及用户">
      {options.map((author,i)=><button type="button" key={author.id} role="option" aria-selected={active===i}
        onMouseDown={e=>e.preventDefault()} onClick={()=>choose(author)}>
        <MemberAvatar author={author}/><span>{author.nickname}</span><small>UID {author.id}</small>
      </button>)}
    </div>}
    <textarea ref={area} name="comment" rows={3} maxLength={1500} aria-label="评论内容" placeholder={placeholder}
      value={draft.body} onChange={e=>change(e.target.value,e.target.selectionStart)}
      onSelect={e=>setCursor(e.currentTarget.selectionStart)}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing) return;
        if(e.key==='Escape'){e.stopPropagation();if(open)setCursor(0);else cancel();}
        if(!open)return;
        if(e.key==='Enter'){e.preventDefault();choose(options[active]);}
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setActive((active+(e.key==='ArrowDown'?1:-1)+options.length)%options.length);}
      }}/>
  </div>;
}
