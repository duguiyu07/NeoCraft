import {useId} from 'react';

// Original illustrations of repeat structures, not reproductions of museum objects.
const swatches: Record<string,[string,string,number]> = {
  nantong:['#173e69','#f1e9d4',0], katazome:['#41716f','#f6e4ba',1],
  dabu:['#89462e','#f4dca4',2], danzhai:['#234766','#d9ebdf',3],
  batik:['#583a2c','#e9b569',4], zhoucheng:['#315792','#e3f2ec',5],
  bandhani:['#932e38','#ffd391',6],
};

export default function Swatch({id}:{id:string}) {
  const key=useId();
  const [base,ink,style]=swatches[id];
  return <svg viewBox="0 0 420 138" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <pattern id={key} width="84" height="84" patternUnits="userSpaceOnUse"
        patternTransform={style===4?'rotate(-35)':'rotate(0)'}>
        <rect width="84" height="84" fill={base}/>
        <g stroke={ink} fill="none" strokeWidth="1.5">
          {style===1 ? [0,21,42,63,84,105,126].map((y,i)=>
            <g key={y} transform={'translate('+(i%2?42:0)+' '+y+')'}>
              {[-42,42,126].map(x=><g key={x}>
                {[40,34,28,22,16,10,4].map(r=><path key={r} strokeWidth={r===16?4:1.8}
                  d={'M'+(x-r)+' 0a'+r+' '+r+' 0 0 1 '+(2*r)+' 0'} fill={base}/>)}
              </g>)}
            </g>) : <>
            <path d="M0 42 42 0 84 42 42 84Z" strokeDasharray={style===6?'1 5':'1 3'} strokeLinecap="round" strokeWidth="2.5"/>
            <g transform="translate(42 42)">
              {Array.from({length:style===3?12:8},(_,i)=>
                <g key={i} transform={'rotate('+i*(style===3?30:45)+')'}>
                  {style===0&&<path fill={ink} d="M0 -6Q-12 -15 0 -27Q12 -15 0 -6M0 -10Q5 -18 0 -22Q-5 -18 0 -10" fillRule="evenodd"/>}
                  {style===2&&<path d="M0 -6 -6 -17 0 -27 6 -17Z M0 -12V-21" strokeWidth="2.5"/>}
                  {style===3&&<path d="M0 -5Q-9 -17 0 -26Q6 -17 0 -5M0 -10V-20"/>}
                  {style===4&&<ellipse cy="-16" rx="5" ry="10" fill={ink}/>}
                  {style===5&&<path d="M0 -4Q-14 -14 0 -27Q14 -14 0 -4" strokeWidth="4" strokeDasharray="2 1"/>}
                  {style===6&&[9,16,23].map(y=><circle key={y} cy={y} r="2.3"/>)}
                  <circle cy="-31" r="1.6" fill={ink}/>
                </g>)}
              <circle r="3" fill={ink}/>
            </g>
            {[0,84].map(x=>[0,84].map(y=><g key={x+'-'+y} transform={'translate('+x+' '+y+')'}>
              <circle r="16" strokeDasharray="1 3" strokeWidth="3"/>
              <path fill={ink} d="M0 -12 4 -4 12 0 4 4 0 12 -4 4 -12 0 -4 -4Z"/>
            </g>))}
          </>}
        </g>
      </pattern>
      <pattern id={key+'weft'} width="3" height="3" patternUnits="userSpaceOnUse">
        <path d="M0 0H3M0 0V3" stroke="#fff" strokeOpacity=".16"/>
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill={'url(#'+key+')'}/>
    <rect width="100%" height="100%" fill={'url(#'+key+'weft)'}/>
  </svg>;
}
