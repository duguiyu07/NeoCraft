"use client";

import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {usePathname} from 'next/navigation';
import {visitorPage} from '@/lib/guide-actions';

type Choice={ai:boolean;analytics:boolean};
type Preferences=Choice&{chosen:boolean;enabled:boolean;agentNotice:string|null;analyticsAvailable:boolean;campus:boolean;policy:string;controller:string;contact:string;provider:string};
type VisitContext={
 preferences:Preferences|null;
 refreshPreferences:()=>void;
 record:(kind:'map_action'|'ai_action',label:string)=>void;
};
const Context=createContext<VisitContext|null>(null);

export function useVisitorPrivacy(){
 const context=useContext(Context);
 if(!context)throw Error('Visitor privacy context unavailable');
 return context;
}

function recordEvent(kind:'page_view'|'map_action'|'ai_action',label:string){
 void fetch('/api/visitor/events',{
  method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},
  body:JSON.stringify({id:crypto.randomUUID(),kind,label}),
 }).catch(()=>{});
}

export default function VisitorPrivacy({children}:{children:ReactNode}){
 const pathname=usePathname();
 const [preferences,setPreferences]=useState<Preferences|null>(null);
 const latest=useRef<Preferences|null>(null);
 const sequence=useRef(0);
 const lastTracked=useRef('');
 const refreshSignal=useRef<AbortSignal|null>(null);

 const apply=useCallback((next:Preferences)=>{
  latest.current=next;
  setPreferences(next);
 },[]);

 const refresh=useCallback((signal:AbortSignal)=>{

  const version=++sequence.current;
  void fetch('/api/visitor',{cache:'no-store',signal}).then(async response=>{
   if(response.ok){
    const next:Preferences=await response.json();
    if(!signal.aborted&&version===sequence.current)apply(next);
   }
  }).catch(()=>{});
 },[apply]);

 useEffect(()=>{
  const request=new AbortController();
  refreshSignal.current=request.signal;
  refresh(request.signal);
  const recheckNetwork=()=>{if(!document.hidden)refresh(request.signal);};

  window.addEventListener('online',recheckNetwork);
  document.addEventListener('visibilitychange',recheckNetwork);
  return()=>{
   request.abort();
   refreshSignal.current=null;

   window.removeEventListener('online',recheckNetwork);
   document.removeEventListener('visibilitychange',recheckNetwork);
  };
 },[refresh]);

 const refreshPreferences=useCallback(()=>{
  if(refreshSignal.current)refresh(refreshSignal.current);
 },[refresh]);

 useEffect(()=>{
  const page=visitorPage(pathname);
  if(!page||!preferences?.analytics||!preferences.analyticsAvailable){
   lastTracked.current='';
   return;
  }
  if(lastTracked.current===page)return;
  lastTracked.current=page;
  recordEvent('page_view',page);
 },[pathname,preferences?.analytics,preferences?.analyticsAvailable]);

 const record=useCallback((kind:'map_action'|'ai_action',label:string)=>{
  if(latest.current?.analytics&&latest.current.analyticsAvailable)recordEvent(kind,label);
 },[]);

 return <Context.Provider value={{preferences,refreshPreferences,record}}>{children}</Context.Provider>;
}
