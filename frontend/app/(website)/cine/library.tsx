'use client';

import Swatch from './swatch';
import {useState} from 'react';
import {Download, ArrowUpRight, Search} from 'lucide-react';
import data from '@/public/data/cine-v1.json';
import s from './library.module.css';

const {samples, comparisons} = data;
const methods = [...new Set(samples.map(item => item.method))];
const byId = new Map(samples.map(item => [item.id, item]));
const normalize = (text: string) => text.normalize('NFKC').toLowerCase();
const index = samples.map(item => ({
  item, text: normalize([item.name, item.region, item.method, ...item.aliases,
    item.process, item.context, ...item.sources.map(source => source.title)].join(' ')),
}));

function Entry({item}: {item: typeof samples[number]}) {
  return <article>
    <div className={s.cloth}><Swatch id={item.id}/><span>纹样示意</span></div>
    <small>{item.region}　/　{item.method}</small>
    <h2>{item.name}</h2>
    <p>{item.process}</p>
    <p>{item.context}</p>
    <footer>{item.sources.map(source => <a key={source.url} href={source.url}
      target="_blank" rel="noopener noreferrer">{source.title}<ArrowUpRight size={15}/></a>)}</footer>
  </article>;
}

export default function Library() {
  const [query, setQuery] = useState('');
  const [method, setMethod] = useState('');
  const [id, setId] = useState(samples[0].id);
  const [other, setOther] = useState('');
  const terms = normalize(query).trim().split(/\s+/);
  const results = index.filter(({item, text}) => (!method || method === item.method)
    && terms.every(term => text.includes(term)));
  const current = (results.find(row => row.item.id === id) ?? results[0])?.item;
  const pairs = comparisons.filter(pair => pair.a === current?.id || pair.b === current?.id)
    .map(pair => ({...pair, partner: byId.get(pair.a === current.id ? pair.b : pair.a)!}));
  const pair = pairs.find(row => row.partner.id === other) ?? pairs[0];
  function select(key: string) {
    setId(key);
    setOther('');
  }

  return <main className={s.library}>
    <header>
      <div>
        <small>CINE　 /　织物防染　 ·　卷一</small>
        <h1>跨文化共创</h1>
        <p>一块布上的白花，是怎样留下来的？</p>
      </div>
      <a href="/data/cine-v1.json" download><Download size={16}/>下载公开数据</a>
    </header>
    <div className={s.filters}>
      <h2>跨文化样本库</h2>
      <div>{['', ...methods].map(key => <button key={key} aria-pressed={key === method}
        onClick={() => {setMethod(key); select('');}}>{key || '全部'}</button>)}</div>
      <label><Search size={18}/><input type="search" aria-label="搜索样本" value={query}
        placeholder="搜索地域、技法或原名" maxLength={100}
        onChange={e => {setQuery(e.target.value); select('');}}/></label>
    </div>
    <div className={s.layout}>
      <aside>
        <p role="status">找到 {results.length} 个样本</p>
        <div>{results.map(({item}) => <button key={item.id} aria-pressed={item === current}
          onClick={() => select(item.id)}><Swatch id={item.id}/>{item.name}</button>)}</div>
      </aside>
      {current && pair ? <section aria-label="工艺对读">
        <div className={s.partners}><span>与谁对读</span>
          {pairs.map(row => <button key={row.partner.id} onClick={() => setOther(row.partner.id)}
            aria-pressed={row === pair}>{row.partner.name}</button>)}
        </div>
        <div className={s.entries}><Entry item={current}/><Entry item={pair.partner}/></div>
        <div className={s.notes}>
          <small>编辑对读</small><h2>{pair.question}</h2>
          <p><b>相同处</b>{pair.common}</p><p><b>差异与侧重</b>{pair.difference}</p>
        </div>
        <p className={s.notice}>{data.notice}</p>
      </section> : <section>未找到匹配的样本。
        <button onClick={() => {setQuery(''); setMethod(''); select(samples[0].id);}}>清空筛选</button>
      </section>}
    </div>
  </main>;
}
