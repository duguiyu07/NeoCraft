"use client";

import Link from 'next/link';
import {useCallback, useEffect, useRef, useState} from 'react';
import {Check, LockKeyhole, ShieldCheck} from 'lucide-react';
import {communityRequest, CommunityError, type Profile} from '@/lib/community';
import styles from './agent-permissions.module.css';
import CineProposal from './cine-proposal';

const base = '/api/account/agent-permissions';
const levels = [
  ['私人整理', '仅自己整理护照，不向 CINE 提供字段。'],
  ['发现机会', '只允许使用文化兴趣发现机会。'],
  ['准备协商', '允许使用选中字段准备候选方案，不提供给伙伴。'],
  ['确认后共享', '逐次确认接收人和内容，才可向指定伙伴共享。'],
  ['任务跟进', '仅限已确认的任务。目前尚未开放任务访问。'],
];
const labels = {interests:'文化兴趣',languages:'交流语言',skills:'技能',minutes:'每日可用时间',mode:'协作节奏'};
type Field = keyof typeof labels;
type Policy = {member:string; revision:number; passportRevision:number; level:string; fields:Field[]; sharedWith:string|null; matching:boolean};
type Suggestion = {id:string; nickname:string; priority:number; first:string; second:string|null;
  reason:string; contrast:string|null; idea:string};

function Matches({policy}:{policy:Policy}) {
  const [open,setOpen] = useState(false);
  const [items,setItems] = useState<Suggestion[]>();
  const [error,setError] = useState('');
  const {member,revision,passportRevision} = policy;
  useEffect(() => {
    if (!open) return;
    let ctrl:AbortController|undefined;
    let timer:number;
    async function refresh() {
      clearTimeout(timer);
      ctrl?.abort();
      const request = new AbortController();
      ctrl = request;
      try {
        const data = await communityRequest<Suggestion[]>(base + '/matches?member=' + member +
          '&revision=' + revision + '&passportRevision=' + passportRevision,{signal:request.signal});
        if (request.signal.aborted) return;
        setItems(data);
        timer = window.setTimeout(refresh,5000);
      } catch (e) {
        if (request.signal.aborted) return;
        setItems(undefined);
        setOpen(false);
        setError(e instanceof Error ? e.message : '请重新核对匹配授权');
      }
    }
    void refresh();
    window.addEventListener('focus',refresh);
    return () => {clearTimeout(timer);ctrl?.abort();window.removeEventListener('focus',refresh);};
  },[open,member,revision,passportRevision]);
  return <section aria-label="跨文化匹配" className={styles.matches}>
    <h3>跨文化匹配</h3>
    <small>优先推荐有跨文化对读依据的伙伴，再展示共同主题。最多显示五人。</small>
    <div className={styles.actions}><button className="community-quiet" onClick={() => {
      setError('');setItems(undefined);setOpen(!open);
    }}>{open ? '收起推荐' : '寻找合作伙伴'}</button>
      <Link href="/cine/" target="_blank" rel="noreferrer">查看对读依据 ↗</Link></div>
    {error && <p role="alert">{error}</p>}
    {open && !items && <p role="status">正在核对双方授权…</p>}
    {open && items?.length === 0 && <p role="status">暂无可推荐的伙伴。目前只收录织物防染样本。</p>}
    {items?.map(item => <article key={item.id}>
      <small>{item.priority === 2 ? '跨文化对读' : '共同主题'}</small>
      <h4><Link href={'/profile/' + item.id + '/'}>{item.nickname} ↗</Link></h4>
      <b>{item.first}{item.second && ' × ' + item.second}</b>
      <p>{item.reason}</p>{item.contrast && <p>{item.contrast}</p>}
      <p className={styles.idea}>{item.idea}</p>
    </article>)}
  </section>;
}
type Values = Partial<Record<Field,string[]|number|string>>;
const modes:Record<string,string> = {sync:'同时在线',async:'分时完成',either:'都可以'};
function Summary({values}:{values:Values}) {
  return <dl className={styles.summary}>{(Object.keys(labels) as Field[]).filter(k => k in values).map(key => {
    const v = values[key];
    return <div key={key}><dt>{labels[key]}</dt><dd>{Array.isArray(v) ? v.join('、') :
      key === 'mode' ? modes[String(v)] : v + ' 分钟'}</dd></div>;
  })}</dl>;
}

export function SharedPassport({owner}:{owner:string}) {
  const [values,setValues] = useState<Values>();
  const [notice,setNotice] = useState('');
  const seq = useRef(0);
  const load = useCallback(async () => {
    const id = ++seq.current;
    try {
      const result = await communityRequest<Values>(base + '/shared/' + owner);
      if (id === seq.current) {setValues(result);setNotice('');}
    } catch (e) {
      if (id === seq.current) {
        setValues(undefined);
        setNotice(e instanceof CommunityError && e.status === 403 ? '暂无对你生效的共享授权' : '暂时无法读取，请重试');
      }
    }
  },[owner]);
  useEffect(() => {
    if (!values) return;
    const timer = window.setInterval(load,5000);
    window.addEventListener('focus',load);
    return () => {clearInterval(timer);window.removeEventListener('focus',load);};
  },[values,load]);
  return <section className={styles.shared}>
    <button className="community-quiet" onClick={() => {
      if (values) {seq.current++;setValues(undefined);} else void load();
    }}>{values ? '收起共享资料' : '查看对方分享给我的资料'}</button>
    {values && <Summary values={values}/>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}

export default function AgentPermissions({member}:{member:string}) {
  const [policy,setPolicy] = useState<Policy>();
  const [level,setLevel] = useState('L0');
  const [fields,setFields] = useState<Field[]>([]);
  const [matching,setMatching] = useState(false);
  const [recipient,setRecipient] = useState('');
  const [review,setReview] = useState<{values:Values; partner?:Profile['author']}>();
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [attempt,setAttempt] = useState(0);
  const seq = useRef(0);
  function apply(p:Policy) {
    setPolicy(p);setLevel(p.level);setFields(p.fields);setMatching(p.matching);setReview(undefined);setRecipient('');
  }
  useEffect(() => {
    const ctrl = new AbortController();
    communityRequest<Policy>(base,{signal:ctrl.signal}).then(p => {
      if (ctrl.signal.aborted) return;
      if (p.member !== member) throw Error('账号已切换，请刷新');
      apply(p);
    }).catch(e => {if (!ctrl.signal.aborted) setError(e.message);});
    return () => ctrl.abort();
  },[member,attempt]);

  // Recheck on returning to a tab. A newer grant must not be overwritten by an old draft.
  useEffect(() => {
    if (!policy || busy) return;
    const ctrl = new AbortController();
    const refresh = async () => {
      try {
        const latest = await communityRequest<Policy>(base,{signal:ctrl.signal});
        if (ctrl.signal.aborted) return;
        if (latest.member !== member) throw Error('账号已切换，请刷新');
        if (latest.revision !== policy.revision || latest.passportRevision !== policy.passportRevision) {
          apply(latest);
          setError('');
          setMessage('护照或授权已经更新，已重新读取');
        }
      } catch (e) {
        if (!ctrl.signal.aborted) {
          setReview(undefined);
          setError(e instanceof Error ? e.message : '请重新读取');
        }
      }
    };
    window.addEventListener('focus',refresh);
    return () => {ctrl.abort();window.removeEventListener('focus',refresh);};
  },[policy,busy,member]);

  const changed = policy && (level !== policy.level || fields.join() !== policy.fields.join() || matching !== policy.matching);
  function resetReview() {setError('');setMessage('');setReview(undefined);}
  async function run(action:'save'|'revoke'|'preview'|'review'|'share') {
    if (!policy || busy) return;
    const id = ++seq.current;
    const {revision,passportRevision} = policy;
    const stamp = {member,revision,passportRevision};
    setBusy(true);resetReview();
    try {
      if (action === 'preview' || action === 'review') {
        const purpose = policy.level === 'L1' ? 'discover' : 'negotiate';
        const values = await communityRequest<Values>(base + '/context/' + purpose +
          '?member=' + member + '&revision=' + revision + '&passportRevision=' + passportRevision);
        const partner = action === 'review' ?
          (await communityRequest<Profile>('/api/profiles/' + recipient)).author : undefined;
        if (id === seq.current) setReview({values,partner});
      } else {
        if (action === 'share' && !review?.partner) return;
        const next = action === 'share'
          ? await communityRequest<Policy>(base + '/share',{method:'POST',
              body:JSON.stringify({...stamp,recipient:review?.partner?.id,confirmed:true})})
          : await communityRequest<Policy>(base,{method:'PUT',body:JSON.stringify({...stamp,
              level:action === 'revoke' ? 'L0' : level,fields:action === 'revoke' ? [] : fields,
              matching:action !== 'revoke' && matching})});
        if (id !== seq.current) return;
        apply(next);
        setMessage(next.level === 'L0' ? '已撤销全部授权' : action === 'share' ? '已确认共享' : '授权已保存，旧共享已失效');
      }
    } catch (e) {
      if (id === seq.current) setError(e instanceof Error ? e.message : '操作失败，请重试');
    } finally {if (id === seq.current) setBusy(false);}
  }
  return <section className={styles.panel}>
    <header><small>NEOCRAFT　 /　 CINE</small><h2>智能体授权</h2>
      <p><ShieldCheck size={16}/>{policy ? '当前生效 · ' + policy.level + ' ' + levels[Number(policy.level[1])][0] : '正在核对授权'}</p>
    </header>
    {policy && !policy.passportRevision && <p>请先填写并保存<Link href="/mine/?view=passport">文化护照</Link>。</p>}
    {policy && policy.passportRevision > 0 && <>
      <div className={styles.bar}><span>{policy.sharedWith ? '已共享给 UID ' + policy.sharedWith : '尚未向伙伴共享'}</span>
        {policy.level !== 'L0' && <button disabled={busy} onClick={() => run('revoke')}>撤销全部授权</button>}</div>
      <fieldset disabled={busy}>
        <legend>允许智能体做到哪一步？</legend>
        <small>选定的等级包含较低等级的能力。发消息、加入任务和公开作品仍须单独确认。</small>
        {levels.map(([name,detail],i) => <button key={name} className={styles.level} aria-pressed={level==='L'+i}
          onClick={() => {
            const next = 'L'+i;
            if (next === level) return;
            resetReview();setLevel(next);
            if (i === 0) setMatching(false);
            setFields(i === 0 ? [] : i === 1 ? ['interests'] : fields);
          }}>
          <b>L{i}</b><span>{name}<small>{detail}</small></span>{level==='L'+i && <Check size={18}/>}
        </button>)}
        {level !== 'L0' && <>
          <h3>允许使用的护照字段</h3>
          <div className={styles.fields}>{(Object.keys(labels) as Field[]).map(k =>
            <label key={k}><input type="checkbox" checked={fields.includes(k)} disabled={level === 'L1'}
              onChange={() => {resetReview();if (k==='interests') setMatching(false);
                setFields(fields.includes(k)?fields.filter(f=>f!==k):[...fields,k]);}}/>{labels[k]}</label>)}</div>
          <small>发现机会只用已授权的文化兴趣。合作心愿始终保密。更改护照或权限后，原伙伴不能再读取。</small>
          {fields.includes('interests') && <div className={styles.opt}>
            <label><input type="checkbox" checked={matching} onChange={e => {
              resetReview();setMatching(e.target.checked);
            }}/>加入双向匹配</label>
            <small>保存后，其他参加者可能看到你的公开昵称、主页及相关工艺，并据此推测兴趣。不会提供原始护照。取消勾选并保存即可退出。每次保存都会取消之前的指定共享。</small>
          </div>}
        </>}
        <div className={styles.actions}>
          <button className="community-primary" disabled={!changed || (level !== 'L0' && !fields.length)} onClick={() => run('save')}>保存授权</button>
          {!changed && level !== 'L0' && <button className="community-quiet" onClick={() => run('preview')}>预览可用资料</button>}
        </div>
        {!changed && level >= 'L3' && <div className={styles.share}>
          <h3>指定一位伙伴</h3><small>确认后，对方可从你的主页读取以下资料。双方互相共享文化兴趣后，任一方可用双方已共享的资料生成合作提案。再次共享或更改授权会使旧提案和项目无法访问。撤销不能收回对方已保存的副本。</small>
          <div className={styles.actions}><input aria-label="伙伴 UID" placeholder="伙伴 UID" inputMode="numeric" maxLength={18}
            value={recipient} onChange={e => {resetReview();setRecipient(e.target.value.trim());}}/>
            <button className="community-quiet" disabled={!/^[1-9][0-9]{0,17}$/.test(recipient) || recipient===member}
              onClick={() => run('review')}>核对伙伴与资料</button></div></div>}
        {review && <div className={styles.review}>
          <strong>{review.partner ? review.partner.nickname + ' · UID ' + review.partner.id : '智能体可用资料'}</strong>
          <Summary values={review.values}/>
          {review.partner && <button className="community-primary" onClick={() => run('share')}>确认共享给这位伙伴</button>}
        </div>}
      </fieldset>
      {!changed && !busy && policy.sharedWith && policy.fields.includes('interests') &&
        <CineProposal key={member + '-' + policy.revision} member={member} partner={policy.sharedWith} revision={policy.revision}/>}
      {!changed && policy.matching && !busy && <Matches key={member + '-' + policy.revision} policy={policy}/>}
      <p className={styles.note}><LockKeyhole size={15}/>此处只管理 CINE。原有导览记忆独立管理。</p>
    </>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="community-error">{error} <button className="community-quiet" onClick={() => {
      resetReview();setPolicy(undefined);setAttempt(attempt+1);
    }}>重新读取</button></p>}
  </section>;
}
