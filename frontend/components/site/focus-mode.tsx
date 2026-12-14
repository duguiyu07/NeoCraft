"use client";

import {useEffect} from 'react';

// Text controls match :focus-visible even on touch, so track actual navigation.
export default function FocusMode(){
  useEffect(()=>{
    const root=document.documentElement;
    const pointer=()=>{delete root.dataset.focusMode;};
    const keyboard=(event:KeyboardEvent)=>{
      if(event.key==='Tab'||event.key.startsWith('Arrow'))root.dataset.focusMode='keyboard';
    };
    document.addEventListener('pointerdown',pointer,true);
    document.addEventListener('keydown',keyboard,true);
    return ()=>{
      document.removeEventListener('pointerdown',pointer,true);
      document.removeEventListener('keydown',keyboard,true);
      delete root.dataset.focusMode;
    };
  },[]);
  return null;
}
