"use client";

import {useEffect, useLayoutEffect, useRef, useState, type FormEvent} from 'react';
import {Check, LockKeyhole, Plus, X, ArrowLeft, ArrowRight, BookOpen, Globe2, Feather, Languages} from 'lucide-react';
import {communityRequest, CommunityError} from '@/lib/community';
import type {Author} from '@/lib/community';
import {MemberAvatar} from './member-avatar';
import {photos} from './field-photos';
import {stories} from './craft-stories';
import styles from './cultural-passport.module.css';

const groups = [
  ['languages', '交流语言', ['中文', '英语', '印尼语', '日语', '法语', '西班牙语']],
  ['interests', '想探索的文化', ['蓝印花布', '蜡染', '扎染', '剪纸', '陶瓷', '刺绣']],
  ['skills', '能为伙伴做什么', ['设计', '摄影', '绘画', '写作', '翻译', '手工']],
] as const;
type Field = typeof groups[number][0];
type Portrait={pictures:string[];learning:string[];text:string};
const gallery=[
  ['miao-batik','苗族蜡染','蜡染','蜡刀下的留白','纹样探索者'],
  ['longquan-celadon','龙泉青瓷','陶瓷','青瓷温润的釉色','器物观察者'],
  ['yuxian-paper','新春剪纸','剪纸','剪纸的虚实轮廓','光影剪裁者'],
  ['li-textile','黎族织造','织造','经纬交织的节奏','经纬编织者'],
  ['huizhou-carving','徽州砖雕','砖雕','砖雕的浮雕层次','细节收藏者'],
  ['bai-tie-dye','白族扎染','扎染','扎染晕开的蓝白边界','蓝染探索者'],
].map(([id,name,tag,detail,title])=>({id,name,tag,detail,title,photo:[...photos,...stories].find(p=>p.slug===id)!}));
type Preferences = Record<Field, string[]> & {minutes: number; mode: string; goal: string; portrait?: Portrait};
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

function Rosette() {
  return <svg viewBox="-110 -110 220 220" aria-hidden="true" fill="none" stroke="currentColor">
    <circle r="105" strokeDasharray="1 4" strokeWidth="3"/>
    <circle r="99"/><circle r="93" strokeWidth=".5"/>
    {Array.from({length:24},(_,i)=><g key={i} transform={'rotate('+i*15+')'}>
      <path d="M0 -95 Q-42 -52 0 -35 Q42 -52 0 -95Z" strokeWidth=".8"/>
      <path d="M0 -89 Q-17 -65 0 -43 Q17 -65 0 -89Z" strokeWidth=".6"/>
      <circle cy="-76" r="2" fill="currentColor"/>
    </g>)}
    <circle r="34"/><circle r="29"/><ellipse rx="14" ry="29"/>
    <path d="M-29 0H29 M0 -29V29 M-25 -15Q0 -6 25 -15 M-25 15Q0 6 25 15"/>
  </svg>;
}

export default function CulturalPassport({member,author}: {member: string; author: Author}) {
  const book=useRef<HTMLDivElement>(null);
  const [page,setPage]=useState(0);
  const [previous,setPrevious]=useState(0);
  const editing=page!==0;
  const previousHeight=useRef(0);
  const [turning,setTurning]=useState(false);
  const visible=(index:number)=>page===index||(turning&&previous===index);
  useLayoutEffect(()=>{
    const sheet=book.current;
    if(!sheet||!previousHeight.current)return;
    const from=previousHeight.current;
    previousHeight.current=0;
    sheet.focus({preventScroll:true});
    if(sheet.getBoundingClientRect().top<68)sheet.scrollIntoView({block:'start',behavior:'instant'});
    if(!turning)return;

    // The outgoing spread stays mounted and inert so both sides carry their real content.
    const front=sheet.children[Math.min(page,previous)];
    const inside=sheet.children[Math.max(page,previous)];
    const wide=sheet.clientWidth>620;
    const timing={duration:wide?680:400,easing:'cubic-bezier(.36,.04,.2,1)',fill:'both' as const,
      direction:page>previous?'normal' as const:'reverse' as const};
    const animations:Animation[]=[];
    const play=(node:Element,frames:Keyframe[])=>animations.push(node.animate(frames,timing));
    if(wide){
      const face=(angle:number,light:number)=>({
        transform:'perspective(1650px) rotateY('+angle+'deg)',
        filter:'brightness('+light+')'
      });
      play(front.children[1],[face(0,1),face(-38,.96),face(-90,.74),face(-142,.88),face(-180,1)]);
      play(inside.children[0],[face(180,1),face(142,.8),face(90,.7),face(38,.94),face(0,1)]);
      play(front.children[0],[{filter:'brightness(1)'},{filter:'brightness(.98)'},{filter:'brightness(.68)'}]);
      play(inside.children[1],[{filter:'brightness(.72)'},{filter:'brightness(.97)'},{filter:'brightness(1)'}]);
    }else{
      play(front,[
        {transform:'perspective(1300px) rotateY(0)',opacity:1},
        {transform:'perspective(1300px) rotateY(-24deg)',opacity:.94,offset:.42},
        {transform:'perspective(1300px) rotateY(-82deg)',opacity:0}
      ]);
      play(inside,[{transform:'translateX(12px)',opacity:.3},{transform:'translateX(0)',opacity:1}]);
    }
    const height=sheet.animate([{height:from+'px'},{height:sheet.offsetHeight+'px'}],
      {duration:timing.duration,easing:'cubic-bezier(.4,0,.2,1)'});
    height.onfinish=()=>setTurning(false);
    return ()=>{
      height.onfinish=null;
      height.cancel();
      animations.forEach(animation=>animation.cancel());
    };
  },[page,previous,turning]);
  function turn(next:number){
    if(next===page||!book.current)return;
    previousHeight.current=book.current.offsetHeight;
    setTurning(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    setPrevious(page);
    setPage(next);
  }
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
  const portrait:Portrait=draft.portrait??{pictures:[],learning:[],text:''};
  const picks=portrait.pictures.flatMap(id=>gallery.filter(item=>item.id===id));
  const intro=picks.length?'我喜欢'+picks.slice(0,3).map(item=>item.detail).join('、')+'。'
    :draft.interests.length?'我想探索'+draft.interests.slice(0,3).join('、')+'。':'';
  const generated=intro+(draft.skills.length?'我可以分享'+draft.skills.slice(0,2).join('和')+'方面的经验。':'')
    +(portrait.learning.length?'下一次共创，我想学习'+portrait.learning.slice(0,3).join('、')+'。':'');
  const [writing,setWriting]=useState(false);
  function revise(patch:Partial<Portrait>){update({portrait:{...portrait,...patch}});}
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!record || busy || stale) return;
    if (groups.some(([key]) => !draft[key].length)) {
      turn(1);
      return setError('请为语言、文化和技能各选至少一项');
    }
    if(!(draft.minutes>=1&&draft.minutes<=1440&&Number.isInteger(draft.minutes))){
      turn(1);
      return setError('每天可用时间须为 1 至 1440 分钟');
    }
    const pending=Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>('input[name="custom"]')).find(i=>i.value.trim());
    if(pending){
      turn(pending.closest('[data-portrait]')?2:1);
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
  return <section className={styles.passport} aria-label="我的文化护照">
    <header><div><h2>文化护照</h2>
      <p><LockKeyhole size={13}/>私密护照 · 修改后需重新授权</p></div>
      <a href="/cine/" target="_blank" rel="noopener noreferrer" className={styles.library}><BookOpen size={16}/>浏览跨文化样本库 ↗</a>
    </header>
    {!record && !error && <p role="status">正在读取护照…</p>}
    {record && <form onSubmit={save} noValidate>
      <div ref={book} className={styles.book} data-edit={editing} data-pair={Math.min(page,previous)} data-turning={turning} tabIndex={-1} role="group" aria-label={['个人文化名片，第一页','编辑文化护照，第二页','文化画像，第三页'][page]}>
        <div className={styles.spread} hidden={!visible(0)} inert={page!==0}>
          <button type="button" className={styles.cover} onClick={()=>turn(1)} aria-label="翻开护照">
            <span>NEOCRAFT</span><Rosette/><strong>文化护照</strong>
            <span>CULTURAL PASSPORT</span><i>✦　CINE　✦</i>
          </button>
          <article className={styles.card} aria-label="个人文化名片">
            <div className={styles.folio}>个人文化名片 <span>01 / 03</span></div>
            <div className={styles.identity}>
              <MemberAvatar author={author} className={styles.photo}/>
              <div><small>持照人　/　HOLDER</small><h3>{author.nickname}</h3></div>
            </div>
            <dl>
              {([['interests','文化兴趣',Globe2],['skills','创作技能',Feather],['languages','交流语言',Languages]] as const).map(([key,title,Icon])=>
                <div key={key}><dt><Icon size={14}/>{title}</dt><dd>{draft[key].join(' · ') || '待填写'}</dd></div>)}
            </dl>
            <div className={styles.imprint}><span>NC · {member}</span><b aria-hidden="true">共 创<br/>CINE</b></div>
            <div className={styles.links}>
              <button className={styles.turn} type="button" onClick={()=>turn(1)}>编辑护照 <ArrowRight size={17}/></button>
              <button type="button" onClick={()=>turn(2)}>我的文化画像</button>
            </div>
          </article>
        </div>
        <fieldset className={styles.spread} hidden={!visible(1)} inert={page!==1} disabled={busy || stale} key={attempt}>
          <div className={styles.leaf}>
            <div className={styles.folio}>文化偏好 <span>02 / 03</span></div>
            {groups.slice(0,2).map(([key,label,options]) => <Tags key={key} label={label} options={options}
              selected={draft[key]} change={items => update({[key]: items})}/>)}
          </div>
          <div className={styles.leaf}>
            <div className={styles.folio}>共创方式 <span>CINE</span></div>
            <Tags label={groups[2][1]} options={groups[2][2]} selected={draft.skills} change={skills=>update({skills})}/>
            <fieldset>
              <legend>协作节奏</legend>
              <div className={styles.tags}>{modes.map(([mode,label]) => <button key={mode} type="button"
                aria-pressed={draft.mode === mode} onClick={() => update({mode})}>{label}</button>)}</div>
              <label className={styles.duration}>每天可用时间 <input aria-label="每天可用时间" type="number" required min={1} max={1440}
                value={draft.minutes || ''} onChange={e => update({minutes: Number(e.target.value)})}/> 分钟</label>
            </fieldset>
            <label className={styles.wish}>合作心愿 <small>选填 · 仅自己可见</small><input className={styles.goal} maxLength={120}
              placeholder="例如，和伙伴一起做一张双语贺卡" value={draft.goal} onChange={e => update({goal:e.target.value})}/></label>
          </div>
        </fieldset>

        <fieldset className={styles.spread} data-portrait="" hidden={!visible(2)} inert={page!==2}
          disabled={busy||stale} key={'portrait'+attempt}>
          <div className={styles.leaf}>
            <div className={styles.folio}>选一选喜欢的作品 <span>03 / 03</span></div>
            <p className={styles.note}>凭第一眼的感觉选择，可多选。已选 {picks.length} / 6</p>
            <div className={styles.gallery}>
              {gallery.map(({id,name,photo})=>{
                const selected=portrait.pictures.includes(id);
                return <button key={id} type="button" aria-label={'喜欢'+name} aria-pressed={selected}
                  onClick={()=>revise({pictures:selected?portrait.pictures.filter(slug=>slug!==id):[...portrait.pictures,id]})}>
                  <span role="img" aria-label={photo.alt} style={{backgroundImage:'url('+photo.src+')'}}/>
                  <b>{name}</b>{selected&&<i><Check size={15}/></i>}
                </button>;
              })}
            </div>
            <details className={styles.credits}><summary>图片来源与许可 · 均有裁切</summary>
              {gallery.map(({id,name,photo})=><p key={id}>{name} · <a target="_blank" rel="noreferrer" href={photo.page}>{photo.author}</a> · {photo.licenseUrl?<a target="_blank" rel="noreferrer" href={photo.licenseUrl}>{photo.license}</a>:photo.license}</p>)}
            </details>
            {!!picks.length&&<><p className={styles.note}>选图仅自己可见。加入文化兴趣后，标签可经授权用于匹配。</p>
            <div className={styles.tags}>{picks.map(({tag})=>{
              const added=draft.interests.includes(tag);
              return <button key={tag} type="button" disabled={added||draft.interests.length>=8}
                onClick={()=>update({interests:[...draft.interests,tag]})}>{added?'已选':'加入'}{tag}</button>;
            })}</div></>}
          </div>
          <div className={styles.leaf}>
            <div className={styles.folio}>个人文化画像 <span>PRIVATE</span></div>
            <div className={styles.skills}><b>我能分享</b><button type="button" onClick={()=>turn(1)}>编辑技能 ↗</button></div>
            <p className={styles.abilities}>{draft.skills.join(' · ')||'还未选择技能'}</p>
            <Tags label="我想学习" options={['蜡染','陶艺','刺绣','摄影','纹样设计','视频剪辑']}
              selected={portrait.learning} change={learning=>revise({learning})}/>
            <div className={styles.portrait}>
              <small>根据护照生成 · 仅自己可见</small>
              <h3>{picks[0]?.title??'文化探索者'}</h3>
              {writing?<textarea aria-label="画像正文" placeholder={generated} maxLength={240}
                value={portrait.text} onChange={e=>revise({text:e.target.value.replace(/[\r\n\t]+/g,' ')})}/>:
                <p aria-live="polite">{portrait.text.trim()||generated||'选择一张作品，写下想学的技能，看看你的文化画像。'}</p>}
              <div className={styles.links}>
                <button type="button" onClick={()=>{
                  if(!writing&&!portrait.text)revise({text:generated.slice(0,240)});
                  setWriting(!writing);
                }}>{writing?'完成编辑':'修改画像'}</button>
                {portrait.text&&<button type="button" onClick={()=>{revise({text:''});setWriting(false);}}>重新生成</button>}
              </div>
              {portrait.text&&<small>当前为手写版，重新生成会替换正文。</small>}
            </div>
          </div>
        </fieldset>
      </div>
      <footer>
        <button type="button" className={styles.back} disabled={!editing} onClick={()=>turn(0)}><ArrowLeft size={16}/>个人名片</button>
        {editing&&<button type="button" className={styles.back} onClick={()=>turn(page===1?2:1)}>
          {page===1?'图片与画像 →':'← 编辑护照'}</button>}
        <span role="status">{dirty ? '尚未保存' : record.revision ? '已保存 · 第 ' + record.revision + ' 版' : '首次填写'}</span>
        {editing && <button type="submit" className="community-primary" disabled={busy || stale || !dirty}>{busy ? '正在保存…' : '保存护照'}</button>}
      </footer>
    </form>}
    {error && <p role="alert" className="community-error">{error} {(!record || stale) &&
      <button type="button" className="community-quiet" onClick={() => {
        setWriting(false); setRecord(undefined); setError(''); setStale(false); setAttempt(attempt + 1);
      }}>{stale ? '放弃草稿并重新读取' : '重试'}</button>}</p>}
  </section>;
}
