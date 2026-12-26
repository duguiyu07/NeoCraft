"use client";

import {prepareImage} from './upload-image';
import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {ArrowLeft, Bold, Link2, List, Quote, Upload, X} from 'lucide-react';
import {AdminError, adminData, adminJson, type AdminPermissions} from '@/lib/admin-client';
import {articleHref, isSlug, type ContentDetail, type ContentType, type Entry, type Metadata, type Point, type Province} from '@/lib/content';
import {Dialog, DialogContent, DialogDescription, DialogTitle} from '@/components/ui/dialog';
import {MetadataForm} from './content-metadata';
import PictureEditor from './picture-editor';
import ReadingArticle from './reading-article';
import DisplayTime from './display-time';

type Address = {type: ContentType; slug: string};
type Audit = {revision: string | null; operation: string; actor: string; createdAt: number};
type Sheet = {draft: ContentDetail; publishedRevision: string | null; history: Audit[]};
const actionNames: Record<string, string> = {save: '保存草稿', publish: '发布', unpublish: '下架'};

const blank = (): Metadata => ({
  id: '', type: 'post', slug: '', title: '', summary: '', tags: [], aliases: [], sources: [], images: [],
  coordinates: [], steps: [], notes: [], relatedHeritage: [],
});
const path = ({type, slug}: Address) => 'content/' + type + '/' + slug;

export default function ContentEditor({target, permissions, provinces, onBack, onChange, pages = false}: {
  pages?: boolean; target: Address | null; permissions: AdminPermissions; provinces: Province[]; onBack: () => void; onChange: () => void;
}) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [metadata, setMetadata] = useState<Metadata>(() => blank());
  const [markdown, setMarkdown] = useState('');
  const [point, setPoint] = useState('');
  const [library, setLibrary] = useState<string[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [preview, setPreview] = useState<{data: ContentDetail; full: boolean} | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = !permissions.canEdit || busy;
  const previewScroll = useRef<HTMLDivElement>(null);

  const apply = useCallback((data: Sheet) => {
    setSheet(data);
    setMetadata(data.draft.metadata);
    setMarkdown(data.draft.markdown);
    setPoint(data.draft.metadata.coordinates.join(', '));
  }, []);

  useEffect(() => {
    const request = new AbortController();
    if (target) void adminData<Sheet>(path(target), {signal: request.signal}).then(apply, error => {
      if (!request.signal.aborted) setError(error.message);
    });
    if (permissions.canEdit) {
      void adminData<string[]>('content/media', {signal: request.signal}).then(setLibrary, () => {});
    }
    void fetch('/api/content?type=post', {cache: 'no-store', signal: request.signal}).then(async response => {
      if (response.ok) setEntries(await response.json());
    }).catch(() => {});
    return () => request.abort();
  }, [apply, target, permissions.canEdit]);

  async function run(work: () => Promise<void>) {
    setMessage(''); setError(''); setBusy(true);
    try { await work(); }
    catch (error) {
      const reason = error instanceof Error ? error.message : '操作暂时无法完成。';
      setError(error instanceof AdminError && error.status === 409 ? reason + '。可用“重新载入”读取最新草稿。' : reason);
    } finally { setBusy(false); }
  }

  function update(patch: Partial<Metadata>) {
    setMetadata(current => ({...current, ...patch}));
  }

  async function reload(address: Address = sheet?.draft.metadata ?? target ?? metadata, refreshList = false) {
    const data = await adminData<Sheet>(path(address));
    apply(data);
    if (refreshList) onChange();
  }

  const changed = !sheet || metadata !== sheet.draft.metadata || markdown !== sheet.draft.markdown
    || point !== sheet.draft.metadata.coordinates.join(', ');

  async function saveDraft() {
    const slug = metadata.slug.trim();
    if (!isSlug(slug)) throw Error('请填写符合要求的网址标识。');
    const values = point.trim() ? point.trim().split(/[\s,，]+/).map(Number) : [];
    if (values.length && (values.length !== 2 || values.some(value => !Number.isFinite(value)))) {
      throw Error('请填写有效的经度、纬度。');
    }
    const data = {...metadata, slug, id: metadata.type + '/' + slug,
      coordinates: values.length === 2 ? values as Point : [] as []};
    const draft = await adminData<ContentDetail>(path(data) + '/draft', adminJson('PUT', {
      expectedRevision: sheet?.draft.revision ?? null,
      document: {metadata: data, markdown},
    }));
    // Keep the saved revision available even if publication or the subsequent refresh fails.
    apply({draft, publishedRevision: sheet?.publishedRevision ?? null, history: sheet?.history ?? []});
    onChange();
    return draft;
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const publish = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'publish';
    if (busy || (publish && !permissions.canPublish)) return;
    if (!permissions.canEdit && (!publish || changed)) return;
    void run(async () => {
      const draft = publish && sheet && !changed ? sheet.draft : await saveDraft();
      if (publish) {
        if (changed) setMessage('草稿已保存。');
        await adminData(path(draft.metadata) + '/publish', adminJson('POST', {revision: draft.revision}));
        setMessage('已发布，公开目录和阅读地址已更新。');
      } else {
        setMessage('已保存新的 Markdown 草稿。');
      }
      await reload(draft.metadata, publish);
    });
  }

  async function upload(file: File) {
    let uploaded: string | undefined;
    await run(async () => {
      const form = new FormData();
      form.append('file', await prepareImage(file));
      const {src} = await adminData<{src: string}>('content/media', {method: 'POST', body: form});
      setLibrary(current => current.includes(src) ? current : [...current, src].sort());
      uploaded = src;
    });
    return uploaded;
  }

  function importFile(file: File) {
    void run(async () => {
      const address = sheet?.draft.metadata ?? metadata;
      if (!isSlug(address.slug)) throw Error('请选择内容类型并填写文件中的网址标识。');
      const form = new FormData();
      form.append('file', file);
      if (sheet) form.append('expectedRevision', sheet.draft.revision);
      await adminData(path(address) + '/import', {method: 'POST', body: form});
      await reload(address, true);
      setMessage('Markdown 已导入为新草稿。');
    });
  }


  function openPreview(full: boolean) {
    if (!sheet) return;
    void run(async () => {
      const data = await adminData<ContentDetail>(path(sheet.draft.metadata) + '/preview?revision=' + sheet.draft.revision);
      setPreview({data, full});
    });
  }

  function publication(operation: 'unpublish' | 'validate') {
    if (!sheet) return;
    void run(async () => {
      const endpoint = path(sheet.draft.metadata) + '/' + operation;
      if (operation === 'validate') {
        await adminData(endpoint + '?revision=' + sheet.draft.revision);
        setMessage('当前草稿通过发布校验。');
        return;
      }
      await adminData(endpoint, adminJson('POST', {revision: sheet.publishedRevision}));
      await reload(sheet.draft.metadata, true);
      setMessage('已下架，草稿和历史版本仍可查看。');
    });
  }

  const current = sheet?.draft.metadata ?? metadata;
  const endpoint = path(current);
  return <>
    <div className="admin-editor-head">
      <button type="button" className="admin-plain" disabled={busy} onClick={onBack}><ArrowLeft size={17}/>返回列表</button>
      <h2>{sheet?.draft.metadata.title || (target ? '编辑' : pages ? '新建页面' : '新建帖子')}</h2>
      {sheet ? <div className="admin-current-version">
        <code>{sheet.draft.revision}</code>
        <span>{changed ? '有未保存修改' : sheet.publishedRevision === sheet.draft.revision ? '已发布' : sheet.publishedRevision ? '有未发布修改' : '当前未公开'}</span>
        {sheet.publishedRevision && <a target="_blank" rel="noreferrer" href={articleHref({kind: current.type, id: current.slug})}>打开公开页 ↗</a>}
      </div> : null}
    </div>
    <div className="admin-feedback" aria-live="polite">
      {error && <p role="alert" className="guide-error">{error}</p>}{message && <p role="status">{message}</p>}
    </div>
    {(!target || sheet) ? <>
      <section className="guide-admin-card admin-editor-actions" aria-label="版本操作">
        {permissions.canEdit && <button type="submit" form="markdown-editor" className="admin-primary" disabled={busy}>保存草稿</button>}
        {permissions.canEdit && <label className="admin-file-button"><Upload size={16}/>导入 Markdown<input type="file" accept=".md,text/markdown,text/plain"
          disabled={busy} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) importFile(file); }}/></label>}
        {sheet && <>
          <button type="button" onClick={() => void run(() => reload())} disabled={busy}>重新载入</button>
          <button type="button" onClick={() => openPreview(false)} disabled={busy}>预览浮窗</button>
          <button type="button" onClick={() => openPreview(true)} disabled={busy}>预览全屏</button>
          <a href={'/admin/api/' + endpoint + '/download?revision=' + sheet.draft.revision}>下载 Markdown</a>
          {permissions.canPublish && <button type="button" onClick={() => publication('validate')} disabled={busy}>检查发布条件</button>}
        </>}
        {permissions.canPublish && <button type="submit" form="markdown-editor" value="publish" disabled={busy} className="admin-primary">发布当前草稿</button>}
        {permissions.canPublish && sheet?.publishedRevision && <button type="button" onClick={() => publication('unpublish')} disabled={busy}>下架公开版本</button>}
      </section>
      <form id="markdown-editor" onSubmit={submit}>
        <fieldset disabled={locked}>
          <MetadataForm key={sheet?.draft.revision ?? 'new'} data={metadata} update={update} provinces={provinces} saved={!!sheet} point={point} setPoint={setPoint}/>
          <MarkdownEditor markdown={markdown} change={setMarkdown}/>
          <section className="guide-admin-card">
            <PictureEditor pictures={metadata.images} onChange={images => update({images})}
              library={library} upload={upload} limit={100} altLimit={1000}
              previewAddress={src => src.replace(/^\/api\/media\//, '/admin/api/content/media/')}/>
          </section>
        </fieldset>
      </form>
      {sheet && <section className="guide-admin-card">
        <h2>版本记录</h2>
        <ol className="admin-history">{sheet.history.map((entry, index) => <li key={index}>
          <DisplayTime timestamp={entry.createdAt}/><strong>{actionNames[entry.operation]}</strong><span>{entry.actor}</span>
          {entry.revision && <a href={'/admin/api/' + endpoint + '/download?revision=' + entry.revision}>{entry.revision}</a>}
        </li>)}</ol>
      </section>}
    </> : !error && <p role="status">正在载入草稿…</p>}
    {preview && <Dialog open onOpenChange={open => { if (!open) setPreview(null); }}>
      <DialogContent className="reading-dialog admin-reading-preview" data-mode={preview.full ? 'full' : 'popup'} overlayClassName="reading-overlay" showCloseButton={false}>
        <DialogTitle className="sr-only">预览 {preview.data.metadata.title}</DialogTitle>
        <DialogDescription className="sr-only">草稿版本 {preview.data.revision}</DialogDescription>
        <div className="reading-toolbar">
          <span>草稿预览</span><div className="reading-actions">
            <button type="button" onClick={() => setPreview({...preview, full: !preview.full})}>{preview.full ? '返回浮窗' : '全屏预览'}</button>
            <button type="button" aria-label="关闭预览" onClick={() => setPreview(null)}><X size={20}/></button>
          </div>
        </div>
        <div className="reading-scroll" ref={previewScroll}>
          <ReadingArticle data={preview.data} preview entries={entries} onSection={id => {
            const section = Array.from(previewScroll.current?.querySelectorAll<HTMLElement>('[id]') ?? []).find(node => node.id === id);
            section?.scrollIntoView({block: 'start'}); section?.focus({preventScroll: true});
          }}/>
        </div>
      </DialogContent>
    </Dialog>}
  </>;
}

function MarkdownEditor({markdown, change}: {markdown: string; change: (markdown: string) => void}) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  function format(before: string, after: string, placeholder: string) {
    const field = textarea.current;
    if (!field) return;
    const start = field.selectionStart;
    const end = field.selectionEnd;
    const selected = field.value.slice(start, end) || placeholder;
    change(field.value.slice(0, start) + before + selected + after + field.value.slice(end));
    requestAnimationFrame(() => { field.focus(); field.setSelectionRange(start + before.length, start + before.length + selected.length); });
  }
  return <section className="guide-admin-card admin-chapter">
    <h2>Markdown 正文</h2>
    <div className="admin-markdown-actions" role="group" aria-label="Markdown 格式">
      <button type="button" aria-label="加粗" onClick={() => format('**', '**', '重点文字')}><Bold size={16}/></button>
      <button type="button" aria-label="列表" onClick={() => format('- ', '', '列表项')}><List size={16}/></button>
      <button type="button" aria-label="引用" onClick={() => format('> ', '', '引用文字')}><Quote size={16}/></button>
      <button type="button" aria-label="链接" onClick={() => format('[', '](https://)', '链接文字')}><Link2 size={16}/></button>
    </div>
    <label><span className="sr-only">Markdown 正文</span><textarea ref={textarea} rows={14} value={markdown}
      placeholder="用 Markdown 编排文字，图片请添加到总配图。"
      onChange={event => change(event.target.value)}/></label>
  </section>;
}

