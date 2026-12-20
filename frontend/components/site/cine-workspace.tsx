'use client';

import Image from 'next/image';
import {useEffect, useRef, useState} from 'react';
import {CommunityError, communityRequest} from '@/lib/community';
import s from './cine-workspace.module.css';
import Publication from './cine-publication';

type Task = {owner:string; role:string; status:'todo'|'working'|'submitted'; caption:string;
  feedback:string; picture:boolean; approved:boolean};
type Board = {topic:string; outcome:string; tasks:Task[]; edition:number; progress:number; complete:boolean};
type Props = {project:string; member:string; partner:string; revision:number};
const labels = {todo:'未开始',working:'进行中',submitted:'已提交'};

export default function CineWorkspace({project,member,partner,revision}:Props) {
  const [open,setOpen] = useState(false);
  const [board,setBoard] = useState<Board>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [reviewed,setReviewed] = useState<number>();
  // Keep the form tied to what the author saw, even when a poll updates the preview.
  const [draftEdition,setDraftEdition] = useState<number>();
  const editing = draftEdition !== undefined;
  const stale = editing && draftEdition !== board?.edition;
  const [feedback,setFeedback] = useState<{edition:number;text:string}>();
  const seq = useRef(0);
  const path = '/api/account/cine-workspace/' + project;
  const query = new URLSearchParams({member,partner,revision:String(revision)}).toString();
  const endpoint = path + '?' + query;
  useEffect(() => {
    if (!open || busy) return;
    let ctrl:AbortController|undefined;
    let timer:number;
    async function refresh() {
      clearTimeout(timer);
      ctrl?.abort();
      const request = new AbortController();
      ctrl = request;
      const count = ++seq.current;
      try {
        const next = await communityRequest<Board>(endpoint,{signal:request.signal});
        if (request.signal.aborted || count !== seq.current) return;
        setBoard(next);
        timer = window.setTimeout(refresh,5000);
      } catch (e) {
        if (request.signal.aborted || count !== seq.current) return;
        setBoard(undefined);
        setOpen(false);
        setReviewed(undefined);
        setError(e instanceof Error ? e.message : '无法核对项目权限');
      }
    }
    void refresh();
    window.addEventListener('focus',refresh);
    return () => {clearTimeout(timer);ctrl?.abort();window.removeEventListener('focus',refresh);};
  },[open,busy,endpoint]);

  async function act(action:string,form = new FormData()) {
    if (!board || busy || (action === 'submit' && stale)) return;
    seq.current++;
    setBusy(true);setError('');setReviewed(undefined);
    form.set('action',action);
    form.set('edition',String(action === 'submit' ? draftEdition ?? board.edition : board.edition));
    if (action === 'revise' && feedback) form.set('content',feedback.text);
    const file = form.get('file');
    if (file instanceof File && !file.name) form.delete('file');
    try {
      const result = await communityRequest<Board>(endpoint,{method:'POST',body:form});
      setBoard(result);setDraftEdition(undefined);setFeedback(undefined);
    } catch (e) {
      if (e instanceof CommunityError && [401,403].includes(e.status)) {
        setOpen(false);setBoard(undefined);
      }
      setError(e instanceof Error ? e.message : '保存失败，请重试');
    } finally {setBusy(false);}
  }

  const mine = board?.tasks.find(task => task.owner===member);
  const peer = board?.tasks.find(task => task.owner===partner);
  return <section className={s.space} aria-label="合作工作空间">
    <button className="community-primary" disabled={busy} onClick={() => {
      seq.current++;setOpen(!open);setBoard(undefined);setDraftEdition(undefined);
      setFeedback(undefined);setReviewed(undefined);setError('');
    }}>{open ? '收起工作空间' : '打开合作工作空间'}</button>
    {error && <p role="alert">{error}</p>}
    {open && !board && <p>正在读取项目…</p>}
    {open && board && mine && peer && <>
      <div className={s.heading}><h3>合作工作空间</h3><b>提交进度 {board.progress}%</b></div>
      <progress aria-label="提交进度" max={100} value={board.progress}/>
      <div className={s.columns}>
        {[mine,peer].map((task,i) => <div className={s.task} key={task.owner}>
          <b>{i ? '伙伴' : '我'} · {labels[task.status]}</b>
          <p>{task.role}</p>
          {task.feedback && <p className={s.feedback}>修改意见　{task.feedback}</p>}
        </div>)}
      </div>
      {!board.complete && <fieldset disabled={busy} className={s.edit}>
        {mine.status==='todo' && <button className="community-quiet" onClick={()=>act('start')}>开始我的任务</button>}
        {mine.status==='submitted' && !editing &&
          <button className="community-quiet" onClick={()=>setDraftEdition(board.edition)}>修改我的素材</button>}
        {(mine.status==='working' || editing) && <form key={draftEdition ?? board.edition}
          onChange={()=>setDraftEdition(current => current ?? board.edition)} onSubmit={e=>{
          e.preventDefault(); void act('submit',new FormData(e.currentTarget));
        }}>
          <label htmlFor="cine-caption">我的图文说明</label>
          <textarea name="content" id="cine-caption" defaultValue={mine.caption} required maxLength={1200}
            placeholder="写下工艺观察、作品说明和素材来源"/>
          <label htmlFor="cine-file">配图（选填）</label>
          <input id="cine-file" name="file" type="file" accept="image/png,image/jpeg,image/gif,image/webp"/>
          <small>限 8 MB，动图只取首帧。每人一份图文，新图替换旧图。修改会重置双方验收。</small>
          {mine.picture && <label><input type="checkbox" name="removePicture" value="true"/>移除原有配图</label>}
          {stale && <p role="alert">成果已更新到第 {board.edition} 版。请先复制需要保留的草稿，再重新读取最新素材。</p>}
          <button className="community-primary" type="submit" disabled={stale}>提交我的素材</button>
          {editing && <button type="button" className="community-quiet" onClick={e=>{
            e.currentTarget.form?.reset();
            setDraftEdition(undefined);setError('');
          }}>{stale ? '放弃草稿并重新读取' : '取消修改'}</button>}
        </form>}
      </fieldset>}
      <div className={s.preview} aria-label="成果预览" role="region">
        <small>成果预览　/　第 {board.edition} 版</small>
        <h4>{board.topic}</h4>
        <p>{board.outcome}</p>
        <div className={s.columns}>{board.tasks.map(task => <figure key={task.owner}>
          <figcaption>UID {task.owner} · {labels[task.status]}</figcaption>
          {task.picture && <Image unoptimized width={480} height={320}
            src={path+'/picture?'+query+'&owner='+task.owner+'&edition='+board.edition}
            alt={'UID '+task.owner+' 的工艺配图'}/>}
          <p>{task.caption || '等待提交素材'}</p>
        </figure>)}</div>
      </div>
      <p role="status">{board.complete ? '双方已验收，成果已锁定' :
        board.progress < 100 ? '两人提交后可验收成果' :
        mine.approved ? '我已验收，等待伙伴' : peer.approved ? '伙伴已验收，等待我' : '等待双方验收'}</p>
      {!board.complete && board.progress===100 && !editing && <fieldset disabled={busy} className={s.edit}>
        {!mine.approved && <>
          <label><input type="checkbox" checked={reviewed===board.edition}
            onChange={e=>setReviewed(e.target.checked ? board.edition : undefined)}/>我已核对第 {board.edition} 版成果</label>
          <button className="community-primary" disabled={reviewed!==board.edition}
            onClick={()=>act('approve')}>验收此版成果</button>
        </>}
        <details><summary>请伙伴修改</summary>
          <textarea aria-label="修改意见" maxLength={300} value={feedback?.text ?? ''} placeholder="具体说明需要修改的部分"
            onChange={e=>setFeedback(e.target.value ? {edition:feedback?.edition ?? board.edition,text:e.target.value} : undefined)}/>
          <small>退回伙伴的任务会清空本版验收，原素材保留供修改。</small>
          {feedback && feedback.edition !== board.edition && <p role="alert">成果已更新，请清空意见并重新核对。</p>}
          <button className="community-quiet" disabled={!feedback?.text.trim() || feedback.edition !== board.edition} onClick={()=>act('revise')}>退回伙伴任务</button>
        </details>
      </fieldset>}
      {board.complete && <Publication project={project} member={member} partner={partner} revision={revision}
        edition={board.edition} owners={board.tasks.map(t=>t.owner)}/>}
    </>}
  </section>;
}
