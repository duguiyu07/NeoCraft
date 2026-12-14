import type {Metadata} from 'next';
import type {ReactNode} from 'react';
import AdminToolbar from '@/components/site/admin-toolbar';

export const metadata: Metadata = {robots: {index: false, follow: false}};

export default function AdminLayout({children}: {children: ReactNode}) {
  return <AdminToolbar>{children}</AdminToolbar>;
}
