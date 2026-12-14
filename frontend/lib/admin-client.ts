export type AdminPermissions = {
  canModerate: boolean; canManageUsers: boolean; canManageGroups: boolean;
  canEdit: boolean; canPublish: boolean; canReadStats: boolean; canReadChats: boolean; canManageAgent: boolean;
};

export class AdminError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function responseError(response: Response) {
  if (response.status === 401 && typeof window !== 'undefined') window.location.replace('/admin/login/');
  const reason = await response.json().catch(() => null) as {error?: unknown} | null;
  return new AdminError(response.status, typeof reason?.error === 'string' ? reason.error : '后台暂时不可用。');
}

export async function adminData<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.method && !['GET', 'HEAD'].includes(options.method)) {
    const csrf = await fetch('/admin/api/csrf', {cache: 'no-store', signal: options.signal});
    if (!csrf.ok) throw await responseError(csrf);
    const {token, headerName} = await csrf.json() as {token: string; headerName: string};
    headers.set(headerName, token);
  }
  const response = await fetch('/admin/api/' + endpoint, {...options, headers, cache: 'no-store'});
  if (!response.ok) throw await responseError(response);
  const body = await response.text();
  return body ? JSON.parse(body) as T : undefined as T;
}

export function adminJson(method: 'POST' | 'PUT', body: object): RequestInit {
  return {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)};
}

