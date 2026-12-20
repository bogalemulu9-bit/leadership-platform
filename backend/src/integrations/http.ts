// Outgoing HTTP goes through here so tests can replace it with a fake.
export const http = {
  fetch: (url: string, init?: RequestInit): Promise<Response> => fetch(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(15_000) }),
};
