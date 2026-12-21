import type {ReactNode} from 'react';
import {connection} from 'next/server';
import {loadCatalog, loadMarkers} from '@/lib/content-server';
import AtlasFrame from '@/components/site/atlas-frame';
import HomeGuide from '@/components/site/home-guide';
import LayoutSessionProvider from '@/components/site/layout-session';
import {AccountGate} from '@/components/site/account-gate';
import MemberProvider from '@/components/site/member-session';
import CommunityHome from '@/components/site/community-home';

export default async function AtlasLayout({children}: {children: ReactNode}) {
  await connection();
  const [catalog, initialMarkers] = await Promise.all([loadCatalog(), loadMarkers()]);
  return <LayoutSessionProvider><MemberProvider><AccountGate allowGuest><AtlasFrame catalog={catalog} initialMarkers={initialMarkers}
    home={<CommunityHome/>} guide={<HomeGuide/>}>
    {children}
  </AtlasFrame></AccountGate></MemberProvider></LayoutSessionProvider>;
}

