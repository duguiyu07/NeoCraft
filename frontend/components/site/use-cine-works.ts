import {useEffect, useState} from 'react';
import type {Listing} from './cine-print';

const empty: Listing[] = [];

export function useCineWorks(member: string | undefined, query: string, active: boolean) {
  const scope = JSON.stringify([member, query]);
  const [position, setPosition] = useState({scope, page: 0});
  if (position.scope !== scope) setPosition({scope, page: 0});
  const {page} = position;
  const [result, setResult] = useState<{scope: string; page: number; works: Listing[]; more: boolean; failed?: boolean}>();

  useEffect(() => {
    if (!member || !active) return;
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (page) params.set('page', String(page));
    const url = '/api/cine-works' + (params.size ? '?' + params : '');
    let pending: AbortController | undefined;
    let timer: number;
    async function refresh() {
      clearTimeout(timer);
      pending?.abort();
      if (document.hidden) return;
      const request = new AbortController();
      pending = request;
      try {
        const response = await fetch(url, {cache: 'no-store', signal: request.signal});
        if (!response.ok) throw Error();
        const works: Listing[] = await response.json();
        if (request.signal.aborted) return;
        const more = response.headers.get('X-Has-More') === 'true';
        setResult(old => old && !old.failed && old.scope === scope && old.page === page &&
          old.more === more && JSON.stringify(old.works) === JSON.stringify(works)
          ? old : {scope, page, works, more});
      } catch {
        if (!request.signal.aborted) setResult({scope, page, works: empty, more: false, failed: true});
      } finally {
        if (!request.signal.aborted) timer = window.setTimeout(refresh, 30000);
      }
    }
    void refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('cine-published', refresh);
    return () => {
      clearTimeout(timer);
      pending?.abort();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('cine-published', refresh);
    };
  }, [active, member, page, query, scope]);

  const current = result?.scope === scope && result.page === page ? result : undefined;
  return {
    works: current?.works ?? empty, page, more: current?.more, failed: current?.failed,
    loading: !current && !!member,
    goTo: (next: number) => setPosition({scope, page: next}),
  };
}
