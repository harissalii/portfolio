// Turns content/*.json into the finished site in dist/.
import { readFile, writeFile, mkdir, rm, cp, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { esc, safeUrl, slugify, isHex, textOn } from './util.mjs';

const sharp = createRequire(import.meta.url)('sharp');
const root = path.join(import.meta.dirname, '..');
const content = path.resolve(root, process.env.CONTENT_DIR || 'content');
const out = path.resolve(root, process.env.OUT_DIR || 'dist');
const readJson = async (file) => JSON.parse(await readFile(path.join(content, file), 'utf8'));
const write = async (file, data) => { const to = path.join(out, file); await mkdir(path.dirname(to), { recursive: true }); await writeFile(to, data); };

const site = await readJson('site.json');
const projects = await readJson('projects.json');
for (const key of ['name', 'role']) if (!site[key]) throw new Error(`Profile: "${key}" is empty.`);
const slugs = new Set();
for (const p of projects) {
  p.slug = slugify(p.title || '');
  if (!p.slug || slugs.has(p.slug)) throw new Error(`Projects: every project needs its own title ("${p.title || ''}").`);
  slugs.add(p.slug);
  p.tags = (p.tags || []).filter(Boolean);
}
const siteUrl = (site.siteUrl || process.env.URL || '').replace(/\/$/, '');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

// Editor paths look like /uploads/folder/file.png; never read outside the uploads folder.
const uploadPath = (ref) => {
  const base = path.join(content, 'uploads');
  const file = path.join(base, String(ref).replace(/^\/?uploads\//, ''));
  if (!file.startsWith(base + path.sep)) throw new Error('path is outside uploads');
  return file;
};

// Project images become two WebP sizes with known dimensions; the large one stays under 200KB.
for (const p of projects) {
  if (!p.image) continue;
  try {
    const source = await readFile(uploadPath(p.image));
    const variants = [];
    for (const width of [640, 1280]) {
      let quality = 80, result;
      do {
        result = await sharp(source).rotate().resize({ width, withoutEnlargement: true }).webp({ quality }).toBuffer({ resolveWithObject: true });
        quality -= 10;
      } while (result.data.length > 200_000 && quality >= 30);
      const name = `/img/${p.slug}-${width}.webp`;
      await write(name, result.data);
      variants.push({ src: name, width: result.info.width, height: result.info.height });
    }
    p.img = variants;
  } catch (err) { console.warn(`Image for "${p.title}" could not be used: ${err.message}`); }
}

let resume = '';
if (site.resume) {
  try { await cp(uploadPath(site.resume), path.join(out, 'uploads', path.basename(site.resume))); resume = `/uploads/${encodeURIComponent(path.basename(site.resume))}`; }
  catch { console.warn('Resume file not found; the resume link is hidden.'); }
}

const ext = 'target="_blank" rel="noopener noreferrer"';
const link = (url, label, cls = '', track = '') => (safeUrl(url)
  ? `<a class="${cls}" href="${esc(safeUrl(url))}"${/^https?:/i.test(url) ? ` ${ext}` : ''}${track ? ` data-track="${esc(track)}"` : ''}>${esc(label)}</a>` : '');
const paragraphs = (text) => String(text || '').split(/\n\s*\n/).filter(Boolean).map((t) => `<p>${esc(t.trim())}</p>`).join('');
const tags = (list) => (list.length ? `<ul class="tags">${list.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '');

const media = (p, { eager = false, sizes = '(min-width: 1024px) 560px, 100vw' } = {}) => (p.img
  ? `<div class="media"><img src="${p.img[1].src}" srcset="${p.img.map((v) => `${v.src} ${v.width}w`).join(', ')}" sizes="${sizes}" width="${p.img[1].width}" height="${p.img[1].height}" alt="${esc(p.alt || `Screenshot of ${p.title}`)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"><p class="media-fallback" hidden>Image unavailable</p></div>`
  : '<div class="media"><p class="media-fallback">No image yet</p></div>');

const nav = (home) => `<header class="bar"><a class="brand" href="/">${esc(site.name)}</a>
<button class="menu-btn" type="button" aria-expanded="false" aria-controls="menu">Menu</button>
<nav id="menu" aria-label="Main">
<a href="${home}#work">Work</a><a href="${home}#about">About</a>${site.experience?.length ? `<a href="${home}#experience">Experience</a>` : ''}<a href="${home}#contact">Contact</a>
${resume ? `<a href="${resume}" data-track="resume">Resume</a>` : ''}
<button class="theme-btn" type="button">Light mode</button></nav></header>`;

const page = ({ url, title, description, body, home = '/', image = '/og.png', noindex = false }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(siteUrl + url)}">`}
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(siteUrl + url)}"><meta property="og:image" content="${esc(siteUrl + image)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${esc(siteUrl + image)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/InterDisplay-Bold.woff" as="font" type="font/woff" crossorigin>
<link rel="preload" href="/fonts/Inter-Regular.woff" as="font" type="font/woff" crossorigin>
<link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/theme.css">
<script src="/theme.js"></script><script src="/app.js" defer></script></head>
<body><a class="skip" href="#main">Skip to content</a>
<div class="ambient" aria-hidden="true"></div>
${nav(home)}
<main id="main">${body}</main>
<footer><p>${esc(site.name)}, ${esc(site.location || '')}</p><p>${link(site.github, 'GitHub', '', 'github')}${link(site.linkedin, 'LinkedIn', '', 'linkedin')}</p></footer>
<div class="toast" role="alert" hidden><p></p><button type="button">Try again</button></div>
</body></html>`;

const featured = projects.find((p) => p.title === site.featured) || projects[0];
const allTags = [...new Set(projects.flatMap((p) => p.tags))].sort();
const card = (p, i) => `<li class="card glass"${i >= 9 ? ' hidden' : ''} data-tags="${esc(p.tags.join('|'))}" data-text="${esc(`${p.title} ${p.summary} ${p.tags.join(' ')}`.toLowerCase())}">
${media(p)}<h3><a href="/projects/${p.slug}/" data-track="project:${p.slug}">${esc(p.title)}</a></h3><p>${esc(p.summary)}</p>${tags(p.tags)}</li>`;

const home = `
<section class="hero" aria-labelledby="name">
<canvas class="knot" aria-hidden="true"></canvas>
<div class="hero-text"><h1 id="name">${esc(site.name)}</h1><p class="role">${esc(site.role)}</p><p class="tagline">${esc(site.tagline)}</p>
<p class="actions"><a class="btn" href="#contact">Get in touch</a>${link(site.github, 'GitHub', 'btn ghost', 'github')}${link(site.linkedin, 'LinkedIn', 'btn ghost', 'linkedin')}</p>
${site.availability ? `<p class="status">${esc(site.availability)}</p>` : ''}</div>
${featured ? `<article class="feature glass">${media(featured, { eager: true })}<h2><a href="/projects/${featured.slug}/" data-track="project:${featured.slug}">${esc(featured.title)}</a></h2><p>${esc(featured.summary)}</p></article>` : ''}
</section>
<section id="about" class="about glass" aria-labelledby="about-h"><h2 id="about-h">About</h2><div class="prose">${paragraphs(site.about)}</div>
<dl class="skills">${(site.skills || []).map((s) => `<div><dt>${esc(s.group)}</dt><dd>${tags(s.items || [])}</dd></div>`).join('')}</dl></section>
<section id="work" aria-labelledby="work-h"><h2 id="work-h">Work</h2>
<div class="filters" hidden><label>Search projects<input type="search" id="q" autocomplete="off"></label>
<div class="chips" role="group" aria-label="Filter by technology"><button type="button" aria-pressed="true" data-tag="">All</button>${allTags.map((t) => `<button type="button" aria-pressed="false" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>
<p class="count" role="status"></p>
<ul class="grid">${projects.map(card).join('')}</ul>
<div class="empty glass"${projects.length ? ' hidden' : ''}><p>${projects.length ? 'No projects match that search.' : 'No projects yet. Add one in the content editor.'}</p>${projects.length ? '<button type="button" class="btn ghost" id="reset">Show all projects</button>' : ''}</div>
<button type="button" class="btn ghost more" hidden>Load more</button></section>
${site.experience?.length ? `<section id="experience" aria-labelledby="exp-h"><h2 id="exp-h">Experience</h2><ol class="timeline">${site.experience.map((e) => `<li><p class="period">${esc(e.period)}</p><div><h3>${esc(e.title)}, ${esc(e.place)}</h3><p>${esc(e.summary)}</p></div></li>`).join('')}</ol></section>` : ''}
<section id="contact" class="contact glass" aria-labelledby="contact-h"><div><h2 id="contact-h">Contact</h2><p>Tell me about the role or project. You can also email ${link(`mailto:${site.email}`, site.email)}.</p></div>
<div><form id="contact-form" action="/api/contact" method="post" novalidate data-sitekey="${esc(site.turnstileSiteKey)}">
<label>Name<input name="name" autocomplete="name" maxlength="80" required></label>
<label>Email<input name="email" type="email" autocomplete="email" maxlength="120" required></label>
<label>Message<textarea name="message" rows="5" minlength="10" maxlength="4000" required></textarea></label>
<label class="trap" aria-hidden="true">Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label>
<div class="captcha"></div><p class="form-error" role="alert"></p>
<button class="btn" type="submit">Send message</button>
<noscript><p>The form needs JavaScript. Please use the email link instead.</p></noscript></form>
<p class="sent" role="status" tabindex="-1" hidden>Message sent. I will reply by email.</p></div></section>`;

const description = `${site.name}, ${site.role}. ${site.tagline}`;
await write('index.html', page({ url: '/', title: `${site.name}: ${site.role}`, description, body: home, home: '' }));
for (const p of projects) {
  await write(`projects/${p.slug}/index.html`, page({
    url: `/projects/${p.slug}/`, title: `${p.title} by ${site.name}`, description: p.summary || description,
    body: `<article class="project glass"><h1>${esc(p.title)}</h1><p class="role">${esc(p.summary)}</p>${media(p, { eager: true, sizes: '(min-width: 1024px) 960px, 100vw' })}
<div class="prose">${paragraphs(p.body)}</div>${tags(p.tags)}
<p class="actions">${link(p.live, 'Open live site', 'btn', `live:${p.slug}`)}${link(p.code, 'View code', 'btn ghost', `code:${p.slug}`)}<a class="btn ghost" href="/#work">Back to all projects</a></p></article>`,
  }));
}
await write('404.html', page({ url: '/404', title: `Page not found: ${site.name}`, description, noindex: true,
  body: '<section class="project glass"><h1>Page not found</h1><p class="role">That link does not lead anywhere.</p><p class="actions"><a class="btn" href="/">Back to home</a></p></section>' }));

// Theme colours from the editor. Invalid values fall back to the defaults.
const warm = isHex(site.warmLight) ? site.warmLight : '#ffb454';
const cool = isHex(site.coolLight) ? site.coolLight : '#3cc7c0';
await write('theme.css', `:root{--warm:${warm};--cool:${cool};--on-warm:${textOn(warm)}}`);

const initials = site.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
await write('favicon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#0d1524"/><text x="32" y="43" text-anchor="middle" font-family="system-ui,sans-serif" font-size="30" font-weight="700" fill="${warm}">${esc(initials)}</text></svg>`);
await write('og.png', await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#0d1524"/><circle cx="1050" cy="100" r="360" fill="${warm}" opacity=".16"/><circle cx="900" cy="640" r="380" fill="${cool}" opacity=".16"/><text x="80" y="320" font-family="Inter,Arial,sans-serif" font-size="88" font-weight="700" fill="#eaf0f7">${esc(site.name)}</text><text x="80" y="400" font-family="Inter,Arial,sans-serif" font-size="40" fill="#a9b8cc">${esc(site.role)}</text></svg>`)).png().toBuffer());

const urls = ['/', ...projects.map((p) => `/projects/${p.slug}/`)];
await write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${esc(siteUrl + u)}</loc></url>`).join('')}</urlset>`);
await write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n`);

const turnstile = site.turnstileSiteKey ? ' https://challenges.cloudflare.com' : '';
await write('_headers', `/*
  Content-Security-Policy: default-src 'self'; script-src 'self'${turnstile}; frame-src ${turnstile.trim() || "'none'"}; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
/fonts/*
  Cache-Control: public, max-age=31536000, immutable
`);

// Conservative minify: comments and indentation only, so behaviour cannot change.
const css = await readFile(path.join(root, 'src/styles.css'), 'utf8');
await write('styles.css', css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/ ?([{};,]) ?/g, '$1').replace(/: /g, ':'));
for (const file of ['app.js', 'theme.js']) {
  const js = await readFile(path.join(root, 'src', file), 'utf8');
  await write(file, js.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//')).join('\n'));
}
await cp(path.join(root, 'src/fonts'), path.join(out, 'fonts'), { recursive: true });
console.log(`Built ${urls.length + 1} pages (${(await stat(path.join(out, 'index.html'))).size} bytes of home page).`);
