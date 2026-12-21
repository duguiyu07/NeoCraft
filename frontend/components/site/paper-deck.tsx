"use client";

import {useRef, useState, type ReactNode} from 'react';
import {ChevronLeft, ChevronRight} from 'lucide-react';

export default function PaperDeck({children, label, position, total, move, loop = false}: {
  children: ReactNode; label: string; position: number; total: number;
  move: (offset: number) => void; loop?: boolean;
}) {
  const start = useRef<{x: number; y: number} | null>(null);
  const [direction, setDirection] = useState(1);
  const canMove = (offset: number) => total > 1 && (loop || (position + offset >= 0 && position + offset < total));
  function step(offset: number) {
    if (!canMove(offset)) return;
    setDirection(offset);
    move(offset);
  }
  return <div className="paper-deck" role="group" aria-label={label} tabIndex={total > 1 ? 0 : undefined}
    onKeyDown={event => {
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        step(event.key === 'ArrowLeft' ? -1 : 1);
      }
    }}>
    <div className="paper-stage" onTouchStart={e => {
      const touch = e.touches[0];
      start.current = e.touches.length === 1 ? {x: touch.clientX, y: touch.clientY} : null;
    }} onTouchCancel={() => {start.current = null;}} onTouchEnd={e => {
      if (!start.current) return;
      const dx = e.changedTouches[0].clientX - start.current.x;
      const dy = e.changedTouches[0].clientY - start.current.y;
      start.current = null;
      if (Math.abs(dx) > Math.max(44, Math.abs(dy) * 1.5)) step(dx < 0 ? 1 : -1);
    }}>
      <div key={position} className="paper-card" data-back={direction < 0}>{children}</div>
    </div>
    {total > 1 && <div className="paper-controls">
      <button type="button" aria-label={'上一' + label} disabled={!canMove(-1)} onClick={() => step(-1)}><ChevronLeft size={19}/></button>
      <span role="status" aria-label={label}>
        <span className="sr-only">{position + 1} / {total}</span>
        {Array.from({length: Math.min(total, 5)}, (_, i) => {
          const n = i + Math.max(0, Math.min(position - 2, total - 5));
          return <i key={n} data-active={n === position}/>;
        })}
      </span>
      <button type="button" aria-label={'下一' + label} disabled={!canMove(1)} onClick={() => step(1)}><ChevronRight size={19}/></button>
    </div>}
  </div>;
}
