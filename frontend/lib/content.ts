export const contentTypes = ['post'] as const;
export type ContentType = typeof contentTypes[number];
export type Selection = {kind: ContentType; id: string};
export type Author = {id: string; official?: boolean; nickname: string; avatarUrl: string | null};
export type Point = [number, number];
export type Province = {id: string; name: string; fullName: string; coordinates: Point; intro: string; count: number};

export type Source = {label: string; url: string; sectionId?: string | null};
export type Picture = {src: string; alt: string};
export type Image = Picture & {
  caption?: string | null; kind?: 'photo' | 'map' | 'diagram' | null;
  sectionId?: string | null; width?: number | null; height?: number | null; page?: string | null;
  author?: string | null; license?: string | null; licenseUrl?: string | null;
};
export type Note = {term: string; definition: string};
export type Section = {id: string; title: string; markdown: string};
export type Metadata = {
  id: string; type: ContentType; slug: string; title: string; summary: string; tags: string[]; aliases: string[];
  sources: Source[]; images: Image[]; provinceCode?: string | null; city?: string | null;
  coordinates: [] | Point; level?: string | null; steps: string[]; notes: Note[]; date?: string | null;
  country?: string | null; continent?: string | null; relatedHeritage: string[]; effectiveDate?: string | null;
  author?: string; authorProfile?: Author | null;
};
export type TextCard = {text: string; highlights: string[]};
export type ContentDetail = {
  metadata: Metadata; markdown: string; revision: string; postRevision?: number; restricted?: boolean; sections?: Section[];
  publishedAt?: number; updatedAt?: number; ipRegion?: string | null; card?: TextCard | null; cardPending?: boolean;
};
export type Entry = {
  type: ContentType; slug: string; title: string; summary: string; provinceCode: string | null;
  city: string | null; coordinates: [] | Point; tags: string[]; aliases: string[];
  cover: string | null; country: string | null; continent: string | null; date: string | null; revision: string;
  author?: string; authorProfile?: Author | null;
};
export type Catalog = {provinces: Province[]; entries: Entry[]};
export const emptyCatalog: Catalog = {provinces: [], entries: []};
export type Project = {id: string; name: string; lead: string; province: string; city: string; image?: string; aliases: string[]; tags: string[]};

export const contentNames: Record<ContentType, string> = {post: '帖子'};
export const isContentType = (kind: string): kind is ContentType => kind === 'post' || contentTypes.some(type => type === kind);
const validSlug = /^[a-z0-9][a-z0-9-]{0,95}$/;
export const isSlug = (slug: string) => validSlug.test(slug);
export const articleHref = ({kind, id}: Selection) => '/content/' + kind + '/' + id + '/';
export const publicPath = ({kind, id}: Selection) => kind === 'post' ? '/api/posts/' + id : '/api/content/' + kind + '/' + id;
export const selectionOf = (path: string): Selection | null => {
  const match = path.match(/^\/content\/([^/]+)\/([^/]+)\/?$/);
  return match && isContentType(match[1]) && isSlug(match[2]) ? {kind: match[1], id: match[2]} : null;
};

export function projectsOf({entries}: Catalog): Project[] {
  return entries.map(item => ({
    id: item.slug, name: item.title, lead: item.summary, province: item.provinceCode ?? '',
    city: [item.country, item.city].filter(Boolean).join(' · '), image: item.cover ?? undefined,
    aliases: item.aliases, tags: item.tags,
  }));
}
