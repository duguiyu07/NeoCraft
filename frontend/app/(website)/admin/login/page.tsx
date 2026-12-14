import type {Metadata} from 'next';
import AdminLogin from '@/components/site/admin-login';

export const metadata: Metadata = {title: '后台登录 · NeoCraft', robots: {index: false, follow: false}};

export default function LoginPage() {
  return <AdminLogin/>;
}
