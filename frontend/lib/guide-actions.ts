import {isSlug, selectionOf} from './content';

export type GuideAction = {kind: 'province' | 'post' | 'page'; id: string; label: string};
export type GuideMessage = {role: 'user' | 'assistant'; content: string};

export function registeredGuideAction(action: GuideAction) {
  if (typeof action?.label !== 'string' || !isSlug(action.id)) return undefined;
  if (action.kind === 'province') return /^\d{6}$/.test(action.id) ? action : undefined;
  return ['post', 'page'].includes(action.kind) ? action : undefined;
}

export function visitorPage(path: string) {
  if (path === '/') return path;
  const route = selectionOf(path);
  if (route) return '/content/' + route.kind + '/' + route.id + '/';
  if (/^\/province\/\d{6}\/?$/.test(path)) return path.endsWith('/') ? path : path + '/';
}

