"use client";

import {useState} from 'react';
import {Plus} from 'lucide-react';
import {adminData, adminJson} from '@/lib/admin-client';
import {useData, Loading, Modal} from './admin-ui';
import type {Directory} from './community-admin';

const basic = {canLogin:'允许登录前台', official:'显示官方徽章', canPost:'允许发帖', canComment:'允许评论', canBeFollowed:'允许被关注'};
const staff = {
  canModerate:'审核贴文', canEdit:'编辑帖子', canPublish:'发布及下架帖子',
  canUsers:'管理用户', canGroups:'管理用户组权限', canStats:'查看访问统计', canChats:'查看脱敏会话', canAgent:'配置 Agent',
};
type Key = keyof typeof basic | keyof typeof staff | 'canAdmin';
type Policy = {id: number; name: string; revision: number; dailyTokens:number} & Record<Key, boolean>;
type Rules = {policies: Policy[]; directory: Directory; targets: {managerId: number; authorGroupId: number}[]};

export function GroupAdmin() {
  const list = useData<Rules>('groups');
  const [selected, select] = useState(0);
  const [dialog, show] = useState<'create' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [dirty, setDirty] = useState(false);
  const rules = list.data;
  if (!rules) return <main className="guide-admin"><Loading {...list}/></main>;
  const {groups} = rules.directory;
  const active = rules.policies.find(p => p.id === selected) ?? rules.policies[0];
  const current = groups.find(g => g.id === active.id)!;

  const discard = () => !dirty || window.confirm('放弃尚未保存的权限修改？');
  async function change(action: 'save' | 'create' | 'delete', data: object) {
    setBusy(true); setError(''); setMessage('');
    try {
      if (action === 'create') {
        select(await adminData<number>('groups', adminJson('POST', data)));
        setMessage('已创建用户组，当前仅开放基本权限。');
      } else if (action === 'delete') {
        await adminData('groups/' + active.id, {method:'DELETE'});
        select(0); setMessage('已删除空用户组');
      } else {
        await adminData('groups/' + active.id, adminJson('PUT', data));
        setMessage(active.name + ' 的权限已保存');
      }
      show(null); setDirty(false); list.reload();
    } catch (e) { setError((e as Error).message); }
    finally {setBusy(false);}
  }
  return <main className="guide-admin content-admin">
    <header className="guide-admin-header"><h1>用户组权限</h1>
      <button className="admin-primary" disabled={busy} onClick={() => {if (discard()) {show('create'); setError('');}}}><Plus size={15}/>创建用户组</button>
    </header>
    <div className="manage-groups">
      <section className="manage-box manage-group-list" aria-label="选择用户组">
        {groups.map(group => <button key={group.id} aria-pressed={active.id === group.id} disabled={busy}
          onClick={() => {if (active.id !== group.id && discard()) {
            select(group.id); setError(''); setMessage(''); setDirty(false);
          }}}>{group.name}<span>{group.size} 人</span></button>)}
      </section>
      <section className="manage-box manage-rules">
        <header><h2>{active.name}</h2>
          <span>{current.size} 人</span>
          {active.id !== 1 && !current.size && <button className="danger" onClick={() => {setError(''); show('delete');}}>删除空组</button>}
        </header>
        <Permissions key={active.id+":"+active.revision} original={active} rules={rules} disabled={busy}
          dirty={dirty} onDirty={value => {setDirty(value); setMessage('');}} save={data => void change('save', data)}/>
        {message && <p role="status">{message}</p>}
        {!dialog && error && <p role="alert">{error}</p>}
      </section>
    </div>
    {dialog && <Modal title={dialog === 'create' ? '创建用户组' : '删除空组'} close={() => {if (!busy) {show(null); setError('');}}}>
      <form onSubmit={event => {event.preventDefault(); void change(dialog, Object.fromEntries(new FormData(event.currentTarget)));}}>
        {dialog === 'create' ? <label>用户组名称<input name="name" maxLength={40} required/></label> : <p>确认删除「{active.name}」并移除相关审核范围？</p>}
        {error && <p role="alert">{error}</p>}
        <div className="manage-actions"><button type="button" disabled={busy} onClick={() => {show(null); setError('');}}>取消</button>
          <button className="admin-primary" disabled={busy}>{dialog === 'create' ? '创建' : '确认删除'}</button></div>
      </form>
    </Modal>}
  </main>;
}

function Permissions({original, rules, disabled, dirty, onDirty, save}: {
  original: Policy; rules: Rules; disabled: boolean; dirty: boolean; onDirty: (value: boolean) => void; save: (data: object) => void;
}) {
  const initial = rules.targets.filter(t => t.managerId === original.id).map(t => t.authorGroupId);
  const [policy, set] = useState(original);
  const [targets, update] = useState(initial);
  const checkbox = (key: Key, label: string) => {
    return <label key={key}><input type="checkbox" checked={policy[key]}
      onChange={event => {set({...policy, [key]:event.target.checked}); onDirty(true);}}/>{label}</label>;
  };
  return <form onSubmit={event => {event.preventDefault(); save({policy, targets});}}>
    <fieldset disabled={disabled}>
      <section><h3>基本权限</h3><div className="manage-checks">
        {Object.entries(basic).map(([key, label]) => checkbox(key as Key, label))}</div>
        {!policy.canLogin && <p className="danger">前台登录已关闭。{policy.id === 1 && '新用户也将无法注册。'}</p>}
      </section>
      <section><h3>Neo · 账号额度</h3>
        <label>每人每日 Token <input type="number" min={0} max={100000000} step={1} required
          defaultValue={original.dailyTokens} onChange={e=>{set({...policy,dailyTokens:e.target.valueAsNumber});onDirty(true);}}/></label>
        <p>输入与输出合计，北京时间每天零点重置。0 关闭模型对话。换组保留当日用量。</p>
      </section>
      <section><h3>后台访问</h3>{checkbox('canAdmin','允许进入后台')}
        {policy.id === 1 && <p className="danger">新注册用户会继承此组全部权限，包括已开放的后台权限。</p>}
        {!policy.canAdmin && <p>后台登录已关闭，以下授权暂不生效，设置会保留。</p>}
      </section>
        <section><h3>后台功能</h3><div className="manage-checks">
          {Object.entries(staff).map(([key,label]) => checkbox(key as Key,label))}
        </div></section>
        {policy.canModerate && <section><h3>贴文审核范围</h3>
          <p>可查看、下架和恢复以下用户组的贴文。私密贴文仅显示已有的下架记录。</p>
          <div className="manage-checks">{rules.directory.groups.map(g => <label key={g.id}>
            <input type="checkbox" checked={targets.includes(g.id)} onChange={event => {
              update(event.target.checked ? [...targets, g.id] : targets.filter(id => id !== g.id)); onDirty(true);
            }}/>{g.name}</label>)}</div>
          {!targets.length && <p>未选择用户组，审核列表将为空。</p>}
        </section>}

    </fieldset>
    <div className="manage-actions"><button type="button" disabled={disabled || !dirty}
      onClick={() => {set(original); update(initial); onDirty(false);}}>撤销修改</button>
      <button type="submit" disabled={disabled || !dirty} className="admin-primary">保存权限</button></div>
  </form>;
}
