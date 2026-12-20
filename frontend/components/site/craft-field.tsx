"use client";

import Image from 'next/image';
import {ArrowUpRight} from 'lucide-react';
import {articleHref} from '@/lib/content';
import {useAtlas} from './atlas-frame';
import {photos} from './field-photos';
import './craft-field.css';

export function FieldSelection() {
  const {entries,openDetail}=useAtlas();
  const cards=photos.flatMap(photo=>{
    const item=entries.find(entry=>entry.slug===photo.slug && entry.type==='post');
    return item?[{photo,item}]:[];
  });
  if (!cards.length) return <p className="community-feed-status">暂无精选，切换到「最新」看看社区贴文。</p>;
  return <div className="field-grid">
    {cards.map(({photo,item})=>{
      const selection={kind:item.type,id:item.slug};
      return <article key={item.slug}>
        <a href={articleHref(selection)} onClick={event=>{
          if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button!==0)return;
          event.preventDefault();
          openDetail(selection,event.currentTarget);
        }}>
          <div className="field-photo">
            <Image fill unoptimized src={photo.src} alt={photo.alt} loading="lazy" onError={e=>{e.currentTarget.hidden=true;}}/>
            {item.slug==='yuxian-paper'&&<span>新春剪纸资料图</span>}
          </div>
          <small>{item.city && <>{item.city}<i aria-hidden="true"/></>}{photo.category}</small>
          <h3>{item.title}<ArrowUpRight size={19} aria-hidden="true"/></h3>
          <p>{photo.caption}</p>
        </a>
      </article>;
    })}
  </div>;
}

export function FieldCredits(){
  return <details className="field-credits">
    <summary>精选图片来源</summary>
    <ul>{photos.map(photo=><li key={photo.slug}>
      <a href={photo.page}>{photo.alt}</a> · {photo.author} · {photo.licenseUrl?
        <a href={photo.licenseUrl}>{photo.license}</a>:photo.license} · 裁切展示
    </li>)}</ul>
  </details>;
}
