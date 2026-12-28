import { json, log, readJson } from './http.mjs';

const TYPES = { click: null, error: null, vital: ['LCP', 'CLS', 'INP'] };
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]+/g, ' ').slice(0, n);
const day = (d) => d.toISOString().slice(0, 10);
export const yesterday = () => day(new Date(Date.now() - 864e5));

// No cookies, no IP, no user agent: only what is listed here is recorded.
export async function handleCollect(request, store, write = console.log) {
  const { data, error } = await readJson(request, 2000);
  if (error) return error;
  if (!(data.type in TYPES) || (TYPES[data.type] && !TYPES[data.type].includes(data.name))) return json(400, { error: 'Unknown event' });
  const value = Number.isFinite(data.value) ? data.value : undefined;
  write(JSON.stringify({ time: new Date().toISOString(), level: data.type === 'error' ? 'error' : 'info',
    event: data.type, name: clean(data.name, 200), path: clean(data.path, 200), value }));
  if (store && data.name === 'LCP' && value > 0 && value < 120000) {
    try { await store.set(`${day(new Date())}/${crypto.randomUUID()}`, String(Math.round(value))); }
    catch (err) { log('error', 'collect.store_failed', { reason: err.message }); }
  }
  return new Response(null, { status: 204 });
}

export const p95 = (values) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];

export async function checkP95(store, date, env, fetchImpl = fetch) {
  const { blobs } = await store.list({ prefix: `${date}/` });
  const values = [];
  for (const { key } of blobs.slice(0, 1000)) values.push(Number(await store.get(key)));
  const result = values.length ? p95(values) : 0;
  log('info', 'vitals.daily', { date, samples: values.length, lcpP95: result });
  // Under 20 samples, p95 is just the single slowest visit.
  if (values.length >= 20 && result > 2500) {
    log('warn', 'vitals.slow', { date, lcpP95: result });
    if (env.RESEND_API_KEY && env.CONTACT_TO && env.CONTACT_FROM) {
      await fetchImpl('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(8000),
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: env.CONTACT_FROM, to: env.CONTACT_TO, subject: 'Portfolio is loading slowly',
          text: `On ${date}, p95 Largest Contentful Paint was ${result} ms across ${values.length} visits (limit 2500 ms).` }),
      });
    }
  }
  for (const { key } of blobs.slice(0, 1000)) await store.delete(key);
}
