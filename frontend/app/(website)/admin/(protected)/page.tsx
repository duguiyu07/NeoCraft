import type {Metadata} from 'next';
import AdminHome from '@/components/site/admin-home';

export const metadata: Metadata = {robots: {index: false, follow: false}};

export default function Admin() {
  return <AdminHome/>;
}

