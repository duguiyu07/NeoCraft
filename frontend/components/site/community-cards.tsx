"use client";

import {useLayoutEffect, useRef} from 'react';
import {LockKeyhole} from 'lucide-react';
import {articleHref} from '@/lib/content';
import type {ContentCard} from '@/lib/community';
import {useAtlas} from './atlas-frame';
import {pictureAddress} from './reading-media';
import {MemberAvatar} from './member-avatar';
import DisplayTime from './display-time';

export default function CommunityCards({items}: {items: ContentCard[]}) {
  const {openDetail} = useAtlas();
  const cards = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const grid = cards.current;
    if (!grid || typeof ResizeObserver === 'undefined') return;
    function place(card: HTMLElement) {
      const layout = getComputedStyle(card);
      const gap = Number.parseFloat(layout.getPropertyValue('--feed-gap'));
      const step = Number.parseFloat(layout.getPropertyValue('--feed-row'));
      card.style.gridRowEnd = 'span ' + Math.ceil((card.offsetHeight + gap) / step);
    }
    const observer = new ResizeObserver(entries => {
      for (const {target} of entries) place(target as HTMLElement);
    });
    for (const card of grid.querySelectorAll<HTMLElement>('.community-card')) {
      place(card);
      observer.observe(card);
    }
    grid.dataset.masonry = 'true';
    return () => observer.disconnect();
  }, [items]);

  return <div className="community-cards" ref={cards}>
    {items.map(card => {
      const selection = {kind: card.type, id: card.id};
      const src = card.coverUrl ? pictureAddress(card.coverUrl) : '';
      return <article className="community-card" key={card.type + '/' + card.id}>
        <a href={articleHref(selection)} onClick={event => {
          if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button !== 0) return;
          event.preventDefault();
          openDetail(selection, event.currentTarget, card);
        }}>
          {src && <img className="community-card-image" src={src} alt={card.coverAlt ?? ''}
            loading="lazy" referrerPolicy="no-referrer"/>}
          <div className="community-card-copy" data-with-cover={Boolean(src)}>
            <h3>{card.title}</h3>
            {card.summary && <p>{card.summary}</p>}
            <footer>
              {card.author && <span className="card-byline">
                <MemberAvatar author={card.authorProfile??{nickname:card.author,avatarUrl:null,official:false}}/>
                <span>{card.author}</span>
              </span>}
              {card.privateAt && <span className="community-card-private"><LockKeyhole size={13}/> 私密</span>}
              {card.publishedAt > 0 && <DisplayTime timestamp={card.publishedAt}/>}
            </footer>
          </div>
        </a>
      </article>;
    })}
  </div>;
}
