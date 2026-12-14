"use client";

import {useState} from 'react';
import {type Metadata, type Province} from '@/lib/content';

export function Input({name, value, onChange, type = 'text', required = false, list, placeholder, maxLength}: {
  name: string; value?: string | null; onChange: (value: string) => void;
  type?: string; required?: boolean; list?: string; placeholder?: string; maxLength?: number;
}) {
  return <label>{name}<input type={type} value={value ?? ''} onChange={event => onChange(event.target.value)}
    required={required} list={list} placeholder={placeholder} maxLength={maxLength}/></label>;
}

export function list(value: string) {
  return [...new Set(value.split(/[,，、\n]/).map(word => word.trim()).filter(Boolean))];
}

export function MetadataForm({data, update, provinces, saved, point, setPoint}: {
  data: Metadata; update: (patch: Partial<Metadata>) => void; provinces: Province[]; saved: boolean;
  point: string; setPoint: (point: string) => void;
}) {
  const nullable = (key: keyof Metadata) => (value: string) => update({[key]: value || null});
  return <section className="guide-admin-card">
    <h2>元数据</h2>
    <div className="admin-fields">
      {!saved ? <>
        <Input name="网址标识（小写字母、数字和连字符）" value={data.slug} onChange={value => update({slug: value})} required maxLength={96}/>
      </> : <p className="admin-filepath">{data.type}/{data.slug}</p>}
      <Input name="文章标题" value={data.title} onChange={value => update({title: value})} required maxLength={200}/>
      <label className="admin-field-wide">摘要<textarea value={data.summary} onChange={event => update({summary: event.target.value})} rows={3} maxLength={2000}/></label>
      <DelimitedInput name="标签" values={data.tags} onChange={values => update({tags: values})}/>
      <DelimitedInput name="导览别名" values={data.aliases} onChange={values => update({aliases: values})}/>
        <Input name="城市" value={data.city} onChange={nullable('city')}/>
        <Input name="经度、纬度" value={point} onChange={setPoint} placeholder="例如 119.14, 28.07"/>
        <label>省级地区<select value={data.provinceCode ?? ''} onChange={event => update({provinceCode: event.target.value || null})}>
          <option value="">请选择</option>{provinces.map(province => <option key={province.id} value={province.id}>{province.name}</option>)}
        </select></label>
        <Input name="名录级别" value={data.level} onChange={nullable('level')}/>
        <Input name="日期" value={data.date} onChange={nullable('date')} placeholder="例如 2025年5月9日至10日"/>
        <Input name="国家" value={data.country} onChange={nullable('country')}/>
        <Input name="大洲" value={data.continent} onChange={nullable('continent')}/>
        <DelimitedInput name="关联帖子网址标识" values={data.relatedHeritage} onChange={values => update({relatedHeritage: values})}/>
      <Input name="生效日期" value={data.effectiveDate} type="date" onChange={nullable('effectiveDate')}/>
    </div>
  </section>;
}

function DelimitedInput({name, values, onChange}: {name: string; values: string[]; onChange: (values: string[]) => void}) {
  const [text, setText] = useState(values.join('，'));
  return <label>{name}<input value={text} placeholder="用逗号分隔" onChange={event => {
    setText(event.target.value); onChange(list(event.target.value));
  }}/></label>;
}


