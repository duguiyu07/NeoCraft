import {notFound} from 'next/navigation';
import {isContentType, isSlug} from '@/lib/content';
import {loadPublished} from '@/lib/content-server';
import ReadingRoute from '@/components/site/reading-route';

type Props = {params: Promise<{type: string; slug: string}>; searchParams: Promise<{mode?: string | string[]}>};

async function article(params: Props['params']) {
  const {type, slug} = await params;
  if (!isContentType(type) || !isSlug(slug)) notFound();
  const content = await loadPublished(type, slug);
  if (!content) notFound();
  return content;
}

export async function generateMetadata({params}: Props) {
  const content = await article(params);
  return {description: content.metadata.summary};
}

export default async function ContentRoute({params, searchParams}: Props) {
  const [content, query] = await Promise.all([article(params), searchParams]);
  return <ReadingRoute initial={content} initialFull={query.mode === 'full'}/>;
}

