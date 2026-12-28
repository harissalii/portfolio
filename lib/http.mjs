export const json = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
export const log = (level, event, data = {}) => console.log(JSON.stringify({ time: new Date().toISOString(), level, event, ...data }));

// Reads a small same-origin POST body. Returns { error } or { data }.
export async function readJson(request, maxBytes) {
  if (request.method !== 'POST') return { error: json(405, { error: 'Method not allowed' }) };
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return { error: json(403, { error: 'Wrong origin' }) };
  if (Number(request.headers.get('content-length') || 0) > maxBytes) return { error: json(413, { error: 'Too large' }) };
  const text = await request.text();
  if (text.length > maxBytes) return { error: json(413, { error: 'Too large' }) };
  try {
    const data = JSON.parse(text);
    if (data && typeof data === 'object' && !Array.isArray(data)) return { data };
  } catch { /* fall through */ }
  return { error: json(400, { error: 'Invalid request' }) };
}
