"use client";

import type {Root, RootContent, Parent} from 'mdast';
import Markdown from 'react-markdown';
import {ArrowUpRight} from 'lucide-react';
import {articleHref, contentNames, selectionOf, type ContentDetail, type Entry, type Selection} from '@/lib/content';
import type {Ref} from 'react';
import ReadingMedia from './reading-media';
import ReadingDiscussion from './reading-discussion';
import DisplayTime from './display-time';
import {FollowButton, MemberAvatar, MemberLink} from './member-avatar';

export function safeLink(value: string) {
  if (value.startsWith('#') || (value.startsWith('/') && !/^\/[/\\]/.test(value))) return value;
  try {
    const url = new URL(value);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* Invalid link destinations are omitted. */ }
  return '';
}

// Parse only text nodes, after Markdown has claimed headings, code and links.
function topicLinks() {
  function transform(parent: Parent) {
    if (['heading', 'link', 'linkReference'].includes(parent.type)) return;
    parent.children = parent.children.flatMap((node): RootContent[] => {
      if ('children' in node) transform(node);
      if (node.type !== 'text') return [node];
      const parts: RootContent[] = [];
      let offset = 0;
      for (const match of node.value.matchAll(/(?<![\p{L}\p{N}_#])#[ \t]*([\p{L}\p{N}\p{M}_-]{1,160})(?![\p{L}\p{N}\p{M}_-])/gu)) {
        if (match.index > offset) parts.push({type: 'text', value: node.value.slice(offset, match.index)});
        parts.push({type: 'link', url: '/discover/?q=' + encodeURIComponent(match[1]),
          children: [{type: 'text', value: match[0]}]});
        offset = match.index + match[0].length;
      }
      if (offset < node.value.length) parts.push({type: 'text', value: node.value.slice(offset)});
      return parts;
    });
  }
  return (root: Root) => transform(root);
}

type ArticleProps = {
  data: ContentDetail;
  entries?: Entry[];
  preview?: boolean;
  scrollRef?: Ref<HTMLDivElement>;
  spreadRef?: Ref<HTMLDivElement>;
  onSection: (id: string) => void;
  onArticle?: (selection: Selection, trigger: HTMLElement) => void;
};

export default function ReadingArticle({data, entries = [], preview = false, scrollRef, spreadRef, onSection, onArticle}: ArticleProps) {
  const {metadata: meta} = data;
  // The checksum-protected v1 seed is immutable. Display the current consent terms for that version only.
  const markdown = !preview && meta.slug==='privacy' && data.revision==='seed-v1'
    ? '## 隐私政策\n\n注册及继续使用服务前需同意[用户协议和隐私政策](/agreement/#privacy)。其中列明 AI 对话处理、按账号查看脱敏对话、数据保存期限及联系方式。'
    : !preview && meta.slug==='about' && data.revision==='seed-v1'
      ? data.markdown.replace(/## 角色与制作[\s\S]*$/, '## 角色与制作\n\nNeo 是新造物的原创导览伙伴，一只佩戴指南针的青瓷小燕子。\n\n[查看隐私政策](/agreement/#privacy)')
      : data.markdown;
  const author = meta.author || '';
  const kind = contentNames[meta.type];
  const facts = [meta.level, [meta.country, meta.city].filter(Boolean).join(' · '), meta.date,
    meta.effectiveDate ? '生效日期 ' + meta.effectiveDate : null].filter(Boolean);
  const edited = Boolean(data.updatedAt && data.publishedAt && data.updatedAt > data.publishedAt);
  const timestamp = edited ? data.updatedAt : data.publishedAt;
  const related = meta.relatedHeritage.flatMap(slug => {
    const match = entries.find(entry => entry.slug === slug);
    return match ? [match] : [];
  });
  const selection = {kind: meta.type, id: meta.slug};
  const article = <article className="reading-article" data-revision={data.revision}>
    <header className="reading-intro">
      <div className="reading-byline">
        {!preview && meta.authorProfile
          ? <MemberLink author={meta.authorProfile}/>
          : author && <div className="member-link"><MemberAvatar author={{nickname: author, avatarUrl: null}}/><strong>{author}</strong></div>}
        {!preview && meta.authorProfile
          ? <FollowButton key={meta.authorProfile.id} author={meta.authorProfile}/>
          : <span className="reading-type">{kind}</span>}
      </div>
      <h1>{meta.title || '未命名草稿'}</h1>
      {meta.type !== 'post' && meta.summary && <p className="reading-summary">{meta.summary}</p>}
      {facts.length > 0 && <p className="reading-facts">{facts.join(' · ')}</p>}
    </header>
    <div className="reading-body">
      <Markdown remarkPlugins={meta.type === 'post' ? [topicLinks] : []} skipHtml disallowedElements={['img']} urlTransform={safeLink} components={{
        h1: ({children}) => <h2>{children}</h2>,
        h2: ({children}) => {
          const label = typeof children === 'string' ? children : '';
          const anchor = data.sections?.find(section => section.title === label)?.id
            ?? (label === '参考资料' ? 'source' : label === '工艺流程' ? 'process-steps' : label === '阅读词条' ? 'reading-guide' : label);
          return <h2 id={anchor || undefined} tabIndex={anchor ? -1 : undefined}>{children}</h2>;
        },
        a: ({href, children}) => {
          if (!href) return <span>{children}</span>;
          const link = selectionOf(href);
          return <a href={href} target={href.startsWith('http') ? '_blank' : undefined}
            rel={href.startsWith('http') ? 'noreferrer' : undefined} onClick={event => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              if (href.startsWith('#')) {event.preventDefault(); onSection(href.slice(1));}
              else if (link && onArticle) {event.preventDefault(); onArticle(link, event.currentTarget);}
            }}>{children}</a>;
        },
      }}>{markdown}</Markdown>
      {related.length > 0 && <ul className="reading-related" aria-label="相关非遗">{related.map(match => {
        const target = {kind: 'post' as const, id: match.slug};
        return <li key={match.slug}><a href={articleHref(target)} onClick={event => {
          if (onArticle && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
            event.preventDefault(); onArticle(target, event.currentTarget);
          }
        }}>{match.title} <ArrowUpRight size={14}/></a></li>;
      })}</ul>}
    </div>
    {(timestamp || data.ipRegion) && <footer className="reading-meta">
      {timestamp && <DisplayTime timestamp={timestamp} prefix={edited ? '编辑于 ' : '发布于 '}/>}
      {data.ipRegion && <span>IP 属地 {data.ipRegion}</span>}
    </footer>}
  </article>;

  return <div className="reading-spread" ref={spreadRef}>
    <ReadingMedia data={data} preview={preview}/>
    <div className="reading-column">
      {preview ? <div className="reading-scroll" ref={scrollRef}>{article}</div>
        : <ReadingDiscussion selection={selection} title={meta.title} restricted={data.restricted} scrollRef={scrollRef}>{article}</ReadingDiscussion>}
    </div>
  </div>;
}

