"use client";

import {useSyncExternalStore} from 'react';
import {exactDate, formatDate} from '@/lib/display-date';

const listeners = new Set<() => void>();
let now: number | null = null;
let timer: number | undefined;
let refreshQueued = false;
const snapshot = () => now;
const serverSnapshot = () => null;

function tick() {
  now = Date.now();
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (timer === undefined) {
    now = Date.now();
    timer = window.setInterval(tick, 15_000);
  } else if (!refreshQueued) {
    refreshQueued = true;
    queueMicrotask(() => {
      refreshQueued = false;
      if (listeners.size) tick();
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.clearInterval(timer);
      timer = undefined;
      now = null;
    }
  };
}

export default function DisplayTime({timestamp, prefix}: {timestamp: number; prefix?: string}) {
  const current = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return null;
  return <time dateTime={date.toISOString()} title={exactDate(timestamp)}>{prefix}{formatDate(timestamp, current)}</time>;
}
