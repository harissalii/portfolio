import test from 'node:test';
import assert from 'node:assert/strict';
import { handleContact } from '../lib/contact.mjs';
import { handleCollect, p95, checkP95 } from '../lib/collect.mjs';
import { esc, safeUrl, slugify, textOn } from '../scripts/util.mjs';

const env = { RESEND_API_KEY: 'k', CONTACT_TO: 'me@example.com', CONTACT_FROM: 'site@example.com' };
const good = { name: 'Ada', email: 'ada@example.com', message: 'Hello there, I have a role for you.' };
const req = (body, headers = {}) => new Request('https://site.test/api/contact', {
  method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://site.test', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body) });
const ok = () => { const calls = []; const f = async (url, o) => { calls.push({ url, o }); return Response.json({ success: true }); }; f.calls = calls; return f; };

test('valid message is emailed with reply-to', async () => {
  const f = ok(); const r = await handleContact(req(good), env, f);
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(f.calls[0].o.body).reply_to, 'ada@example.com');
  assert.ok(f.calls[0].o.signal, 'upstream call has a timeout');
});
test('honeypot is accepted silently and nothing is sent', async () => {
  const f = ok(); const r = await handleContact(req({ ...good, website: 'spam' }), env, f);
  assert.equal(r.status, 200); assert.equal(f.calls.length, 0);
});
test('bad input, header injection, wrong origin and huge bodies are rejected', async () => {
  for (const [body, headers, status] of [
    [{ ...good, email: 'nope' }, {}, 400], [{ ...good, email: 'a@b.co\r\nBcc: x@y.co' }, {}, 400],
    [{ ...good, message: '' }, {}, 400], ['{broken', {}, 400], ['null', {}, 400],
    [good, { origin: 'https://evil.test' }, 403], [{ ...good, message: 'x'.repeat(20000) }, {}, 413]]) {
    assert.equal((await handleContact(req(body, headers), env, ok())).status, status);
  }
});
test('markup is not sent as HTML', async () => {
  const f = ok(); await handleContact(req({ ...good, message: '<img src=x onerror=1> hi there friend' }), env, f);
  const sent = JSON.parse(f.calls[0].o.body); assert.equal(sent.html, undefined); assert.ok(sent.text);
});
test('missing keys and upstream failure give errors, not success', async () => {
  assert.equal((await handleContact(req(good), {}, ok())).status, 503);
  assert.equal((await handleContact(req(good), env, async () => new Response('', { status: 500 }))).status, 502);
  assert.equal((await handleContact(req(good), env, async () => { throw new Error('timeout'); })).status, 502);
});
test('captcha is enforced when a secret is configured', async () => {
  const r = await handleContact(req(good), { ...env, TURNSTILE_SECRET_KEY: 's' }, ok());
  assert.equal(r.status, 400);
});

const memory = () => { const m = new Map(); return { m, set: async (k, v) => m.set(k, v), get: async (k) => m.get(k),
  list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
  delete: async (k) => m.delete(k) }; };
const beacon = (body) => new Request('https://site.test/api/collect', { method: 'POST', headers: { origin: 'https://site.test' }, body: JSON.stringify(body) });

test('events are logged as JSON, LCP samples stored, junk refused', async () => {
  const store = memory(); const lines = [];
  const r = await handleCollect(beacon({ type: 'vital', name: 'LCP', value: 1800, path: '/' }), store, (l) => lines.push(l));
  assert.equal(r.status, 204); assert.equal(store.m.size, 1); assert.equal(JSON.parse(lines[0]).name, 'LCP');
  assert.equal((await handleCollect(beacon({ type: 'nope', name: 'x' }), store, () => {})).status, 400);
});
test('p95 alert fires only above 2.5s with enough samples', async () => {
  assert.equal(p95(Array.from({ length: 100 }, (_, i) => i + 1)), 95);
  for (const [value, expected] of [[3000, 1], [1000, 0]]) {
    const store = memory(); for (let i = 0; i < 30; i++) await store.set(`2026-01-01/${i}`, String(value));
    const sent = []; await checkP95(store, '2026-01-01', env, async (...a) => { sent.push(a); return new Response('{}'); });
    assert.equal(sent.length, expected);
  }
});
test('content helpers neutralise hostile values', () => {
  assert.equal(esc('<a "b">'), '&lt;a &quot;b&quot;&gt;');
  assert.equal(safeUrl('javascript:alert(1)'), ''); assert.equal(safeUrl('//evil.test'), '');
  assert.equal(safeUrl('https://github.com/x'), 'https://github.com/x');
  assert.equal(slugify('  Héllo, World! '), 'hello-world');
  assert.equal(textOn('#ffb454'), '#0b1220'); assert.equal(textOn('#123456'), '#ffffff');
});
