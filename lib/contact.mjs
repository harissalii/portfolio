import { json, log, readJson } from './http.mjs';

const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const oneLine = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
const multiLine = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();

export async function handleContact(request, env, fetchImpl = fetch) {
  const { data, error } = await readJson(request, 10_000);
  if (error) return error;
  if (data.website) { log('info', 'contact.honeypot'); return json(200, { ok: true }); }

  const name = oneLine(data.name);
  const email = String(data.email ?? '').trim();
  const message = multiLine(data.message);
  if (!name || name.length > 80) return json(400, { error: 'Enter your name (up to 80 characters).' });
  if (!EMAIL.test(email) || email.length > 120) return json(400, { error: 'Enter a valid email address.' });
  if (message.length < 10 || message.length > 4000) return json(400, { error: 'Write a message of 10 to 4000 characters.' });
  if (!env.RESEND_API_KEY || !env.CONTACT_TO || !env.CONTACT_FROM) {
    log('error', 'contact.not_configured');
    return json(503, { error: 'The form is not set up yet. Please email me directly.' });
  }

  // One deadline for both upstream calls, shorter than the browser's 8s timeout.
  const signal = AbortSignal.timeout(7000);
  try {
    if (env.TURNSTILE_SECRET_KEY) {
      if (!data.token) return json(400, { error: 'Complete the bot check and try again.' });
      const check = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST', signal,
        body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: String(data.token ?? '') }),
      });
      if (!(await check.json()).success) return json(400, { error: 'The bot check failed. Reload the page and try again.' });
    }
    const headers = { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' };
    // Same id on retry means Resend sends the email once.
    if (/^[\w-]{8,64}$/.test(data.id ?? '')) headers['idempotency-key'] = data.id;
    const sent = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST', signal, headers,
      body: JSON.stringify({ from: env.CONTACT_FROM, to: env.CONTACT_TO, reply_to: email,
        subject: `Portfolio message from ${name}`, text: `${message}\n\nFrom: ${name} <${email}>` }),
    });
    if (!sent.ok) throw new Error(`email service ${sent.status}`);
  } catch (err) {
    log('error', 'contact.send_failed', { reason: err.message });
    return json(502, { error: 'Your message could not be sent.' });
  }
  log('info', 'contact.sent');
  return json(200, { ok: true });
}
