// Small fetch wrapper: adds the access token, refreshes it once on 401, and turns API errors into ApiError.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, '');
export const BASE = `${API_URL}/api/v1`;
export const assetUrl = (path: string | null | undefined) => (path ? `${API_URL}${path}` : null);

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshHandler: (() => Promise<string | null>) | null = null;
let refreshing: Promise<string | null> | null = null;

export const getAccessToken = () => accessToken;
export const setAccessToken = (t: string | null) => {
  accessToken = t;
};
export const setRefreshHandler = (fn: (() => Promise<string | null>) | null) => {
  refreshHandler = fn;
};

type Options = { method?: string; body?: unknown; form?: FormData; headers?: Record<string, string> };

export async function api<T = any>(path: string, opts: Options = {}): Promise<T> {
  const send = (token: string | null) =>
    fetch(BASE + path, {
      method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.headers ?? {}),
      },
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    });

  let res: Response;
  try {
    res = await send(accessToken);
    if (res.status === 401 && refreshHandler && !path.startsWith('/auth/')) {
      refreshing ??= refreshHandler().finally(() => {
        refreshing = null;
      });
      const fresh = await refreshing;
      if (fresh) res = await send(fresh);
    }
  } catch {
    throw new ApiError(0, 'NETWORK', 'No connection. Check your internet and try again.');
  }
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = json?.error ?? {};
    throw new ApiError(res.status, e.code ?? 'INTERNAL', e.message ?? 'Something went wrong. Please try again.', e.fields ?? {});
  }
  return json as T;
}

/** Upload a picked image or file; returns the new file id. */
export async function uploadFile(asset: { uri: string; fileName?: string | null; mimeType?: string | null }, query = ''): Promise<string> {
  const form = new FormData();
  const name = asset.fileName ?? 'photo.jpg';
  if (typeof document !== 'undefined') {
    const blob = await (await fetch(asset.uri)).blob();
    form.append('file', blob, name);
  } else {
    form.append('file', { uri: asset.uri, name, type: asset.mimeType ?? 'image/jpeg' } as any);
  }
  const res = await api<{ data: { id: string } }>(`/files${query}`, { form });
  return res.data.id;
}
