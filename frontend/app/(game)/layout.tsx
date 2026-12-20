import type {Metadata, Viewport} from 'next';
import '../corners.css';
import '@/game/styles/game.css';
import '@/game/styles/paper.css';

export const metadata: Metadata = {title: '百艺镇 · NeoCraft', description: '游历百艺镇，跟着匠人学做一方蓝白扎染。'};
export const viewport: Viewport = {viewportFit: 'cover', themeColor: '#213e43'};

export default function GameLayout({children}: {children: React.ReactNode}) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
