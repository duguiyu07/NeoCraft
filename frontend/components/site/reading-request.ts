import {publicPath,type Selection} from '@/lib/content';
import {asContentDetail} from '@/lib/community';

async function fetchDetail(selected:Selection,signal?:AbortSignal) {
  const response=await fetch(publicPath(selected),{cache:'no-store',signal});
  if(!response.ok)throw Error('内容暂不可用');
  return asContentDetail(selected,await response.json());
}

// Only share an in-flight request for a deliberate open. Never cache private or withdrawn content.
const opening=new Map<string,ReturnType<typeof fetchDetail>>();
export function warmReading(selected:Selection){
  const key=publicPath(selected);
  if(opening.has(key))return;
  const pending=fetchDetail(selected,AbortSignal.timeout(12000));
  opening.set(key,pending);
  const clear=()=>{if(opening.get(key)===pending)opening.delete(key);};
  pending.then(()=>setTimeout(clear,350),clear);
}
export function readDetail(selected:Selection,signal:AbortSignal){
  const key=publicPath(selected);
  const pending=opening.get(key);
  opening.delete(key);
  return pending??fetchDetail(selected,signal);
}
