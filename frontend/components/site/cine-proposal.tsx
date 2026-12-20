'use client';

import {useEffect, useState} from 'react';
import {communityRequest} from '@/lib/community';
import s from './cine-proposal.module.css';
import CineWorkspace from './cine-workspace';

type Pair = {member:string; partner:string; revision:number};
type Proposal = {
  id:string; first:string; second:string; state:'pending'|'active'|'declined'; projectId:string|null;
  firstAccepted:boolean; secondAccepted:boolean;
  plan:{topic:string; reason:string; outcome:string; firstRole:string; secondRole:string;
    language:string; rhythm:string; dailyMinutes:number; days:number; basis:string};
};
const path = '/api/account/cine-proposal';

export default function CineProposal({member,partner,revision}:Pair) {
  const [view,setView] = useState<Proposal>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [checked,setChecked] = useState(false);
  const id = view?.id;
  useEffect(() => {
    if (!id || busy) return;
    const params = new URLSearchParams({member,partner,revision:String(revision)});
    let ctrl:AbortController | undefined;
    let timer:number;
    async function refresh() {
      clearTimeout(timer);
      ctrl?.abort();
      const request = new AbortController();
      ctrl = request;
      try {
        const result = await communityRequest<{proposal?:Proposal}>(path + '?' + params,{signal:request.signal});
        if (request.signal.aborted) return;
        if (result.proposal?.id !== id) throw Error('提案已变化，请重新协商');
        setView(result.proposal);
        timer = window.setTimeout(refresh,5000);
      } catch (e) {
        if (request.signal.aborted) return;
        setView(undefined);
        setChecked(false);
        setError(e instanceof Error ? e.message : '无法核对授权');
      }
    }
    timer = window.setTimeout(refresh,5000);
    window.addEventListener('focus',refresh);
    return () => {clearTimeout(timer);ctrl?.abort();window.removeEventListener('focus',refresh);};
  },[member,partner,revision,id,busy]);

  async function submit(confirmed?:boolean) {
    if (busy || (confirmed === true && !checked)) return;
    setBusy(true);
    setError('');
    try {
      const result = await communityRequest<Proposal>(confirmed === undefined ? path : path + '/decision',{
        method:'POST',body:JSON.stringify({member,partner,revision,proposalId:id,confirmed}),
      });
      setView(result);
    } catch (e) {
      setView(undefined);
      setError(e instanceof Error ? e.message : '暂时无法协商');
    } finally {
      setChecked(false);
      setBusy(false);
    }
  }
  const mineFirst = view?.first === member;
  const accepted = mineFirst ? view?.firstAccepted : view?.secondAccepted;
  const peerAccepted = mineFirst ? view?.secondAccepted : view?.firstAccepted;
  const plan = view?.plan;
  return <section className={s.box} aria-label="双智能体协商">
    <h3>双智能体协商</h3>
    <small>与 UID {partner} 互相共享文化兴趣后，双方的智能体可以使用已共享字段生成一份共同提案。双方分别确认后才会建项。修改护照或授权将停止访问旧提案和项目。</small>
    {!view && <button className="community-primary" disabled={busy}
      onClick={() => submit()}>协商或查看提案</button>}
    {error && <p role="alert">{error}</p>}
    {view && plan && <article>
      <small>合作提案　/　{view.id.slice(0,8)}</small>
      <h4>{plan.topic}</h4>
      <p>{plan.reason}</p>
      <p className={s.outcome}>{plan.outcome}</p>
      <dl>
        <dt>我的分工</dt><dd>{mineFirst ? plan.firstRole : plan.secondRole}</dd>
        <dt>伙伴分工</dt><dd>{mineFirst ? plan.secondRole : plan.firstRole}</dd>
        <dt>交流语言</dt><dd>{plan.language}</dd>
        <dt>协作节奏</dt><dd>{plan.rhythm}</dd>
        <dt>预计用时</dt><dd>每人每天 {plan.dailyMinutes} 分钟，共 {plan.days} 天</dd>
      </dl>
      <small>{plan.basis}</small>
      {view.state === 'active' ? <p role="status">双方已确认，合作项目已建立<br/>项目编号 {view.projectId}</p>
        : view.state === 'declined' ? <p role="status">提案已终止，未建立项目。重新指定共享后可再次协商。</p>
        : <>
          <p role="status">{accepted ? '我已确认，等待伙伴确认' : peerAccepted ? '伙伴已确认，等待我确认' : '等待双方确认'}</p>
          {!accepted && <label><input type="checkbox" checked={checked} disabled={busy}
            onChange={e => setChecked(e.target.checked)}/>我已阅读并同意这份分工与安排</label>}
          <div className={s.actions}>
            {!accepted && <button className="community-primary" disabled={!checked || busy}
              onClick={() => submit(true)}>确认这份提案</button>}
            <button className="community-quiet" disabled={busy} onClick={() => submit(false)}>
              {accepted ? '撤回并终止提案' : '拒绝提案'}</button>
          </div>
        </>}
    </article>}
    {view?.state === 'active' && view.projectId && <CineWorkspace key={view.projectId}
      project={view.projectId} member={member} partner={partner} revision={revision}/>}
  </section>;
}
