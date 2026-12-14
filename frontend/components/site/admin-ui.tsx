"use client";

import {useEffect, useState, type ReactNode} from 'react';
import {Dialog, DialogContent, DialogTitle} from '@/components/ui/dialog';
import {adminData} from '@/lib/admin-client';

export function useData<T>(url: string, delay = 0) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{key: string; data?: T; error?: string}>();
  const key = version + ':' + url;
  useEffect(() => {
    const request = new AbortController();
    const timer = setTimeout(() => {
      void adminData<T>(url, {signal: request.signal}).then(data => {
        if (!request.signal.aborted) setResult({key, data});
      }, err => {
        if (!request.signal.aborted) setResult({key, error: err.message});
      });
    }, delay);
    return () => {clearTimeout(timer); request.abort();};
  }, [url, key, delay]);
  const current = result?.key === key ? result : null;
  return {data: current?.data, error: current?.error, reload: () => setVersion(n => n + 1)};
}

export function Loading({error, reload}: {error?: string; reload: () => void}) {
  return error ? <p role="alert">{error} <button onClick={reload}>重试</button></p> : <p role="status">加载中…</p>;
}

export function Pager({total, page, change}: {total: number; page: number; change: (page: number) => void}) {
  const pages = Math.max(1, Math.ceil(total / 20));
  return <div className="manage-pager">
    <span role="status">共 {total} 条</span>
    {pages > 1 && <><button disabled={!page} onClick={() => change(page - 1)}>上一页</button>
      <span>{page + 1} / {pages}</span>
      <button disabled={page + 1 >= pages} onClick={() => change(page + 1)}>下一页</button></>}
  </div>;
}

export function Modal({title, close, children}: {title: string; close: () => void; children: ReactNode}) {
  return <Dialog open onOpenChange={show => {if (!show) close();}}>
    <DialogContent aria-describedby={undefined} className="manage-dialog">
      <DialogTitle>{title}</DialogTitle>{children}
    </DialogContent>
  </Dialog>;
}

export function dateTime(time: number) {
  return new Date(time).toLocaleString('zh-CN', {timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false});
}
