"use client";
import {useEffect,useState} from 'react';


export function useShare(){
 const [notice,setNotice]=useState('');
 useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(''),3200);return()=>clearTimeout(timer);},[notice]);
 const share=async(title:string,description:string)=>{
  try{if(navigator.share){await navigator.share({title,text:description,url:location.href});}else{await navigator.clipboard.writeText(location.href);setNotice('链接已复制，可以分享给朋友');}}catch(error){if((error as Error).name!=='AbortError')setNotice('可复制浏览器地址栏中的链接分享');}
 };
 return {notice,share};
}
