"use client";

import {useEffect, useState, type FormEvent} from 'react';
import {Check, LockKeyhole, Plus, X} from 'lucide-react';
import {communityRequest, CommunityError} from '@/lib/community';
import styles from './cultural-passport.module.css';

const groups = [
  ['languages', '交流语言', ['中文', '英语', '印尼语', '日语', '法语', '西班牙语']],
  ['interests', '想探索的文化', ['蓝印花布', '蜡染', '扎染', '剪纸', '陶瓷', '刺绣']],
  ['skills', '能为伙伴做什么', ['设计', '摄影', '绘画', '写作', '翻译', '手工']],
] as const;
type Field = typeof groups[number][0];
type Preferences = Record<Field, string[]> & {minutes: number; mode: string; goal: string};
type Passport = {member: string; revision: number; preferences: Preferences | null};
const endpoint = '/api/account/passport';
const modes = [['async', '分时完成'], ['sync', '同时在线'], ['either', '都可以']];
const empty = {languages: [], interests: [], skills: [], minutes: 15, mode: 'async', goal: ''};

function Tags({label, options, selected, change}: {
  label: string; options: readonly string[]; selected: string[]; change: (next: string[]) => void;
}) {
  const [input, setInput] = useState('');
  const [adding, setAdding] = useState(false);
  function add() {
    const item = input.trim();
    if (!item || selected.length >= 8) return;
    if (!selected.includes(item)) change([...selected, item]);
    setInput('');
    setAdding(false);
  }
  return <fieldset>
    <legend>{label} <small>可多选 · {selected.length}/8</small></legend>
    <div className={styles.tags}>
      {Array.from(new Set([...options, ...selected])).map(item => {
        const on = selected.includes(item);
        return <button key={item} type="button" aria-pressed={on} disabled={!on && selected.length >= 8}
          onClick={() => change(on ? selected.filter(tag => tag !== item) : [...selected, item])}>
          {on && (options.includes(item) ? <Check size={14}/> : <X size={14}/>)}{item}
        </button>;
      })}
      {!adding && selected.length < 8 && <button className={styles.more} type="button"
        aria-label={'自定义' + label} onClick={() => setAdding(true)}><Plus size={15}/>自定义</button>}
    </div>
    {adding && <div className={styles.add}>
      <input name="custom" autoFocus aria-label={'自定义' + label} maxLength={24} placeholder="添加其他选项" value={input}
        disabled={selected.length >= 8} onChange={e => setInput(e.target.value)}
        onKeyDown={e => {if (e.key === 'Enter' && !e.nativeEvent.isComposing) {e.preventDefault(); add();}}}/>
      <button type="button" disabled={!input.trim() || selected.length >= 8} onClick={add} aria-label={'添加' + label}><Plus size={18}/></button>
      <button type="button" aria-label="取消添加" onClick={() => {setAdding(false); setInput('');}}><X size={18}/></button>
    </div>}
  </fieldset>;
}

export default function CulturalPassport({member}: {member: string}) {
  const [record, setRecord] = useState<Passport>();
  const [draft, setDraft] = useState<Preferences>(empty);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    communityRequest<Passport>(endpoint, {signal: ctrl.signal}).then(data => {
      if (ctrl.signal.aborted) return;
      if (data.member !== member) throw new Error('账号已切换，请刷新页面');
      setRecord(data);
      setDraft(data.preferences ?? empty);
      setDirty(false);
    }).catch(e => {if (!ctrl.signal.aborted) setError(e.message);});
    return () => ctrl.abort();
  }, [member, attempt]);

  function update(patch: Partial<Preferences>) {
    setDraft({...draft, ...patch});
    setDirty(true);
    if (!stale) setError('');
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!record || busy || stale) return;
    if (groups.some(([key]) => !draft[key].length)) return setError('请为语言、文化和技能各选至少一项');
    if (new FormData(e.currentTarget).getAll('custom').some(value => String(value).trim())) {
      return setError('还有未添加的选项，请点击加号或清空输入框');
    }
    setBusy(true);
    setError('');
    try {
      const saved = await communityRequest<Passport>(endpoint, {method: 'PUT',
        body: JSON.stringify({member, revision: record.revision, preferences: draft})});
      setRecord(saved);
      setDraft(saved.preferences ?? empty);
      setDirty(false);
    } catch (e) {
      setStale(e instanceof CommunityError && e.status === 409);
      setError(e instanceof Error ? e.message : '保存失败，请重试');
    } finally {setBusy(false);}
  }
  return <section className={styles.passport}>
    <header><small>NEOCRAFT　 /　 CINE</small><h2>文化护照</h2>
      <p><LockKeyhole size={14}/>私密护照 · 修改后需重新授权</p>
      <a href="/cine/" target="_blank" rel="noopener noreferrer" className={styles.library}>浏览跨文化样本库 ↗</a>
    </header>
    {!record && !error && <p role="status">正在读取护照…</p>}
    {record && <form onSubmit={save}>
      <fieldset disabled={busy || stale} key={attempt}>
        {groups.map(([key,label,options]) => <Tags key={key} label={label} options={options}
          selected={draft[key]} change={items => update({[key]: items})}/>)}
        <fieldset>
          <legend>协作节奏</legend>
          <div className={styles.tags}>{modes.map(([mode,label]) => <button key={mode} type="button"
            aria-pressed={draft.mode === mode} onClick={() => update({mode})}>{label}</button>)}</div>
          <label className={styles.duration}>每天可用时间 <input aria-label="每天可用时间" type="number" required min={1} max={1440}
            value={draft.minutes || ''} onChange={e => update({minutes: Number(e.target.value)})}/> 分钟</label>
        </fieldset>
        <label className={styles.wish}>合作心愿 <small>选填</small><input className={styles.goal} maxLength={120}
          placeholder="例如，和伙伴一起做一张双语贺卡" value={draft.goal} onChange={e => update({goal:e.target.value})}/></label>
      </fieldset>
      <footer><span role="status">{dirty ? '尚未保存' : record.revision ? '已保存 · 第 ' + record.revision + ' 版' : '首次填写'}</span>
        <button type="submit" className="community-primary" disabled={busy || stale || !dirty}>{busy ? '正在保存…' : '保存护照'}</button></footer>
    </form>}
    {error && <p role="alert" className="community-error">{error} {(!record || stale) &&
      <button type="button" className="community-quiet" onClick={() => {
        setRecord(undefined); setError(''); setStale(false); setAttempt(attempt + 1);
      }}>{stale ? '放弃草稿并重新读取' : '重试'}</button>}</p>}
  </section>;
}
