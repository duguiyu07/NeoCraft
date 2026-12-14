"use client";

import {ProfileFields, readProfile, type ProfileOptions} from './profile-fields';
import {useState} from 'react';
import {adminData, adminJson} from '@/lib/admin-client';
import {profilePath, type ProfileSettingsData} from '@/lib/community';
import {useData, Loading, Modal, Pager, dateTime} from './admin-ui';

type Group = {id: number; name: string; size: number; canAdmin: boolean; canLogin: boolean};
export type Directory = {groups: Group[]; administrator: boolean; viewerId: string};
type Member = {id: string; username: string; nickname: string | null; groupId: number; createdAt: number; official: boolean};
type Selection = {user: Member; assign: boolean};

export function MemberAdmin() {
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('');
  const [page, setPage] = useState(0);
  const [reset, setReset] = useState<Member>();
  const [selected, select] = useState<Selection | null>(null);
  const [message, setMessage] = useState('');
  const directory = useData<Directory>('members/directory');
  const list = useData<{items: Member[]; total: number}>('members?' + new URLSearchParams({
    q, groupId: group || '0', page: String(page),
  }), 180);
  const data = directory.data;
  return <main className="guide-admin content-admin">
    <header className="guide-admin-header"><h1>用户管理</h1></header>
    {!data ? <Loading {...directory}/> : <section className="manage-box">
      <div className="manage-filter">
        <input type="search" aria-label="搜索用户" placeholder="账号、昵称或用户 ID" maxLength={100} value={q}
          onChange={event => {setQ(event.target.value); setPage(0); setMessage('');}}/>
        <select aria-label="按用户组筛选" value={group} onChange={event => {setGroup(event.target.value); setPage(0); setMessage('');}}>
          <option value="">全部用户组</option>
          {data.groups.map(g => <option key={g.id} value={g.id}>{g.name}（{g.size}）</option>)}
        </select>
        <button onClick={() => {setGroup(''); setQ(''); setPage(0); setMessage('');}}>重置</button>
      </div>
      {message && <p role="status">{message}</p>}
      {!list.data ? <Loading {...list}/> : <>
        <div className="manage-scroll"><table className="manage-table">
          <thead><tr><th>账号</th><th>昵称</th><th>用户组</th><th>登录权限</th><th>注册时间</th><th>操作</th></tr></thead>
          <tbody>{list.data.items.map(user => {
            const current = data.groups.find(g => g.id === user.groupId);
            const edit = data.administrator || (!current?.canAdmin);
            return <tr key={user.id}>
              <td>UID {user.id} · {user.username}{user.official && '（官方）'}{user.id === data.viewerId && '（我）'}</td>
              <td>{user.nickname || '—'}</td><td>{current?.name}</td>
              <td><span className={'state ' + (current?.canLogin ? 'published' : 'unlisted')}>{current?.canLogin ? '允许' : '禁止'}</span></td>
              <td>{dateTime(user.createdAt)}</td>
              <td><button onClick={() => select({user, assign: false})}>{edit ? '查看 / 编辑' : '查看'}</button>
                {edit && <button onClick={() => select({user, assign: true})}>调整用户组</button>}
                {data.administrator && user.id !== data.viewerId && <button onClick={() => setReset(user)}>重置密码</button>}</td>
            </tr>;
          })}</tbody>
        </table></div>
        {!list.data.total && <p>没有符合条件的用户</p>}
        <Pager page={page} total={list.data.total} change={setPage}/>
      </>}
      {reset && <PasswordReset user={reset} close={() => setReset(undefined)} saved={() => {
        setMessage(reset.username + ' 的密码已重置，原登录已失效'); setReset(undefined);
      }}/>}
      {selected && <UserDialog {...selected} directory={data} close={() => select(null)} saved={() => {
        setMessage(selected.user.username + (selected.assign ? ' 的用户组已调整' : ' 的资料已保存'));
        if (page && (group || q) && list.data?.items.length === 1) setPage(page - 1);
        select(null); list.reload(); directory.reload();
      }}/>}
    </section>}
  </main>;
}

function PasswordReset({user, close, saved}: {user: Member; close: () => void; saved: () => void}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <Modal title={'重置密码 · ' + user.username} close={() => {if (!busy) close();}}>
    <p>UID {user.id} · 确认后此账号将在所有设备上退出登录。</p>
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      const values = new FormData(event.currentTarget);
      const password = values.get('password'), confirmPassword = values.get('confirmPassword');
      if (password !== confirmPassword) {setError('两次输入的密码不一致'); return;}
      setBusy(true);
      try {
        await adminData('members/'+user.id+'/password', adminJson('PUT', {password, confirmPassword}));
        saved();
      } catch (e) {setError((e as Error).message);setBusy(false);}
    }}>
      <fieldset className="manage-fields" disabled={busy}>
        <label>新密码<input type="password" name="password" required minLength={8} maxLength={128} autoComplete="new-password"/></label>
        <label>确认密码<input type="password" name="confirmPassword" required minLength={8} maxLength={128} autoComplete="new-password"/></label>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="manage-actions"><button type="button" disabled={busy} onClick={close}>取消</button>
        <button className="admin-primary" disabled={busy}>确认重置</button></div>
    </form>
  </Modal>;
}

function UserDialog({user, assign, directory, close, saved}: Selection & {directory: Directory; close: () => void; saved: () => void}) {
  const url = 'members/' + user.id;
  const [group, setGroup] = useState(user.groupId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = directory.groups.find(g => g.id === user.groupId);
  const next = directory.groups.find(g => g.id === group);
  const canEdit = directory.administrator || (!current?.canAdmin);
  async function save(profile?: ProfileSettingsData) {
    setBusy(true); setError('');
    try {
      await adminData(profile ? url + '/profile' : url, adminJson('PUT', profile ?? {groupId: group, previousGroupId: user.groupId}));
      saved();
    } catch (e) {setError((e as Error).message); setBusy(false);}
  }
  return <Modal title={(assign ? '调整用户组 · ' : '用户资料 · ') + user.username} close={() => {if (!busy) close();}}>
    {assign ? <>
      <label>用户组<select value={group} onChange={e => setGroup(Number(e.target.value))}>
        {directory.groups.filter(g => directory.administrator || !g.canAdmin).map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select></label>
      {next?.canAdmin && <p>该组可进入后台，确认授权前请核对组权限。</p>}
      {!next?.canLogin && <p>该组禁止登录，用户的现有会话将立即结束。</p>}
      <div className="manage-actions"><button disabled={busy} onClick={close}>取消</button>
        <button disabled={busy || group === user.groupId} className="admin-primary" onClick={() => void save()}>确认调整</button></div>
    </> : <>
      <p>{current?.name} · 注册于 {dateTime(user.createdAt)} · <a href={profilePath(user.id)} target="_blank" rel="noreferrer">公开主页 ↗</a>
        <small>ID {user.id}</small></p>
      <ProfileForm url={url} disabled={busy || !canEdit} save={save} close={close}/>
    </>}
    {error && <p role="alert">{error}</p>}
  </Modal>;
}

function ProfileForm({url, disabled, save, close}: {url: string; disabled: boolean; save: (p: ProfileSettingsData) => void; close: () => void}) {
  const profile = useData<ProfileSettingsData>(url + '/profile');
  const options = useData<ProfileOptions>('members/profile-options');
  const p = profile.data;
  if (!options.data) return <Loading {...options}/>;
  if (!p) return <Loading {...profile}/>;
  return <form onSubmit={event => {
    event.preventDefault();
    save(readProfile(event.currentTarget, p));
  }}>
    <fieldset className="manage-fields" disabled={disabled}>
      <ProfileFields profile={p} options={options.data}/>
    </fieldset>
    <div className="manage-actions"><button type="button" onClick={close}>关闭</button>
      {!disabled && <button className="admin-primary" type="submit">保存资料</button>}</div>
  </form>;
}
