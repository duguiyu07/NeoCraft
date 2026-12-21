"use client";

import {ArrowUpRight, Info, Plane, MessageCircle} from 'lucide-react';
import {articleHref, type Entry} from '@/lib/content';
import {useAtlas} from './atlas-frame';
import {stories} from './craft-stories';
import PaperDeck from './paper-deck';

export type Feature = typeof stories[number] & {entry: Entry};

export function PhotoCredit({story}: {story: typeof stories[number]}) {
  return <details className="craft-credit">
    <summary aria-label="图片来源" title="图片来源"><Info size={17}/></summary>
    <div><a href={story.page}>{story.author}</a> · <a href={story.licenseUrl}>{story.license}</a> · 裁切</div>
  </details>;
}

export default function CraftFeature({story, position, total, move, inline, ask, busy, open, plan}: {
  story: Feature; position: number; total: number; move: (offset: number) => void;
  inline: boolean; ask: () => void; busy: boolean; open: () => void; plan?: () => void;
}) {
  const {openDetail} = useAtlas();
  const post = {kind: 'post', id: story.slug} as const;
  return <section className="craft-feature" data-placement={inline ? 'inline' : 'side'} aria-label="今日一艺">
    <PaperDeck label="篇工艺" position={position} total={total} move={move} loop>
      <a className="craft-article" href={articleHref(post)} onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openDetail(post, event.currentTarget);
      }}>
        <span className="craft-photo" role="img" aria-label={story.alt} style={{backgroundImage:'url('+story.src+')'}}/>
        <h3>{story.headline[0]}<br/>{story.headline[1]} <ArrowUpRight size={18}/></h3>
      </a>
      <PhotoCredit story={story}/>
      <button className="craft-question" disabled={busy} onClick={ask} aria-label={'问问 Neo，'+story.question}>
        {story.question}
      </button>
    </PaperDeck>
    {!inline && <div className="craft-links">
      <button aria-label="打开对话" title="打开对话" onClick={open}><MessageCircle size={19}/></button>
      {plan && <button aria-label="旅游规划" title="旅游规划" disabled={busy} onClick={plan}><Plane size={19}/></button>}
    </div>}
  </section>;
}
