// Renar Control Worker: API + app shell + 5-minute cron.
import { Hono } from 'hono';
import { ZodError } from 'zod';
import { checkAccess } from './auth';
import { HttpError } from './http';
import { log } from './lib';
import { syncMake } from './make';
import { sendDigest } from './digest';
import automations from './routes/automations';
import hooks from './routes/hooks';
import leads from './routes/leads';
import { clients, projects } from './routes/clients';
import website from './routes/website';
import { refreshSiteData, runSiteChecks } from './site';
import { refreshInstagram } from './instagram';
import content from './routes/content';
import quotes from './routes/quotes';
import templates from './routes/templates';
import followups from './routes/followups';
import payments from './routes/payments';
import reports from './routes/reports';
import { checkWaiting } from './followups';
import { APP_URL } from './email';
import today from './routes/today';
import records from './routes/records';
import settings from './routes/settings';
import inbox from './routes/inbox';
import { pruneInbox, receiveEmail } from './inbox';
import type { MeResponse } from '../shared/types';

type Vars = { email: string; dev: boolean };
const app = new Hono<{ Bindings: Env; Variables: Vars }>();

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');

function secure(headers: Headers) {
  headers.set('Content-Security-Policy', CSP);
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
}

app.use('*', async (c, next) => {
  await next();
  // Asset responses can be immutable; copy before editing headers.
  c.res = new Response(c.res.body, c.res);
  secure(c.res.headers);
});

app.get('/robots.txt', (c) => c.text('User-agent: *\nDisallow: /\n'));

// ---------- the lock ----------

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const DENIED_HTML = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0B1222;color:#EEF3FC;font:15px/1.5 system-ui,sans-serif}main{max-width:28rem;padding:2rem}h1{font-size:1.125rem;margin:0 0 .5rem}p{margin:0;color:#B6C2D6}</style></head><body><main><h1>${title}</h1><p>${body}</p></main></body></html>`;

// Webhooks (Make, Cal.com) come from outside: Access has a bypass rule for /hooks/*,
// and each hook checks its own HMAC signature or shared key instead.
app.route('/hooks', hooks);

app.use('*', async (c, next) => {
  if (c.req.path.startsWith('/hooks/')) return c.json({ error: 'not_found' }, 404);
  const auth = await checkAccess(c.req.raw, c.env);
  if (!auth.ok) {
    const isApi = c.req.path.startsWith('/api/');
    const copy =
      auth.status === 503
        ? ['Not set up yet', 'Cloudflare Access is not configured for Renar Control, so it stays locked.']
        : auth.status === 403
          ? ['No access', `This account${auth.email ? ` (${escapeHtml(auth.email)})` : ''} is not allowed into Renar Control. Check that OWNER_EMAIL in Cloudflare is exactly this address.`]
          : ['Sign in required', 'Open control.renarstudio.com again to sign in with Cloudflare Access.'];
    if (isApi) return c.json({ error: auth.reason }, auth.status);
    return c.html(DENIED_HTML(copy[0], copy[1]), auth.status);
  }
  c.set('email', auth.email);
  c.set('dev', auth.dev);
  await next();
});

// ---------- API ----------

const api = new Hono<{ Bindings: Env; Variables: Vars }>();

// CSRF: writes must come from this app (custom header forces a same-origin request).
api.use('*', async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    const origin = c.req.header('Origin');
    let sameOrigin = true;
    if (origin) {
      try { sameOrigin = new URL(origin).host === new URL(c.req.url).host; } catch { sameOrigin = false; }
    }
    if (c.req.header('X-Renar') !== '1' || !sameOrigin) {
      return c.json({ error: 'bad_origin' }, 403);
    }
  }
  await next();
  c.header('Cache-Control', 'no-store');
});

api.get('/me', (c) => c.json<MeResponse>({ email: c.get('email'), dev: c.get('dev') }));

api.get('/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 80);
  if (!q) return c.json([]);
  const like = `%${q.replace(/[%_]/g, '')}%`;
  const [scen, lead] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT 'scenario' AS type, CAST(id AS TEXT) AS id, name AS title FROM scenarios WHERE deleted = 0 AND name LIKE ? LIMIT 8").bind(like),
    c.env.DB.prepare("SELECT 'lead' AS type, id, name AS title FROM leads WHERE name LIKE ?1 OR email LIKE ?1 OR company LIKE ?1 ORDER BY created_at DESC LIMIT 8").bind(like),
  ]);
  return c.json([...lead.results, ...scen.results]);
});

api.route('/automations', automations);
api.route('/leads', leads);
api.route('/clients', clients);
api.route('/projects', projects);
api.route('/today', today);
api.route('/website', website);
api.route('/content', content);
api.route('/quotes', quotes);
api.route('/templates', templates);
api.route('/followups', followups);
api.route('/payments', payments);
api.route('/reports', reports);
api.route('/inbox', inbox);
api.route('/settings', settings);
api.route('/', records);

api.notFound((c) => c.json({ error: 'not_found' }, 404));

app.route('/api', api);

app.onError((err, c) => {
  if (err instanceof ZodError) return c.json({ error: 'invalid_input', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) }, 400);
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
  log('error', 'unhandled', { path: c.req.path, error: err.message, stack: err.stack });
  return c.json({ error: 'server_error' }, 500);
});

// ---------- app shell + static files ----------

app.all('*', async (c) => {
  const res = await c.env.ASSETS.fetch(c.req.raw);
  const out = new Response(res.body, res);
  const path = c.req.path;
  if (path.startsWith('/assets/') || path.startsWith('/fonts/')) out.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  else out.headers.set('Cache-Control', 'no-cache');
  return out;
});

export default {
  fetch: app.fetch,
  // hello@renarstudio.com → Email Routing "Send to a Worker" → here. Forwarded to Gmail, then stored.
  async email(message, env) {
    await receiveEmail(message, env);
  },
  async scheduled(controller, env, ctx) {
    log('info', 'cron', { cron: controller.cron, at: new Date(controller.scheduledTime).toISOString() });
    ctx.waitUntil(syncMake(env, env.DB));
    ctx.waitUntil(runSiteChecks(env, env.DB).catch((e) => log('error', 'site_checks', { error: (e as Error).message })));
    ctx.waitUntil(sendDigest(env, env.DB, { t: controller.scheduledTime }).catch(() => {}));
    ctx.waitUntil(checkWaiting(env, env.DB, APP_URL, controller.scheduledTime).catch((e) => log('error', 'lead_waiting', { error: (e as Error).message })));
    // Analytics + deploys: every 30 min (cached; the page can force a refresh).
    if (new Date(controller.scheduledTime).getUTCMinutes() % 30 < 5) {
      ctx.waitUntil(refreshSiteData(env, env.DB));
      ctx.waitUntil(pruneInbox(env.DB).catch((e) => log('error', 'inbox_prune', { error: (e as Error).message })));
      ctx.waitUntil(refreshInstagram(env, env.DB).catch((e) => log('error', 'instagram', { error: (e as Error).message })));
    }
  },
} satisfies ExportedHandler<Env>;
