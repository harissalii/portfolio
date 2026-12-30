// Runs before first paint so there is no colour flash.
document.documentElement.classList.add('js');
try { if (localStorage.getItem('theme') === 'spidey') document.documentElement.dataset.theme = 'spidey'; } catch (e) { /* storage blocked */ }
try { const m = localStorage.getItem('motion'); if (m === 'off' || m === 'on') document.documentElement.dataset.motion = m; } catch (e) { /* storage blocked */ }
