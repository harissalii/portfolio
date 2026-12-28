(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  // Analytics, error log and Core Web Vitals. No cookies, no identifiers.
  const report = (type, name, value) => {
    navigator.sendBeacon?.('/api/collect', JSON.stringify({ type, name, value, path: location.pathname }));
  };
  addEventListener('error', (e) => { if (e.message) report('error', e.message); });
  addEventListener('unhandledrejection', (e) => report('error', String(e.reason)));
  document.addEventListener('click', (e) => { const el = e.target.closest('[data-track]'); if (el) report('click', el.dataset.track); });
  const vitals = {};
  const observe = (type, fn, extra) => {
    try { new PerformanceObserver((list) => list.getEntries().forEach(fn)).observe({ type, buffered: true, ...extra }); } catch { /* unsupported */ }
  };
  observe('largest-contentful-paint', (e) => { vitals.LCP = e.startTime; });
  observe('layout-shift', (e) => { if (!e.hadRecentInput) vitals.CLS = (vitals.CLS || 0) + e.value; });
  observe('event', (e) => { if (e.interactionId) vitals.INP = Math.max(vitals.INP || 0, e.duration); }, { durationThreshold: 40 });
  addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    for (const [name, value] of Object.entries(vitals)) { report('vital', name, Math.round(value * 1000) / 1000); delete vitals[name]; }
  });

  // Theme
  const theme = $('.theme-btn');
  const paintTheme = () => { theme.textContent = document.documentElement.dataset.theme === 'light' ? 'Dark mode' : 'Light mode'; };
  theme.addEventListener('click', () => {
    const light = document.documentElement.dataset.theme !== 'light';
    document.documentElement.dataset.theme = light ? 'light' : '';
    try { localStorage.setItem('theme', light ? 'light' : 'dark'); } catch { /* storage blocked */ }
    paintTheme();
    dispatchEvent(new Event('resize'));
  });
  paintTheme();

  // Mobile menu
  const menuBtn = $('.menu-btn');
  const menu = $('#menu');
  const setMenu = (open) => { menu.classList.toggle('open', open); menuBtn.setAttribute('aria-expanded', open); menuBtn.textContent = open ? 'Close' : 'Menu'; };
  menuBtn.addEventListener('click', () => setMenu(!menu.classList.contains('open')));
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.classList.contains('open')) { setMenu(false); menuBtn.focus(); } });

  // Image skeletons and failures
  $$('.media img').forEach((img) => {
    const box = img.parentElement;
    const done = () => box.classList.remove('loading');
    const fail = () => { done(); img.hidden = true; $('.media-fallback', box).hidden = false; };
    if (img.complete) { if (!img.naturalWidth) fail(); return; }
    box.classList.add('loading');
    img.addEventListener('load', done);
    img.addEventListener('error', fail);
  });

  // Project search, filter and load more
  const grid = $('.grid');
  if (grid) {
    const cards = $$('.card', grid);
    const q = $('#q');
    const more = $('.more');
    let tag = '';
    let limit = 9;
    const render = () => {
      const term = q.value.trim().toLowerCase();
      const found = cards.filter((c) => (!tag || c.dataset.tags.split('|').includes(tag)) && c.dataset.text.includes(term));
      cards.forEach((c) => { c.hidden = true; });
      found.slice(0, limit).forEach((c) => { c.hidden = false; });
      more.hidden = found.length <= limit;
      $('.empty').hidden = found.length > 0;
      $('.count').textContent = term || tag ? `${found.length} of ${cards.length} projects` : '';
    };
    const chips = $$('.chips button');
    const choose = (value) => { tag = value; limit = 9; chips.forEach((b) => b.setAttribute('aria-pressed', b.dataset.tag === value)); render(); };
    let timer;
    q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { limit = 9; render(); }, 300); });
    chips.forEach((b) => b.addEventListener('click', () => choose(b.dataset.tag)));
    $('#reset')?.addEventListener('click', () => { q.value = ''; choose(''); q.focus(); });
    more.addEventListener('click', () => { const next = limit; limit += 9; render(); $$('.card:not([hidden]) h3 a', grid)[next]?.focus(); });
    if (cards.length) { $('.filters').hidden = false; render(); }
  }

  // Contact form: show success at once, undo it if sending fails
  const form = $('#contact-form');
  if (form) {
    const sent = $('.sent');
    const toast = $('.toast');
    const error = $('.form-error');
    let last = { key: '', id: '' };
    if (form.dataset.sitekey) {
      $('.captcha').className = 'captcha cf-turnstile';
      $('.cf-turnstile').dataset.sitekey = form.dataset.sitekey;
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
      document.head.append(script);
    }
    $('button', toast).addEventListener('click', () => form.requestSubmit());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      toast.hidden = true;
      const data = Object.fromEntries(new FormData(form));
      const bad = !data.name.trim() ? ['name', 'Enter your name.']
        : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim()) ? ['email', 'Enter a valid email address.']
          : data.message.trim().length < 10 ? ['message', 'Write at least 10 characters.'] : null;
      $$('[aria-invalid]', form).forEach((el) => el.removeAttribute('aria-invalid'));
      error.textContent = bad ? bad[1] : '';
      if (bad) { form.elements[bad[0]].setAttribute('aria-invalid', 'true'); form.elements[bad[0]].focus(); return; }
      const key = JSON.stringify([data.name, data.email, data.message]);
      if (key !== last.key) last = { key, id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}` };
      form.hidden = true;
      sent.hidden = false;
      sent.focus({ preventScroll: true });
      try {
        const res = await fetch(form.action, {
          method: 'POST', signal: AbortSignal.timeout(8000), headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...data, id: last.id, token: data['cf-turnstile-response'] }),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Your message could not be sent.');
        form.reset();
        last = { key: '', id: '' };
      } catch (err) {
        sent.hidden = true;
        form.hidden = false;
        $('p', toast).textContent = err.name === 'TimeoutError' || err.name === 'TypeError'
          ? 'No answer from the server. Check your connection.' : err.message;
        toast.hidden = false;
        window.turnstile?.reset();
      }
    });
  }

  // Hero shape: a slowly turning wireframe knot, lit by the two theme colours.
  const canvas = $('.knot');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const P = 2, Q = 3, SEG = 140, SIDES = 8;
    const at = (t) => { const r = 2 + Math.cos(Q * t); return [r * Math.cos(P * t), r * Math.sin(P * t), -Math.sin(Q * t)]; };
    const unit = (v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const rings = Array.from({ length: SEG }, (_, i) => {
      const t = (i / SEG) * Math.PI * 2, c = at(t), d = at(t + 0.01);
      const tangent = unit(d.map((x, k) => x - c[k])), side = unit(cross(tangent, [0, 0, 1])), up = cross(side, tangent);
      return Array.from({ length: SIDES }, (_, j) => { const a = (j / SIDES) * Math.PI * 2; return c.map((x, k) => x + 0.56 * (Math.cos(a) * side[k] + Math.sin(a) * up[k])); });
    });
    let w, h, warm, cool, angle = 0.6, visible = true, frame = 0, previous = 0;
    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      const wide = w >= 1024;
      const size = Math.min(w, h) / (wide ? 7 : 12);
      const cx = w * (wide ? 0.72 : 0.84), cy = h * (wide ? 0.46 : 0.07);
      const points = rings.map((ring) => ring.map(([x, y, z]) => {
        const x1 = x * Math.cos(angle) + z * Math.sin(angle), z1 = z * Math.cos(angle) - x * Math.sin(angle);
        const y1 = y * Math.cos(0.5) - z1 * Math.sin(0.5), z2 = y * Math.sin(0.5) + z1 * Math.cos(0.5);
        const f = 10 / (10 - z2);
        return [cx + x1 * f * size, cy + y1 * f * size];
      }));
      const paint = ctx.createLinearGradient(cx + size * 3, cy - size * 3, cx - size * 3, cy + size * 3);
      paint.addColorStop(0, warm);
      paint.addColorStop(1, cool);
      ctx.strokeStyle = paint;
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.42;
      ctx.beginPath();
      points.forEach((ring, i) => {
        const next = points[(i + 1) % SEG];
        ring.forEach((p, j) => { ctx.moveTo(...p); ctx.lineTo(...next[j]); ctx.moveTo(...p); ctx.lineTo(...ring[(j + 1) % SIDES]); });
      });
      ctx.stroke();
    };
    const size = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const css = getComputedStyle(document.documentElement);
      warm = css.getPropertyValue('--warm').trim(); cool = css.getPropertyValue('--cool').trim();
      draw();
    };
    // About 20 frames a second, and only while on screen.
    const tick = (now) => {
      frame = 0;
      if (now - previous > 50) { previous = now; angle += 0.006; draw(); }
      play();
    };
    const play = () => { if (!frame && visible && !still.matches) frame = requestAnimationFrame(tick); };
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; play(); }).observe(canvas);
    addEventListener('resize', size);
    size();
    play();
  }
})();
