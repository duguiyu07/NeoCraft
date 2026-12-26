import type {ContentDetail, ContentType, Picture, Selection, TextCard} from './content';

export type Member = {id: string; username: string; canPost: boolean; canComment: boolean; official?: boolean};
export type MemberSession = {user: Member | null; backend: boolean};
export type Region = {country: string; province: string; city: string; district: string};
export type Place = {name: string; longitude: number; latitude: number; region: Region};
export type PlaceSearch = {items: Place[]; online: boolean};
export type Post = {
  document?: ContentDetail;
  id: string; title: string; summary: string; markdown: string | null; author: string;
  tags: string[]; location: Place | null; publishedAt: number; updatedAt: number; withdrawnAt: number | null; hiddenAt: number | null;
  revision: number; images: Picture[]; ipRegion: string | null; card: TextCard | null; cardPending: boolean; authorProfile: Author; privateAt: number | null;
};
export type Author = import('./content').Author;
export type ContentCard = {
  type: ContentType; id: string; title: string; summary: string | null; coverUrl: string | null;
  coverAlt: string | null; authorProfile?: Author; author: string | null; publishedAt: number; privateAt: number | null;
};
export type Profile = {
  author: Author; bio: string | null; publicLikes: boolean; publicBookmarks: boolean;
  followingCount: number; followerCount: number; following: boolean; followsViewer: boolean; canBeFollowed: boolean;
};
export type ProfileSettingsData = {
  nickname: string | null; bio: string | null; avatarUrl: string | null; email: string | null; phone: string | null;
  gender: string | null; country: string | null; region: string | null; address: string | null; birthday: string | null;
  publicLikes: boolean; publicBookmarks: boolean;
};
export type ActivityPage = {items: ContentCard[]; nextCursor: string | null};
export type PeoplePage = {items: Author[]; nextCursor: string | null};
export const profilePath = (id: string) => '/profile/' + id + '/';

export type Feed = {items: Post[]; nextCursor: string | null};
export type MapMarker = {trips?:string[]; type: ContentType; slug: string; title: string; location: Place};

export class CommunityError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export async function communityRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  const response = await fetch(path, {...init, cache: 'no-store', headers});
  if (!response.ok) {
    const body: {error?: string} = await response.json().catch(() => ({}));
    throw new CommunityError(body.error ?? '服务暂时不可用，请重试', response.status);
  }
  return response.json() as Promise<T>;
}

export function asContentDetail(selection: Selection, data: Post | ContentDetail): ContentDetail {
  if (selection.kind !== 'post') return data as ContentDetail;
  const post = data as Post;
  if (post.document) return {
    ...post.document, postRevision:post.revision, restricted:Boolean(post.privateAt||post.hiddenAt),
    metadata: {...post.document.metadata,author:post.author,authorProfile:post.authorProfile},
    publishedAt:post.publishedAt,updatedAt:post.updatedAt,card:post.card,cardPending:post.cardPending,
  };
  return {
    metadata: {
      type: 'post', id: 'post/' + post.id, slug: post.id, title: post.title, summary: post.summary,
      tags: post.tags, aliases: [], sources: [], images: post.images ?? [], notes: [], steps: [], relatedHeritage: [],
      author: post.author, authorProfile: post.authorProfile, city: post.location?.name,
      coordinates: post.location ? [post.location.longitude, post.location.latitude] : [],
    },
    markdown: post.markdown ?? '',
    revision: String(post.revision), postRevision:post.revision, restricted:Boolean(post.privateAt||post.hiddenAt),
    publishedAt: post.publishedAt, updatedAt: post.updatedAt, ipRegion: post.ipRegion, card: post.card, cardPending: post.cardPending,
  };
}

export function clientId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const value = crypto.getRandomValues(new Uint8Array(16));
  value[6] = (value[6] & 15) | 64;
  value[8] = (value[8] & 63) | 128;
  const hex = Array.from(value, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
