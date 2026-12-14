import Link from 'next/link';

export default function NotFound() {
  return <main className="route-message">
    <h1>未找到这篇内容</h1><p>请检查链接，或回到地图继续浏览。</p>
    <Link href="/">返回地球</Link>
  </main>;
}

