"use client";

import {useEffect, useState} from 'react';
import {communityRequest} from '@/lib/community';

const zero={comments:0,likes:0,followers:0};
export function useUnread(uid?:string) {
  const [state,set]=useState({uid,counts:zero});
  useEffect(()=>{
    if(!uid)return;
    let revision=0;
    const check=()=>{
      const current=++revision;
      communityRequest<typeof zero>('/api/messages/unread').then(counts=>{
        if(current===revision)set({uid,counts});
      }).catch(()=>{});
    };
    check();
    const timer=setInterval(()=>{if(!document.hidden)check();},30000);
    window.addEventListener('focus',check);
    window.addEventListener('inbox-change',check);
    return ()=>{revision++;clearInterval(timer);window.removeEventListener('focus',check);window.removeEventListener('inbox-change',check);};
  },[uid]);
  return uid===state.uid ? state.counts : zero;
}
