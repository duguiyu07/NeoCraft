"use client";

import {useSearchParams} from 'next/navigation';
import {Search} from 'lucide-react';
import Link from 'next/link';
import {PostFeed} from '@/components/site/community-home';

export default function Discover() {
  const params = useSearchParams();
  const query = params.get('q')?.trim() ?? '';
  return <main className="community-page discover-page">
    <form action="/discover/" role="search" key={params.toString()}>
      <input name="q" type="search" aria-label="搜索贴文" placeholder="搜索标题、正文或话题"
        maxLength={160} defaultValue={query} autoFocus={params.has('search')}/>
      <button className="community-primary" type="submit"><Search size={18}/>搜索</button>
      {query && <Link className="community-quiet" href="/discover/">清除</Link>}
    </form>
    <PostFeed key={query} query={query}/>
  </main>;
}
