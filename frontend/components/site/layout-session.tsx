"use client";
import {createContext,useContext,useSyncExternalStore} from 'react';

const desktopQuery='(min-width:1024px)';
const subscribe=(listener:()=>void)=>{
 const media=matchMedia(desktopQuery);
 media.addEventListener('change',listener);
 return()=>media.removeEventListener('change',listener);
};
const readDesktop=()=>matchMedia(desktopQuery).matches;
const readServer=()=>null;
const LayoutSession=createContext<boolean|null>(null);
export const useLayoutSession=()=>useContext(LayoutSession);

export default function LayoutSessionProvider({children}:{children:React.ReactNode}){
 const desktop=useSyncExternalStore<boolean|null>(subscribe,readDesktop,readServer);
 return <LayoutSession.Provider value={desktop}>{children}</LayoutSession.Provider>;
}
