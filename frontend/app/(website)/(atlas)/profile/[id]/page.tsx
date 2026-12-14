import {notFound} from 'next/navigation';
import CommunityAccount from '@/components/site/community-account';

export default async function ProfileRoute({params}: {params: Promise<{id: string}>}) {
  const {id} = await params;
  if (!/^[1-9][0-9]{0,18}$/.test(id)) notFound();
  return <CommunityAccount profileId={id}/>;
}
