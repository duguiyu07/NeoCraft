import {ArrowLeft} from 'lucide-react';
import Link from 'next/link';
import MemberProvider from '@/components/site/member-session';
import {AccountGate} from '@/components/site/account-gate';
import Game from '@/game/Game';

export default function GamePage() {
  return <>
    <Link className="home" href="/" prefetch={false}><ArrowLeft size={18}/>返回首页</Link>
    <MemberProvider><AccountGate><Game/></AccountGate></MemberProvider>
  </>;
}
