/* Swaad shared runtime: API client, helpers, header/footer, notifications, toasts. No framework, no inline handlers (CSP-safe). */
(() => {
  const S = (window.Swaad = {});
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  S.$ = $; S.$$ = $$;

  // ---------- helpers ----------
  S.esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  S.money = (n) => 'Rs. ' + Math.round(Number(n) || 0).toLocaleString('en-IN');
  S.date = (d, withTime) => {
    if (!d) return '';
    const dt = new Date(String(d).length <= 10 ? d + 'T00:00:00' : String(d).replace(' ', 'T') + 'Z');
    return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
  };
  S.ago = (d) => {
    const s = (Date.now() - new Date(String(d).replace(' ', 'T') + 'Z')) / 1000;
    if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)} min ago`; if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    return s < 604800 ? `${Math.floor(s / 86400)} d ago` : S.date(d);
  };
  S.stars = (n, count) => {
    const r = Math.round(n || 0);
    return `<span class="stars" role="img" aria-label="${r} out of 5 stars">${'★'.repeat(r)}<span class="off">${'★'.repeat(5 - r)}</span>${count != null ? `<small>(${count})</small>` : ''}</span>`;
  };
  const LEAF = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#4db6ac"/><stop offset="1" stop-color="#00695c"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/><path d="M100 150V90M100 110c-30 0-40-25-40-45 25 0 40 15 40 45zm0 0c30 0 40-25 40-45-25 0-40 15-40 45z" fill="none" stroke="#e0f7f4" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><text x="100" y="178" text-anchor="middle" font-family="Georgia,serif" font-size="22" fill="#e0f7f4">स्वाद</text></svg>');
  const PERSON = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#cfe9e5"/><circle cx="50" cy="38" r="18" fill="#6a8f8a"/><path d="M14 100c2-26 18-36 36-36s34 10 36 36z" fill="#6a8f8a"/></svg>');
  S.src = (p) => (!p ? LEAF : /^(https?:|data:|\/)/.test(p) ? p : '/' + encodeURI(p));
  S.avatar = (u) => S.src(u && u.avatar ? u.avatar : 'assets/user.jpg');
  document.addEventListener('error', (e) => {            // missing image => friendly placeholder (never a broken icon)
    const t = e.target; if (!(t instanceof HTMLImageElement) || t.dataset.fb) return;
    t.dataset.fb = '1'; t.src = /avatar|ravatar|thumb/.test(t.className) ? PERSON : LEAF;
  }, true);

  // ---------- API ----------
  S.api = async (method, url, body) => {
    let res;
    try { res = await fetch(url, { method, headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined }); }
    catch { throw Object.assign(new Error('Cannot reach the server. Check your connection and try again.'), { status: 0 }); }
    let data = null; try { data = await res.json(); } catch { /* empty */ }
    if (!res.ok) throw Object.assign(new Error((data && data.error) || `Request failed (${res.status})`), { status: res.status, data });
    return data;
  };
  S.get = (u) => S.api('GET', u); S.post = (u, b = {}) => S.api('POST', u, b); S.put = (u, b = {}) => S.api('PUT', u, b); S.del = (u) => S.api('DELETE', u);

  // ---------- toasts ----------
  S.toast = (msg, type = '') => {
    let box = $('#toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('aria-live', 'polite'); document.body.append(box); }
    const t = document.createElement('div'); t.className = 'toast ' + type; t.textContent = msg; box.append(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, type === 'err' ? 5200 : 3200);
  };
  S.busy = async (btn, fn) => { const o = btn.textContent; btn.disabled = true; btn.textContent = 'Please wait…'; try { return await fn(); } finally { btn.disabled = false; btn.textContent = o; } };
  S.showError = (form, msg) => { const el = $('.form-error', form) || $('.form-error'); if (!el) return S.toast(msg, 'err'); el.textContent = msg; el.classList.add('show'); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  S.clearError = (form) => { const el = $('.form-error', form); if (el) el.classList.remove('show'); };
  S.form = (form) => Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
  S.fill = (form, obj) => { for (const el of form.elements) if (el.name && obj && obj[el.name] != null && el.type !== 'file' && el.type !== 'password') el.value = obj[el.name]; };

  // ---------- session ----------
  S.me = null; S.config = null; S.unread = 0;
  S.load = async () => {
    const [m, c] = await Promise.all([S.get('/api/auth/me'), S.get('/api/config')]);
    S.me = m.user; S.unread = m.unread; S.config = c; return S.me;
  };
  S.requireRole = (...roles) => {
    if (!S.me) { location.href = '/login.html?next=' + encodeURIComponent(location.pathname + location.search + location.hash); return false; }
    if (roles.length && !roles.includes(S.me.role)) { location.href = '/'; return false; }
    return true;
  };
  S.home = (u) => ({ customer: '/profile.html', seller: '/seller.html', admin: '/admin.html' }[u && u.role] || '/login.html');

  // ---------- header ----------
  const NOTIF_ICON = { order: '📦', payment: '💳', delivery: '🚚', review: '⭐', payout: '💰', system: '🔔' };
  S.cartCount = 0;
  S.renderHeader = async (opts = {}) => {
    const u = S.me, light = !!opts.light, host = $('#header') || document.body.insertAdjacentElement('afterbegin', Object.assign(document.createElement('div'), { id: 'header' }));
    let cats = []; try { cats = (await S.get('/api/categories')).categories; } catch { /* header still works */ }
    if (u && u.role === 'customer') { try { S.cartCount = (await S.get('/api/cart')).items.reduce((s, i) => s + i.qty, 0); } catch { /* ignore */ } }
    const left = u && !light
      ? `<a class="who" href="${S.home(u)}" title="Open my account"><img class="avatar" src="${S.avatar(u)}" alt="Your profile photo"><span class="name">${S.esc(u.name.split(' ')[0])}</span></a>`
      : `<a class="brand" href="/"><img class="logo-img" src="/assets/Logo.jpg" alt="Swaad logo"><span><span class="name">Swaad</span><span class="since">Since 2020</span></span></a>`;
    const catMenu = `<div class="dropdown" id="catDrop"><button class="pill dark" aria-haspopup="true" aria-expanded="false">Categories ▾</button><div class="menu">${cats.map((c) => `<a class="item" href="/shop.html?category=${c.key}"><img class="thumb" src="${S.src(c.cover)}" alt=""><span><b>${S.esc(c.label)}</b><br><small class="muted">${c.count} products</small></span></a>`).join('')}<a class="item" href="/shop.html"><span class="thumb" style="display:grid;place-items:center;background:var(--mint-100)">🛍️</span><span><b>All products</b></span></a></div></div>`;
    const right = [];
    if (light) { right.push('<a class="pill" href="/">Home</a>', '<a class="pill" href="/shop.html">Shop</a>'); }
    else right.push(catMenu);
    if (u && u.role === 'customer') right.push(`<a class="pill" href="/cart.html" aria-label="Cart">🛒 Cart <span class="count" id="cartCount">${S.cartCount}</span></a>`);
    if (u && u.role !== 'customer') right.push(`<a class="pill" href="${S.home(u)}">${u.role === 'admin' ? 'Admin panel' : 'My shop'}</a>`);
    if (u) right.push(`<div class="dropdown" id="bellDrop"><button class="bell" aria-label="Notifications" aria-haspopup="true">🔔<span class="dot ${S.unread ? '' : 'hidden'}" id="bellDot">${S.unread}</span></button><div class="menu notif-panel" id="notifPanel"></div></div>`);
    right.push('<button class="theme-toggle" id="themeBtn" aria-label="Switch light or dark theme" title="Switch light / dark theme"><span></span></button>');
    right.push(u ? '<button class="pill" id="logoutBtn">Log out</button>' : '<a class="pill" href="/login.html">Login</a>');
    if (!light && u) right.push('<a href="/" aria-label="Swaad home"><img class="logo-img" src="/assets/Logo.jpg" alt="Swaad logo" style="width:46px;height:46px"></a>');
    if (light && u) right.push(`<a class="who" href="${S.home(u)}"><img class="avatar" style="border-color:var(--teal-500)" src="${S.avatar(u)}" alt="Your profile photo"></a>`);
    host.innerHTML = `<header class="topbar ${light ? 'light' : ''}"><div class="wrap">${left}<span class="spacer"></span><nav class="nav" aria-label="Main">${right.join('')}</nav></div></header>`;

    host.addEventListener('click', (e) => {
      const dd = e.target.closest('.dropdown');
      $$('.dropdown.open', host).forEach((d) => { if (d !== dd) d.classList.remove('open'); });
      if (dd && (e.target.closest('.pill.dark') || e.target.closest('.bell'))) { dd.classList.toggle('open'); if (dd.id === 'bellDrop' && dd.classList.contains('open')) S.loadNotifs(); }
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('#header .dropdown')) $$('#header .dropdown.open').forEach((d) => d.classList.remove('open')); });
    S.bindTheme();
    const lo = $('#logoutBtn'); if (lo) lo.onclick = async () => { await S.post('/api/auth/logout'); location.href = '/'; };
    if (u) setInterval(S.pollNotifs, 30000);
  };
  // ---------- light / dark theme ----------
  S.theme = () => document.documentElement.getAttribute('data-theme') || 'light';
  S.setTheme = (t) => { document.documentElement.setAttribute('data-theme', t); try { localStorage.setItem('swaad-theme', t); } catch (e) { /* ignore */ } const b = $('#themeBtn'); if (b) { $('span', b).textContent = t === 'dark' ? '☀️' : '🌙'; b.setAttribute('aria-pressed', t === 'dark'); } };
  S.bindTheme = () => {
    const b = $('#themeBtn'); if (!b) return; $('span', b).textContent = S.theme() === 'dark' ? '☀️' : '🌙';
    b.onclick = () => { b.classList.add('spin'); setTimeout(() => b.classList.remove('spin'), 600); S.setTheme(S.theme() === 'dark' ? 'light' : 'dark'); };
  };
  // thin scroll-progress bar under the top edge
  (() => { const bar = document.createElement('div'); bar.id = 'scrollbar'; bar.setAttribute('aria-hidden', 'true'); document.body.append(bar);
    const upd = () => { const h = document.documentElement; const max = h.scrollHeight - h.clientHeight; bar.style.width = (max > 0 ? (h.scrollTop / max) * 100 : 0) + '%'; };
    addEventListener('scroll', upd, { passive: true }); addEventListener('resize', upd); upd(); })();
  S.setCartCount = (n) => { const el = $('#cartCount'); if (!el) return; el.textContent = n; el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); };
  S.setUnread = (n) => { S.unread = n; const d = $('#bellDot'); if (d) { d.textContent = n; d.classList.toggle('hidden', !n); } };
  S.pollNotifs = async () => { try { S.setUnread((await S.get('/api/auth/me')).unread); } catch { /* ignore */ } };
  S.loadNotifs = async () => {
    const panel = $('#notifPanel'); if (!panel) return;
    const { notifications, unread } = await S.get('/api/notifications'); S.setUnread(unread);
    panel.innerHTML = `<header><span>Notifications</span><button class="btn small ghost" id="readAll">Mark all read</button></header>` +
      (notifications.length ? notifications.map((n) => `<a class="notif ${n.is_read ? '' : 'unread'}" href="${S.esc(n.link || '#')}" data-id="${n.id}"><span class="ic">${NOTIF_ICON[n.type] || '🔔'}</span><span><b>${S.esc(n.title)}</b>${S.esc(n.body || '')}<small> · ${S.ago(n.created_at)}</small></span></a>`).join('') : '<div class="empty"><div class="big">🔕</div>No notifications yet</div>');
    $('#readAll').onclick = async (e) => { e.stopPropagation(); S.setUnread((await S.post('/api/notifications/read')).unread); S.loadNotifs(); };
    $$('.notif', panel).forEach((a) => a.addEventListener('click', () => { S.post('/api/notifications/read', { id: Number(a.dataset.id) }); }));
  };

  // ---------- footer ----------
  S.renderFooter = async (opts = {}) => {
    const host = $('#footer') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'footer' }));
    const c = (S.config && S.config.contact) || {};
    const tel = String(c.phone || '').replace(/[^+\d]/g, '');
    const top = opts.home ? `<div class="wrap footer-top">
      <div><h4>Swaad स्वाद</h4><p>Homemade pickles, jams, titaura and spreads from Nepal's home kitchens, delivered to your door. Every product shows the maker behind it.</p><p class="tiny" style="font-size:.85rem">Serving customers since 2020</p></div>
      <div><h4>Get in touch</h4><ul>
        <li>📞 ${/\d{9}/.test(tel) ? `<a href="tel:${S.esc(tel)}">${S.esc(c.phone)}</a>` : S.esc(c.phone)}</li>
        <li>✉️ <a href="mailto:${S.esc(c.email)}">${S.esc(c.email)}</a></li>
        <li>📍 ${S.esc(c.address)}</li>
        <li>🛍️ <a href="/shop.html">Shop</a> · <a href="/login.html?mode=seller">Sell with us</a></li></ul></div>
      <div><h4>Find us</h4><iframe class="map" title="Swaad location map" loading="lazy" referrerpolicy="no-referrer" src="https://www.openstreetmap.org/export/embed.html?bbox=${c.lng - 0.008}%2C${c.lat - 0.005}%2C${c.lng + 0.008}%2C${c.lat + 0.005}&layer=mapnik&marker=${c.lat}%2C${c.lng}"></iframe>
        <p style="margin:6px 0 0;font-size:.82rem"><a href="https://www.openstreetmap.org/?mlat=${c.lat}&mlon=${c.lng}#map=17/${c.lat}/${c.lng}" target="_blank" rel="noopener">Open in OpenStreetMap ↗</a> · <a href="https://www.google.com/maps?q=${c.lat},${c.lng}" target="_blank" rel="noopener">Google Maps ↗</a></p></div></div>` : '';
    host.innerHTML = `<footer class="footer ${opts.home ? '' : 'slim'}">${top}<div class="wrap footer-bottom">
      <div class="copy">© 2024 Swaad. Copyright preserved by <b class="author">Dinisha Gnyawali</b>.</div>
      <p class="proj">A Personal B2B2C e-commerce project for homemade products, showcasing <span class="skills">full-stack development, QA &amp; API testing, BI analytics and UI/UX design</span>.</p>
      <p class="built"><i>Built with: HTML5, CSS3, vanilla JavaScript, Node.js 22, SQLite (node:sqlite), eSewa ePay v2, OpenStreetMap, node:test, Postman</i></p></div></footer>`;
  };

  // ---------- motion helpers ----------
  S.reveal = () => {
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.12 });
    $$('.reveal:not(.in)').forEach((el) => io.observe(el));
  };
  S.countUp = (el, to, fmt = (n) => Math.round(n).toLocaleString('en-IN')) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = fmt(to); return; }
    const t0 = performance.now(), d = 900;
    const tick = (t) => { const p = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(to * e); if (p < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };
  S.flyToCart = (fromEl) => {
    const target = $('#cartCount'); if (!fromEl || !target || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const a = fromEl.getBoundingClientRect(), b = target.getBoundingClientRect();
    const f = document.createElement('img'); f.className = 'flyer'; f.src = fromEl.src || LEAF; f.style.left = a.left + a.width / 2 - 20 + 'px'; f.style.top = a.top + a.height / 2 - 20 + 'px';
    document.body.append(f);
    requestAnimationFrame(() => { f.style.transform = `translate(${b.left - a.left}px,${b.top - a.top}px) scale(.25)`; f.style.opacity = '.2'; });
    setTimeout(() => f.remove(), 850);
  };
  S.statusBadge = (s) => ({ awaiting_payment: ['warn', 'Awaiting payment'], pending: ['info', 'Order placed'], confirmed: ['info', 'Confirmed'], preparing: ['info', 'Preparing'], out_for_delivery: ['warn', 'Out for delivery'], delivered: ['ok', 'Delivered'], cancelled: ['bad', 'Cancelled'],
    paid: ['ok', 'Paid'], unpaid: ['gray', 'Unpaid'], refunded: ['gray', 'Refunded'], approved: ['ok', 'Approved'], suspended: ['bad', 'Suspended'], active: ['ok', 'Active'], blocked: ['bad', 'Blocked'],
    packed: ['ok', 'Packed'], accepted: ['info', 'Accepted'] }[s] || ['gray', s]);
  S.badge = (s) => { const [c, t] = S.statusBadge(s); return `<span class="badge ${c}">${S.esc(t)}</span>`; };
  S.on = (root, ev, sel, fn) => root.addEventListener(ev, (e) => { const t = e.target.closest(sel); if (t && root.contains(t)) fn(e, t); });
  S.readFile = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });

  // profile photo uploader (used by account, seller and admin pages)
  S.bindAvatarUploader = (root) => {
    const img = $('.avatar-edit img', root), input = $('input[type=file]', root), rm = $('[data-remove-photo]', root);
    if (!img || !input) return;
    input.onchange = async () => {
      const f = input.files[0]; if (!f) return;
      if (f.size > 2 * 1024 * 1024) { S.toast('Image must be under 2 MB', 'err'); return; }
      try { const r = await S.post('/api/auth/avatar', { data: await S.readFile(f) }); img.src = r.avatar; S.me.avatar = r.avatar; $$('#header .avatar').forEach((a) => (a.src = r.avatar)); S.toast('Profile photo updated', 'ok'); }
      catch (e) { S.toast(e.message, 'err'); }
    };
    if (rm) rm.onclick = async () => { await S.del('/api/auth/avatar'); S.me.avatar = null; img.src = S.avatar(null); $$('#header .avatar').forEach((a) => (a.src = S.avatar(null))); S.toast('Photo removed'); };
  };

  // province / district / ward helpers for forms
  S.geo = null;
  S.fillDistricts = async (provSel, distSel, selected) => {
    if (!S.geo) S.geo = (await S.get('/api/geo')).provinces;
    const all = Object.entries(S.geo).flatMap(([p, ds]) => ds.map((d) => [d, p])).sort((a, b) => a[0].localeCompare(b[0]));
    distSel.innerHTML = '<option value="">Select district</option>' + all.map(([d, p]) => `<option value="${d}" data-p="${p}">${d} (${p})</option>`).join('');
    if (selected) distSel.value = selected;
    const sync = () => { const o = distSel.selectedOptions[0]; if (provSel) provSel.value = o && o.dataset.p ? o.dataset.p : ''; };
    distSel.addEventListener('change', sync); sync();
  };
})();
