// Runs before first paint so there is no colour flash.
document.documentElement.classList.add('js');
try { if (localStorage.getItem('theme') === 'light') document.documentElement.dataset.theme = 'light'; } catch (e) { /* storage blocked */ }
