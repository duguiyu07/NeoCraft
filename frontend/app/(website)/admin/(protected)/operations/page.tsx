import type {Metadata} from 'next';
import GuideAdmin from '@/components/site/guide-admin';

export const metadata: Metadata = {robots: {index: false, follow: false}};

export default function Operations() {
  return <GuideAdmin/>;
}

