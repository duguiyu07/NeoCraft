"use client";

import {useEffect, useState} from 'react';
import {Plus, SlidersHorizontal} from 'lucide-react';
import {adminData, adminJson} from '@/lib/admin-client';
import {type ContentType, type Province, type Picture} from '@/lib/content';
import ContentEditor from './content-editor';
import {useAccess} from './admin-toolbar';
import {useData, Loading, Modal, Pager, dateTime} from './admin-ui';

type Item = {
  type: ContentType; slug: string; official: boolean | null; title: string | null; province: string | null;
  versioned: boolean; username: string | null; nickname: string | null; changed: number; status: string; tags: string | null;
};
type Detail = {markdown: string; images: Picture[]};
const statuses: Record<string, string> = {
  published: '已发布', draft: '草稿', updated: '有未发布修改', unlisted: '已下架',
};
const initial = {q: '', author: '', tag: '', source: '', status: '', province: '', oldest: 'false', since: '', until: ''};

export default function ContentManager({pages = false}: {pages?: boolean}) {
  const permissions = useAccess();
  const canEditVersions = permissions.canEdit || permissions.canPublish;
  const [provinces, setProvinces] = useState<Province[]>([]);
  const [filters, setFilters] = useState(initial);
  const [advanced, setAdvanced] = useState(false);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Item | 'new' | null>(null);
  const [dialog, setDialog] = useState<{item: Item; action: boolean} | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const request = new AbortController();
    if (canEditVersions) void fetch('/api/provinces', {signal: request.signal}).then(async response => {
      if (response.ok) setProvinces(await response.json());
    }).catch(() => {});
    return () => request.abort();
  }, [canEditVersions]);

  function filter(key: keyof typeof initial) {
    return {value: filters[key], onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      const value = event.target.value;
      setFilters({...filters, [key]: value, ...(key === 'source' && {status: ''})});
      setPage(0); setNotice('');
    }};
  }
  const params = new URLSearchParams({page: String(page), pages: String(pages)});
  for (const [key, value] of Object.entries(filters)) {
    if (!value.trim()) continue;
    if (key === 'since' || key === 'until') {
      const date = new Date(value + 'T00:00:00+08:00');
      if (key === 'until') date.setUTCDate(date.getUTCDate() + 1);
      params.set(key, String(date.getTime()));
    } else params.set(key, value.trim());
  }
  const list = useData<{items: Item[]; total: number}>('posts?' + params, 180);
  async function moderate(item: Item) {
    const hidden = item.status !== 'unlisted';
    setBusy(true); setError('');
    try {
      await adminData('moderation/' + item.slug, adminJson('PUT', {hidden}));
      setNotice(hidden ? '已下架贴文' : '已解除下架，保留作者的可见性设置');
      setDialog(null);
      if (page && list.data?.items.length === 1) setPage(page - 1);
      list.reload();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  function open(item: Item, action = false) {
    setError('');
    if (!item.versioned) setDialog({item, action});
    else setSelected(item);
  }
  const title = pages ? '站点页面' : '贴文管理';
  const advancedCount = [filters.province, filters.tag, filters.since, filters.until].filter(Boolean).length;
  const memberOnly = !canEditVersions;
  return <main className="guide-admin content-admin">
    {selected ? <ContentEditor pages={pages} target={selected === 'new' ? null : selected}
      permissions={permissions} provinces={provinces} onBack={() => setSelected(null)} onChange={list.reload}/> : <>
      <header className="guide-admin-header"><h1>{title}</h1>
        {permissions.canEdit && <button className="admin-primary" onClick={() => setSelected('new')}><Plus size={15}/>{pages ? '新建页面' : '新建帖子'}</button>}
      </header>
      <section className="manage-box">
        <div className="manage-filter">
          <input type="search" aria-label="搜索标题或标识" placeholder="搜索标题或标识" maxLength={200} {...filter('q')}/>
          {!pages && <>
            <input type="search" aria-label="作者" placeholder="作者账号或昵称" maxLength={90} {...filter('author')}/>
            {permissions.canModerate && <select aria-label="发布者" {...filter('source')}>
              <option value="">全部发布者</option><option value="official">官方账号</option><option value="member">社区用户</option>
            </select>}
          </>}
          <select aria-label="状态" {...filter('status')}><option value="">全部状态</option>
            {Object.entries(statuses).filter(([key]) => !memberOnly || ['published','unlisted'].includes(key))
              .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <select aria-label="更新时间排序" {...filter('oldest')}><option value="false">最近更新</option><option value="true">最早更新</option></select>
          <button aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}><SlidersHorizontal size={14}/>更多筛选{advancedCount || ''}</button>
          <button onClick={() => {setPage(0); setFilters(initial); setNotice('');}}>重置</button>
        </div>
        {advanced && <div className="manage-filter extra">
          <label>标签<input {...filter('tag')} maxLength={80}/></label>
          {!pages && <label>地区<input list="province-options" {...filter('province')}/>
            <datalist id="province-options">{provinces.map(p => <option key={p.id} value={p.name}/>)}</datalist>
          </label>}
          <label>更新起始日<input type="date" {...filter('since')}/></label>
          <label>更新截止日<input type="date" {...filter('until')}/></label>
        </div>}
        {notice && <p role="status">{notice}</p>}
        {!list.data ? <Loading {...list}/> : <>
          <div className="manage-scroll"><table className="manage-table">
            <thead><tr><th>标题</th>{!pages && <><th>作者</th><th>地区</th></>}
              <th>状态</th><th>更新时间</th><th>操作</th></tr></thead>
            <tbody>{list.data.items.map(item => {
              const post = !item.versioned;
              return <tr key={item.type + '/' + item.slug}>
                <td className="manage-title">{item.title || '私密贴文 · 下架记录'}
                  <small>{item.title && item.tags && JSON.parse(item.tags).join(' · ') || item.slug}</small></td>
                {!pages && <><td>{item.nickname || item.username || '—'}
                  {(item.nickname || item.official) && <small>@{item.username}</small>}</td>
                  <td>{item.province || '—'}</td></>}
                <td><span className={'state ' + item.status}>{statuses[item.status]}</span></td>
                <td>{dateTime(item.changed)}</td>
                <td>{item.title && <button onClick={() => open(item)}>{!post && permissions.canEdit ? '编辑' : '查看'}</button>}
                  {post && <button className={item.status === 'unlisted' ? '' : 'danger'} onClick={() => open(item, true)}>
                    {item.status === 'unlisted' ? '恢复' : '下架'}</button>}</td>
              </tr>;
            })}</tbody>
          </table></div>
          {!list.data.total && <p>没有符合条件的记录</p>}
          <Pager total={list.data.total} page={page} change={setPage}/>
        </>}
      </section>
    </>}
    {dialog && <Modal title={dialog.item.title || '私密贴文 · 下架记录'} close={() => {if (!busy) setDialog(null);}}>
      {dialog.action ? <p>{dialog.item.status === 'unlisted' ? '确认恢复这篇贴文？作者的私密设置将继续生效。' : '确认下架这篇贴文？下架后将从公开列表和阅读页隐藏。'}</p>
        : <PostDetail id={dialog.item.slug}/>}
      {error && <p role="alert">{error}</p>}
      <div className="manage-actions"><button disabled={busy} onClick={() => setDialog(null)}>取消</button>
        <button className="admin-primary" disabled={busy} onClick={() => dialog.action ? void moderate(dialog.item) : setDialog({...dialog, action: true})}>
          {dialog.action && '确认'}{dialog.item.status === 'unlisted' ? '恢复' : '下架'}</button></div>
    </Modal>}
  </main>;
}

function PostDetail({id}: {id: string}) {
  const result = useData<Detail>('moderation/' + id);
  const detail = result.data;
  if (!detail) return <Loading {...result}/>;
  return <div className="admin-post">
    <p>{detail.markdown}</p>
    {detail.images.map((image, index) => <img key={index} alt={image.alt} referrerPolicy="no-referrer"
      src={image.src.replace(/^\/api\/media\//, '/admin/api/moderation/' + id + '/media/')}/>)}
  </div>;
}

