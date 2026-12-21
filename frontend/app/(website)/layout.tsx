import type {Metadata} from 'next';
import '../corners.css';
import '../globals.css';
import '../atlas.css';
import '../typography.css';
import '../home-guide.css';
import '../encyclopedia.css';
import '../guide-service.css';
import '../reading.css';
import '../content-admin.css';
import '../community.css';
import '../community-tools.css';
import '../management.css';
import '../social.css';
import '../companion.css';
import '../focus.css';
import '../neo.css';
import FocusMode from '@/components/site/focus-mode';

export const metadata: Metadata = {
  title: 'NeoCraft',
  applicationName: 'NewCraft',
  appleWebApp: {capable: true, title: 'NewCraft', statusBarStyle: 'default'},
  description: '造就多元文化新日常 / Craft a new everyday',
};

export default function RootLayout({children}: Readonly<{children: React.ReactNode}>) {
  return <html lang="zh-CN"><body className="antialiased"><FocusMode/>{children}</body></html>;
}

