import type {Metadata} from 'next';
import ContentManager from '@/components/site/content-manager';

export const metadata: Metadata = {robots: {index: false, follow: false}};

export default function AdminContent() {
  return <ContentManager/>;
}

