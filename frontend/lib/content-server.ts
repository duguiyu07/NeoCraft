import {cache} from 'react';
import {redirect} from 'next/navigation';
import {cookies} from 'next/headers';
import {emptyCatalog, publicPath, type ContentDetail, type Entry, type Province, type Selection} from './content';
import {asContentDetail, type MapMarker} from './community';

async function backend(path: string) {
  const member = (await cookies()).get('neocraft_member')?.value;
  const headers = member && /^[A-Za-z0-9_-]{43}$/.test(member) ? {cookie: 'neocraft_member=' + member} : undefined;
  const origin = process.env.JAVA_API_ORIGIN ?? 'http://127.0.0.1:8080';
  return fetch(origin + path, {cache: 'no-store', headers, signal: AbortSignal.timeout(4000)});
}

export const loadCatalog = cache(async () => {
  try {
    const [provinces, contents] = await Promise.all([backend('/api/provinces'), backend('/api/content')]);
    if (!provinces.ok || !contents.ok) return emptyCatalog;
    return {provinces: await provinces.json() as Province[], entries: await contents.json() as Entry[]};
  } catch {
    return emptyCatalog;
  }
});

export const loadMarkers = cache(async (): Promise<MapMarker[]> => {
  try {
    const response = await backend('/api/posts/globe');
    return response.ok ? await response.json() : [];
  } catch {
    return [];
  }
});

export const loadPublished = cache(async (kind: Selection['kind'], id: string): Promise<ContentDetail | null> => {
  const response = await backend(publicPath({kind, id}));
  if (response.status === 401) redirect('/mine/');
  if (response.status === 404) return null;
  if (!response.ok) throw Error('内容服务暂时不可用');
  return asContentDetail({kind, id}, await response.json());
});

