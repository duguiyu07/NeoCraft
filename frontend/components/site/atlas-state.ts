import {articleHref, selectionOf, type Catalog, type Selection} from '@/lib/content';

export function readAtlasState(path: string, params: URLSearchParams, catalog: Catalog) {
  const selection = selectionOf(path);
  const item = catalog.entries.find(item => item.type === selection?.kind && item.slug === selection.id);
  const provinceParam = params.get('province');
  const province = catalog.provinces.some(item => item.id === provinceParam)
    ? provinceParam : item?.provinceCode && params.get('view') !== 'home' && params.get('view') !== 'world'
      ? item?.provinceCode ?? null : null;
  const worldView = !province && (params.get('view') === 'world' || item?.coordinates.length === 2 && params.get('view') !== 'home');
  return {province, worldView, selection};
}

export function mapAddress(province: string | null, worldView: boolean, current?: URL) {
  const params = new URLSearchParams(current?.search);
  for (const key of ['province', 'view', 'comment', 'mode']) params.delete(key);
  if (province) params.set('province', province);
  else if (worldView) params.set('view', 'world');
  return '/' + (params.size ? '?' + params : '');
}

export function readingAddress(selection: Selection, context: {province: string | null; worldView: boolean}, current: URL) {
  const params = new URLSearchParams(current.search);
  for (const key of ['province', 'view', 'comment']) params.delete(key);
  if (context.province) params.set('province', context.province);
  else if (context.worldView) params.set('view', 'world');
  else params.set('view', 'home');
  return articleHref(selection) + (params.size ? '?' + params : '');
}

