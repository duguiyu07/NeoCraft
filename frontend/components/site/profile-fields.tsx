"use client";

import {useState} from 'react';
import type {ProfileSettingsData} from '@/lib/community';

export type ProfileOptions = {countries: string[]; regions: Record<string, string[]>; genders: string[]; today: string};

export function ProfileFields({profile, options}: {profile: ProfileSettingsData; options: ProfileOptions}) {
  const {countries, regions, genders, today} = options;
  const [country, setCountry] = useState(countries.includes(profile.country || '') ? profile.country! : '');
  const [region, setRegion] = useState(profile.region || '');
  const areas = regions[country] || [];
  const legacy = (profile.gender && !genders.includes(profile.gender)) ||
    (profile.country && !countries.includes(profile.country)) ||
    (profile.region && !regions[profile.country || '']?.includes(profile.region));
  return <>
    <section className="profile-settings-fields">
      <label>昵称<input name="nickname" defaultValue={profile.nickname ?? ''} maxLength={60}/></label>
      <label>性别<select name="gender" defaultValue={profile.gender ?? ''}>
        <option value="">未设置</option>{genders.map(g => <option key={g}>{g}</option>)}
      </select></label>
      <label className="profile-settings-bio">个人简介<textarea name="bio" defaultValue={profile.bio ?? ''} maxLength={500} rows={3}/></label>
    </section>
    <section className="profile-settings-fields profile-private">
      <h3>个人信息</h3>
      <small>以下信息不会在个人主页展示。</small>
      {legacy && <small>部分原有资料不在选项中，请重新选择。保存后未选择的项目将留空。</small>}
      <label>生日<input type="date" name="birthday" min="1900-01-01" max={today} defaultValue={profile.birthday ?? ''}/></label>
      <label>邮箱<input type="email" name="email" defaultValue={profile.email ?? ''} maxLength={254}/></label>
      <label>手机号<input type="tel" name="phone" defaultValue={profile.phone ?? ''} maxLength={40} pattern="[+0-9\(\) \-]{5,40}" title="请输入电话号码"/></label>
      <label>国家或地区<select name="country" value={country} onChange={e => {setCountry(e.target.value); setRegion('');}}>
        <option value="">未设置</option>{countries.map(c => <option key={c}>{c}</option>)}
      </select></label>
      <label>地区<select name="region" value={areas.includes(region) ? region : ''} disabled={!areas.length}
        onChange={e => setRegion(e.target.value)}>
        <option value="">{!country ? '请先选择国家或地区' : areas.length ? '未设置' : '暂无下级地区'}</option>
        {areas.map(a => <option key={a}>{a}</option>)}
      </select></label>
      <label>常用地址<input name="address" defaultValue={profile.address ?? ''} maxLength={300}/></label>
    </section>
  </>;
}

export function readProfile(form: HTMLFormElement, profile: ProfileSettingsData) {
  const data = new FormData(form);
  const field = (key: string) => String(data.get(key) || '').trim() || null;
  return {...profile, nickname: field('nickname'), bio: field('bio'), phone: field('phone'), email: field('email'),
    birthday: field('birthday'), country: field('country'), region: field('region'), gender: field('gender'), address: field('address')};
}
