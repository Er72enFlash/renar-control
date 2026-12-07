// Second lock behind Cloudflare Access: verify the Access JWT on every request.
// Fails closed: if Access is not configured, nobody gets in.
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { secret, log } from './lib';

// Key sets are cached per team domain for the isolate's lifetime (keys, not request state).
const jwksByTeam = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function jwksFor(teamDomain: string) {
  let set = jwksByTeam.get(teamDomain);
  if (!set) {
    set = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`), { cacheMaxAge: 60 * 60 * 1000 });
    jwksByTeam.set(teamDomain, set);
  }
  return set;
}

export type AuthResult = { ok: true; email: string; dev: boolean } | { ok: false; status: 401 | 403 | 503; reason: string; email?: string };

function isLocal(url: URL) {
  return url.hostname === 'localhost' || url.hostname === '127.0.0.1';
}

function tokenFrom(req: Request): string | null {
  const h = req.headers.get('Cf-Access-Jwt-Assertion');
  if (h) return h;
  const cookie = req.headers.get('Cookie') ?? '';
  const m = cookie.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return m ? m[1] : null;
}

export async function checkAccess(req: Request, env: Env): Promise<AuthResult> {
  const url = new URL(req.url);
  if (secret(env, 'DEV_AUTH_BYPASS') === '1' && isLocal(url)) {
    return { ok: true, email: secret(env, 'OWNER_EMAIL') ?? 'dev@localhost', dev: true };
  }

  const team = secret(env, 'ACCESS_TEAM_DOMAIN')?.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const aud = secret(env, 'ACCESS_AUD');
  const owner = secret(env, 'OWNER_EMAIL')?.trim().toLowerCase();
  if (!team || !aud || !owner) return { ok: false, status: 503, reason: 'access_not_configured' };

  const token = tokenFrom(req);
  if (!token) return { ok: false, status: 401, reason: 'no_token' };

  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, jwksFor(team), { issuer: `https://${team}`, audience: aud }));
  } catch (e) {
    log('warn', 'access_jwt_invalid', { error: (e as Error).message });
    return { ok: false, status: 401, reason: 'invalid_token' };
  }
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
  if (email !== owner) {
    log('warn', 'access_wrong_user', { email });
    return { ok: false, status: 403, reason: 'not_owner', email };
  }
  return { ok: true, email, dev: false };
}
