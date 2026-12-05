/* Applies the saved (or system) theme before first paint. Loaded in <head>. */
(() => {
  let t = null;
  try { t = localStorage.getItem('swaad-theme'); } catch (e) { /* storage blocked */ }
  if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
})();
