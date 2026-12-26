import {useEffect,useRef,useState} from 'react';

export default function NeoResize({resize}:{resize:(width?:number)=>void}){
  const ref=useRef<HTMLDivElement>(null);
  const [size,setSize]=useState({width:360,max:600});
  useEffect(()=>{
    const pane=ref.current?.parentElement;
    if(!pane)return;
    const measure=()=>setSize({width:pane.offsetWidth,max:Math.max(300,innerWidth-660)});
    const observer=new ResizeObserver(measure);
    observer.observe(pane);
    window.addEventListener('resize',measure);
    return ()=>{observer.disconnect();window.removeEventListener('resize',measure);};
  },[]);
  const change=(value:number)=>resize(Math.max(300,Math.min(size.max,value)));
  return <div ref={ref} className="neo-resize" role="separator" tabIndex={0}
    aria-orientation="vertical" aria-label="调整 Neo 侧边栏宽度" aria-controls="neocraft-guide"
    aria-valuemin={300} aria-valuemax={size.max} aria-valuenow={size.width}
    title="拖动调整宽度，双击恢复默认"
    onPointerDown={e=>{if(e.isPrimary&&e.button===0)e.currentTarget.setPointerCapture(e.pointerId);}}
    onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))change(innerWidth-e.clientX);}}
    onDoubleClick={()=>resize()}
    onKeyDown={e=>{
      switch(e.key){
        case 'ArrowLeft':change(size.width+16);break;
        case 'ArrowRight':change(size.width-16);break;
        case 'Home':change(300);break;
        case 'End':change(size.max);break;
        case 'Enter':resize();break;
        default:return;
      }
      e.preventDefault();
    }}/>;
}
