'use client';

import Image from 'next/image';
import Link from 'next/link';
import {useEffect, useState, type ReactNode} from 'react';
import {Moon, Sun, ArrowUpRight} from 'lucide-react';
import logo from '@/components/site/neocraft-logo.png';
import s from './edition.module.css';

function readTheme() {
  try {
    const mode=localStorage.getItem('neocraft-theme');
    if(mode==='night'||mode==='day') return mode;
  } catch { /* Follow local time when storage is disabled. */ }
  const hour=new Date().getHours();
  return hour<6||hour>=19?'night':'day';
}

export default function CineLayout({children}:{children:ReactNode}) {
  const [theme,setTheme]=useState('day');
  useEffect(()=>{
    const sync=()=>setTheme(readTheme());
    sync();
    window.addEventListener('storage',sync);
    window.addEventListener('focus',sync);
    const timer=setInterval(sync,30000);
    return ()=>{
      clearInterval(timer);
      window.removeEventListener('focus',sync);
      window.removeEventListener('storage',sync);
    };
  },[]);
  const dark=theme==='night';
  function toggle(){
    const next=dark?'day':'night';
    setTheme(next);
    try{localStorage.setItem('neocraft-theme',next);}catch{/* Session only. */}
  }
  return <div className={s.edition} data-theme={theme}>
    <nav className={s.bar} aria-label="CINE 导航">
      <Link href="/" aria-label="NeoCraft 首页"><Image src={logo} alt="" priority/></Link>
      <Link href="/cine/" className={s.brand}>CINE</Link>
      <button type="button" aria-label={dark?'切换浅色模式':'切换深色模式'} onClick={toggle}>
        {dark?<Sun size={19}/>:<Moon size={19}/>}
      </button>
      <Link href="/mine/?view=passport">文化护照</Link>
      <Link className={s.start} href="/mine/?view=permissions">授权与匹配 <ArrowUpRight size={16}/></Link>
    </nav>
    {children}
  </div>;
}
