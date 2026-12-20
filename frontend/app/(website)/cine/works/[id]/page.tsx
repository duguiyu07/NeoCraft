import {PublicArtwork} from '@/components/site/cine-publication';

export default async function Page({params}:{params:Promise<{id:string}>}) {
  const {id}=await params;
  return <PublicArtwork key={id} id={id}/>;
}
