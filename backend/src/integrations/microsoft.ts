import crypto from 'node:crypto';
import { http } from './http';

// Microsoft 365 (Entra ID) sign-in for a person's own mailbox: authorization code with PKCE.
// The bank's IT registers one app and gives the Bank Admin its tenant ID, client ID and secret.
// The app gets permission to read and send that person's mail over IMAP and SMTP, nothing else.

export interface MicrosoftConfig {
  tenantId: string;
  clientId: string;
  clientSecret: string;
}
export const MS_SCOPES = [
  'offline_access',
  'openid',
  'email',
  'profile',
  'https://outlook.office.com/IMAP.AccessAsUser.All',
  'https://outlook.office.com/SMTP.Send',
];
export const M365_SERVERS = {
  imapHost: 'outlook.office365.com',
  imapPort: 993,
  imapSecure: true,
  smtpHost: 'smtp.office365.com',
  smtpPort: 587,
  smtpSecure: false,
};

const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function pkce() {
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge, state: b64url(crypto.randomBytes(24)) };
}

const base = (cfg: MicrosoftConfig) => `https://login.microsoftonline.com/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0`;

export function authorizeUrl(cfg: MicrosoftConfig, o: { state: string; challenge: string; redirectUri: string; loginHint?: string }) {
  const q = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: 'code',
    redirect_uri: o.redirectUri,
    response_mode: 'query',
    scope: MS_SCOPES.join(' '),
    state: o.state,
    code_challenge: o.challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
    ...(o.loginHint ? { login_hint: o.loginHint } : {}),
  });
  return `${base(cfg)}/authorize?${q}`;
}

export interface MsTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // ms
  email?: string;
  name?: string;
}

export class MicrosoftError extends Error {
  constructor(
    message: string,
    public reauth: boolean,
  ) {
    super(message);
  }
}

async function tokenCall(cfg: MicrosoftConfig, params: Record<string, string>): Promise<MsTokens> {
  const res = await http.fetch(`${base(cfg)}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, scope: MS_SCOPES.join(' '), ...params }).toString(),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) {
    const reauth = j.error === 'invalid_grant' || j.error === 'interaction_required';
    throw new MicrosoftError(
      `Microsoft: ${String(j.error_description ?? j.error ?? res.status)
        .split('\n')[0]
        .slice(0, 200)}`,
      reauth,
    );
  }
  const claims = j.id_token ? idClaims(j.id_token, cfg) : {};
  return {
    accessToken: j.access_token,
    refreshToken: j.refresh_token ?? params.refresh_token,
    expiresAt: Date.now() + Number(j.expires_in ?? 3600) * 1000,
    email: (claims.email ?? claims.preferred_username)?.toLowerCase(),
    name: claims.name,
  };
}

/**
 * The id token comes straight from Microsoft's token endpoint over TLS, so its signature is not
 * re-verified (the TLS layer is the trust anchor). We do validate the structural claims as basic
 * sanity before reading the email/name from the payload.
 */
function idClaims(idToken: string, cfg: MicrosoftConfig): any {
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return {};
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    // Sanity-check the token is for this app and has not expired.
    if (claims.aud !== cfg.clientId) return {};
    if (typeof claims.exp === 'number' && claims.exp * 1000 < Date.now()) return {};
    const validIssuers = [
      `https://login.microsoftonline.com/${cfg.tenantId}/v2.0`,
      `https://sts.windows.net/${cfg.tenantId}/`,
    ];
    if (!validIssuers.includes(claims.iss)) return {};
    return claims;
  } catch {
    return {};
  }
}

export const exchangeCode = (cfg: MicrosoftConfig, code: string, verifier: string, redirectUri: string) =>
  tokenCall(cfg, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri });
export const refreshTokens = (cfg: MicrosoftConfig, refreshToken: string) => tokenCall(cfg, { grant_type: 'refresh_token', refresh_token: refreshToken });
