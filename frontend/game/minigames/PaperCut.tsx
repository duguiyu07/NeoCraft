import {useState} from 'react';
import {Lightbulb, LockKeyhole, RotateCcw, Undo2, Check} from 'lucide-react';
import {cutMask,palettes,replay,solve,type Level,type Attempt,type Palette} from '../core/paper';
import type {Save} from '../core/model';

type FlowerProps={board:Level;mask:number;palette?:Palette;preview?:number;numbers?:boolean};
export function Flower({board,mask,palette='peony',preview=0,numbers=false}:FlowerProps){
  const [ink,petal,center,edge]=palettes[palette].colors;
  const width=Math.sin(Math.PI/board.petals)*3.7;
  return <svg className="flower" viewBox="-160 -160 320 320" aria-hidden="true">
    <circle r="146" fill="none" stroke={edge} strokeWidth="5"/>
    <circle r="137" fill="none" stroke={petal} strokeWidth="4" strokeDasharray="4 5"/>
    {Array.from({length:board.petals},(_,i)=>{
      const angle=360*i/board.petals, pierced=Boolean(mask&(1<<i));
      return <g key={i} transform={'rotate('+angle+')'}>
        <g transform={'scale('+width+' 1)'}>
          <path d="M0 -147 Q-36 -118 -24 -87 Q-16 -67 0 -28 Q16 -67 24 -87 Q36 -118 0 -147Z"
            fill={preview&(1<<i)?'#f89b27':ink}/>
          <path d="M0 -135 Q-19 -114 -18 -96 Q-18 -80 0 -52 Q18 -80 18 -96 Q19 -114 0 -135Z"
            fill={pierced?'#fffaf0':petal}/>
          {!pierced&&<path d="M0 -130 Q-12 -95 0 -65 Q12 -95 0 -130" fill={edge}/>}
          <path d="M0 -70 Q-20 -49 0 -15 Q20 -49 0 -70" fill={center} stroke={ink} strokeWidth="4"/>
        </g>
        <circle cy="-144" r="6" fill={center} stroke={ink} strokeWidth="3"/>
        {numbers&&<text textAnchor="middle" y="5" transform={'translate(0 -97) rotate('+(-angle)+')'}
          fontSize="16" fontWeight="bold" fill={pierced?ink:'white'}>{i+1}</text>}
      </g>;
    })}
    <circle r="33" fill={ink}/><circle r="26" fill="none" stroke={center} strokeWidth="3" strokeDasharray="2 4"/>
    <path d="M0 -22Q3 -3 22 0Q3 3 0 22Q-3 3 -22 0Q-3 -3 0 -22" fill={center}/>
  </svg>;
}

function positions(mask:number,n:number) {
  return Array.from({length:n},(_,i)=>i+1).filter(i=>mask&(1<<(i-1))).join('、');
}

type Props={state:Save;initial:number;busy:boolean;finish:(data:Attempt)=>Promise<boolean>;read:()=>void;close:()=>void};
export function PaperCut({state,initial,busy,finish,read,close}:Props){
  const [id,choose]=useState(initial);
  const [moves,change]=useState<number[]>([]);
  const [hue,dye]=useState<Palette>('peony');
  const [over,hover]=useState<number>();
  const [hint,suggest]=useState<string>();
  const [won,award]=useState<number>();
  const board=state.levels[id-1];
  const mask=replay(board,moves);
  const solved=mask===board.goal;
  const left=board.limit-moves.length;
  const ink=solved?hue:'peony';
  const record=state.paper.find(w=>w.level===id);
  function update(path:number[]){
    change(path);suggest(undefined);hover(undefined);
  }
  function switchLevel(next:number){
    choose(next);update([]);award(undefined);
    dye(state.paper.find(w=>w.level===next)?.palette??'peony');
  }
  function help(){
    const path=solve(board,mask);
    if(!path||path.length>left)suggest('剩余步数不够了。撤回几步，再试一次。');
    else suggest('试试第 '+(path[0]+1)+' 瓣，还需至少 '+path.length+' 步。');
  }
  async function save(){
    if(await finish({level:id,moves,palette:hue}))award(record?0:id*20);
  }
  const preview=!solved&&left&&over!==undefined?cutMask(board,over):0;
  return <section className="paper-game">
    <small>蔚县剪纸　/　窗前花影</small>
    <nav aria-label="选择窗花">{state.levels.map(b=>{
      const best=state.paper.find(w=>w.level===b.id)?.best;
      const locked=b.id>state.paper.length+1;
      return <button key={b.id} disabled={busy||locked} aria-label={'第'+b.id+'关'} aria-pressed={id===b.id}
        onClick={()=>switchLevel(b.id)}>{locked?<LockKeyhole size={14}/>:best===b.par?'★':best?<Check size={15}/>:null}{b.id}</button>;
    })}</nav>
    <div className="cut-body">
      <div className="cut-board">
        <Flower key={board.id} board={board} mask={mask} palette={ink} preview={preview} numbers={!solved}/>
        {!solved&&Array.from({length:board.petals},(_,i)=>{
          const angle=i*2*Math.PI/board.petals;
          return <button key={i} aria-label={'刻第'+(i+1)+'瓣'} aria-pressed={!!(mask&(1<<i))}
            style={{left:(50+Math.sin(angle)*31)+'%',top:(50-Math.cos(angle)*31)+'%',
              width:Math.min(42,86*Math.tan(Math.PI/board.petals))+'%',
              transform:'translate(-50%,-50%) rotate('+angle+'rad)'}}
            disabled={!left} onPointerEnter={()=>hover(i)} onPointerLeave={()=>hover(undefined)}
            onFocus={()=>hover(i)} onBlur={()=>hover(undefined)} onClick={()=>update([...moves,i])}/>;
        })}
      </div>
      <div className="cut-info">
        <h2>{board.name}</h2>
        {won!==undefined?<div className="cut-won">
          <strong>{won?'初次完成 · 经验 +'+won:state.member==='guest'?'新配色已应用':'新配色已保存'}</strong>
          <p>窗花已经贴在铺子的窗前。<br/>这次 {moves.length} 步，最佳 {record?.best} 步。
            {record?.best===board.par?'已达最少步数！':'还可以试试更短的解法。'}</p>
          <div className="actions">
            {id<state.levels.length&&<button onClick={()=>switchLevel(id+1)}>下一幅</button>}
            <button className="quiet" onClick={read}>翻开百艺录</button><button onClick={close}>看看窗花</button>
          </div>
        </div>:solved?<>
          <strong>刻好了！挑一组颜色点染。</strong>
          <p>刻掉的地方透光，留下的纸面可以施色。这是游戏里的简化演示。</p>
          <div className="pigments">{(Object.keys(palettes) as Palette[]).map(p=>
            <button key={p} disabled={busy} aria-pressed={hue===p} onClick={()=>dye(p)}>
              <i style={{background:palettes[p].colors[0]}}/>{palettes[p].name}</button>)}</div>
          <div className="actions"><button disabled={busy} onClick={save}>{busy?'正在收录…':'贴上窗花'}</button></div>
        </>:<>
          <div className="cut-goal">
            <Flower board={board} mask={board.goal}/>
            <div><b>样图 · 留白</b><br/>{positions(board.goal,board.petals)}</div>
          </div>
          <p>点一下，{board.id===3?'本瓣和左右隔一瓣':board.id>=4?'本瓣、左右相邻和正对面':'本瓣和左右相邻'}一起切换红白。让白色位置与样图相同。</p>
          <strong>剩 {left} 步　·　最少 {board.par} 步</strong>
          <div className="cut-tips" role="status">{hint??(!left?'步数用完了，撤回或重新来过。':preview?'将切换 '+positions(preview,board.petals)+' 号':'也可以先试一步，随时撤回。')}</div>
          <div className="actions">
            <button onClick={()=>update(moves.slice(0,-1))} disabled={!moves.length}><Undo2 size={16}/>撤回</button>
            <button className="quiet" onClick={()=>update([])}><RotateCcw size={16}/>重来</button>
            <button className="quiet" onClick={help}><Lightbulb size={16}/>提示</button>
          </div>
        </>}
      </div>
    </div>
  </section>;
}
