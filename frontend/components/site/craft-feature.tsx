"use client";

import {ArrowUpRight, ChevronLeft, ChevronRight, Plane, MessageCircle} from 'lucide-react';
import {articleHref, type Entry} from '@/lib/content';
import {useAtlas} from './atlas-frame';
import {stories} from './craft-stories';

export type Feature = typeof stories[number] & {entry: Entry};

export default function CraftFeature({story, position, total, move, inline, ask, busy, open, plan}: {
  story: Feature; position: number; total: number; move: (offset: number) => void;
  inline: boolean; ask: () => void; busy: boolean; open: () => void; plan?: () => void;
}) {
  const {openDetail} = useAtlas();
  const post = {kind: 'post', id: story.slug} as const;
  return <section className="craft-feature" data-placement={inline ? 'inline' : 'side'} aria-label="今日一艺">
    <header>
      <h2>今日一艺</h2>
      {total > 1 && <div className="craft-pages">
        <button aria-label="上一篇工艺" onClick={() => move(-1)}><ChevronLeft size={16}/></button>
        <span>{position + 1} / {total}</span>
        <button aria-label="下一篇工艺" onClick={() => move(1)}><ChevronRight size={16}/></button>
      </div>}
    </header>
    <a href={articleHref(post)} onClick={event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openDetail(post, event.currentTarget);
    }}>
      <span className="craft-photo" role="img" aria-label={story.alt} style={{backgroundImage:'url('+story.src+')'}}/>
      <div aria-live="polite">
        <small>{story.entry.city}　/　{story.name}</small>
        <h3>{story.headline[0]}<br/>{story.headline[1]}</h3>
        <p>{story.lead}</p>
        <strong>阅读原文 <ArrowUpRight size={16}/></strong>
      </div>
    </a>
    <small className="craft-credit"><a href={story.page}>{story.author}</a> · <a href={story.licenseUrl}>{story.license}</a> · 裁切</small>
    <div className="craft-invite">
      <button className="craft-question" disabled={busy} onClick={ask}>
        <span>问问 Neo</span>
        <b>{story.question} <ArrowUpRight size={15}/></b>
      </button>
      {!inline && <div className="craft-links"><button className="craft-talk" onClick={open}><MessageCircle size={14}/>打开对话</button>
        {plan&&<button className="craft-talk" disabled={busy} onClick={plan}><Plane size={14}/>旅游规划</button>}
      </div>}
    </div>
  </section>;
}
