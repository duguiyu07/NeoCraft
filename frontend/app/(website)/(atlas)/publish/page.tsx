import PostComposer from '@/components/site/post-composer';

export default async function PublishPage({searchParams}: {searchParams: Promise<{edit?: string}>}) {
  const {edit} = await searchParams;
  const editId = typeof edit === 'string' && /^[a-z0-9][a-z0-9-]{0,95}$/.test(edit) ? edit : undefined;
  return <PostComposer key={editId} editId={editId}/>;
}
