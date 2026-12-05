(async () => {
  const { $, $$, esc, money, src, on } = Swaad;
  await Swaad.load(); if (!Swaad.requireRole()) return;
  await Swaad.renderHeader(); await Swaad.renderFooter();
  const u = Swaad.me, isCustomer = u.role === 'customer';
  const TABS = isCustomer ? [['overview', '🏠 Overview'], ['orders', '📦 Orders'], ['purchases', '🧾 Purchased products'], ['cart', '🛒 Cart'], ['favourites', '♥ Favourites'], ['reviews', '⭐ My reviews'], ['settings', '⚙️ Settings']] : [['settings', '⚙️ Settings']];
  let tab = new URLSearchParams(location.search).get('tab'); if (!TABS.some((t) => t[0] === tab)) tab = TABS[0][0];

  const hero = () => $('#hero').innerHTML = `<img class="avatar" style="width:84px;height:84px;border-color:var(--teal-300)" src="${Swaad.avatar(u)}" alt="Your photo"><div style="flex:1"><h2 style="margin:0">${esc(u.name)}</h2><span class="badge">${esc(u.role)}</span> <span class="muted">· member since ${Swaad.date(u.created_at)}</span><br><small class="muted">${esc(u.email)} · ${esc(u.phone)}</small></div>${u.role !== 'customer' ? `<a class="btn" href="${Swaad.home(u).replace('/profile.html', '')}">Open ${u.role === 'admin' ? 'admin panel' : 'seller dashboard'} →</a>` : ''}`;
  hero();
  $('#tabs').innerHTML = TABS.map(([k, l]) => `<button class="tab ${k === tab ? 'active' : ''}" role="tab" data-tab="${k}">${l}</button>`).join('');
  on($('#tabs'), 'click', '[data-tab]', (e, b) => { tab = b.dataset.tab; history.replaceState(null, '', '?tab=' + tab); $$('.tab').forEach((t) => t.classList.toggle('active', t === b)); show(); });

  const empty = (icon, text, cta) => `<div class="card empty"><div class="big">${icon}</div><p>${text}</p>${cta || ''}</div>`;
  const mini = (p, extra) => `<article class="pcard"><a class="pic" href="/shop.html?open=${p.id}"><img src="${src(p.image)}" alt="${esc(p.name)}"></a><h3>${esc(p.name)}</h3><p class="seller">by ${esc(p.seller_name)}</p><div class="price">${money(p.price)}</div>${Swaad.stars(p.rating)}${extra}</article>`;

  const views = {
    async overview() {
      const [{ orders }, { items }, { items: favs }, { reviews }] = await Promise.all([Swaad.get('/api/orders'), Swaad.get('/api/cart').then((c) => c), Swaad.get('/api/wishlist'), Swaad.get('/api/me/reviews')]);
      const spent = orders.filter((o) => !['cancelled', 'awaiting_payment'].includes(o.status)).reduce((s, o) => s + o.total, 0), active = orders.filter((o) => ['pending', 'confirmed', 'preparing', 'out_for_delivery'].includes(o.status));
      $('#panel').innerHTML = `<div class="kpis">${[['Orders', orders.length], ['Total spent', money(spent)], ['In cart', items.length], ['Favourites', favs.length], ['Reviews', reviews.length]].map(([l, v], i) => `<div class="kpi" style="--i:${i}"><small>${l}</small><b>${v}</b></div>`).join('')}</div>
        <div class="card"><h3>Orders on the way</h3>${active.length ? active.map((o) => `<a href="/order.html?id=${o.id}" style="display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--line);text-decoration:none;color:inherit"><span><b>Order #${o.id}</b> · ${o.items.length} item(s)<br><small class="muted">Deliver on ${Swaad.date(o.delivery_date)}</small></span><span>${Swaad.badge(o.status)}</span></a>`).join('') : '<p class="muted">Nothing is on its way right now. <a href="/shop.html">Browse products</a></p>'}</div>`;
    },
    async orders() {
      const { orders } = await Swaad.get('/api/orders'); const pay = new URLSearchParams(location.search).get('payment');
      $('#panel').innerHTML = (pay ? '<div class="paynote bad">We could not confirm that payment. Open the order and try again.</div>' : '') + (orders.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Order</th><th>Date</th><th>Items</th><th>Total</th><th>Payment</th><th>Status</th><th>Deliver on</th></tr></thead><tbody>${orders.map((o) => `<tr><td><a href="/order.html?id=${o.id}">#${o.id}</a></td><td>${Swaad.date(o.created_at)}</td><td>${o.items.map((i) => esc(i.name) + ' ×' + i.qty).join(', ')}</td><td class="num">${money(o.total)}</td><td>${Swaad.badge(o.payment_status)}</td><td>${Swaad.badge(o.status)}</td><td>${Swaad.date(o.delivery_date)}</td></tr>`).join('')}</tbody></table></div>` : empty('📦', 'You have not placed any orders yet.', '<a class="btn" href="/shop.html">Start shopping</a>'));
    },
    async purchases() {
      const { purchases } = await Swaad.get('/api/me/purchases');
      $('#panel').innerHTML = purchases.length ? `<p class="muted">Everything you have bought, newest first.</p><div class="tbl-wrap"><table class="tbl"><thead><tr><th></th><th>Product</th><th>Maker</th><th>Times bought</th><th>Last bought</th><th></th></tr></thead><tbody>${purchases.map((p) => `<tr><td><img src="${src(p.image)}" alt="" style="width:46px;height:46px;border-radius:10px;object-fit:cover"></td><td><b>${esc(p.name)}</b><br><small class="muted">${money(p.price)}</small></td><td>${esc(p.seller_name)}</td><td>${p.times_bought} (${p.orders} order${p.orders > 1 ? 's' : ''})</td><td>${Swaad.date(p.last_bought)}</td>
        <td style="white-space:nowrap"><button class="btn small" data-buy="${p.product_id}">Buy again</button> ${p.delivered && !p.reviewed ? `<a class="btn small gold" href="/shop.html?open=${p.product_id}">Review</a>` : p.reviewed ? '<span class="badge ok">Reviewed</span>' : ''}</td></tr>`).join('')}</tbody></table></div>` : empty('🧾', 'Products you buy will be listed here.');
    },
    async cart() {
      const c = await Swaad.get('/api/cart');
      $('#panel').innerHTML = c.items.length ? `<div class="card">${c.items.map((i) => `<div class="line"><img src="${src(i.image)}" alt=""><div><b>${esc(i.name)}</b><small>by ${esc(i.seller_name)} · ${money(i.price)} × ${i.qty}</small></div><b>${money(i.price * i.qty)}</b></div>`).join('')}<div class="sumrow total"><span>Subtotal</span><span>${money(c.subtotal)}</span></div><p><a class="btn" href="/cart.html">Go to checkout →</a></p></div>` : empty('🛒', 'Your cart is empty.', '<a class="btn" href="/shop.html">Browse products</a>');
    },
    async favourites() {
      const { items } = await Swaad.get('/api/wishlist');
      $('#panel').innerHTML = items.length ? `<div class="pgrid">${items.map((p) => mini(p, `<div class="actions"><button class="round" data-buy="${p.id}" aria-label="Add to cart">🛒</button><button class="round on" data-unfav="${p.id}" aria-label="Remove from favourites">♥</button></div>`)).join('')}</div>` : empty('♥', 'Tap the heart on any product to save it here.', '<a class="btn" href="/shop.html">Find favourites</a>');
    },
    async reviews() {
      const { reviews } = await Swaad.get('/api/me/reviews');
      $('#panel').innerHTML = reviews.length ? reviews.map((r) => `<div class="card" style="margin-bottom:12px;display:grid;grid-template-columns:64px 1fr auto;gap:14px;align-items:center"><img src="${src(r.product_image)}" alt="" style="width:64px;height:64px;border-radius:12px;object-fit:cover"><div><b>${esc(r.product_name)}</b> ${r.rating ? Swaad.stars(r.rating) : '<span class="badge">reply</span>'}<p style="margin:.3em 0">${esc(r.text)}</p><small class="muted">${Swaad.date(r.created_at)} · 👍 ${r.likes} · ${r.replies} repl${r.replies === 1 ? 'y' : 'ies'}</small></div><div><a class="btn small ghost" href="/shop.html?open=${r.product_id}">View / edit</a> <button class="btn small danger" data-delrev="${r.id}">Delete</button></div></div>`).join('') : empty('⭐', 'Your reviews will appear here. You can review a product once it has been delivered.');
    },
    async settings() {
      const me = (await Swaad.get('/api/auth/me')).user;
      $('#panel').innerHTML = `<div class="grid2"><form class="card" id="pform" novalidate><h3>Personal details</h3><div class="form-error" role="alert"></div>
        <div class="avatar-edit"><img src="${Swaad.avatar(me)}" alt="Profile photo"><div><label class="btn small ghost" style="cursor:pointer">Change photo<input type="file" accept="image/png,image/jpeg,image/webp" hidden></label> ${me.avatar ? '<button type="button" class="btn small ghost" data-remove-photo>Remove</button>' : ''}<br><small class="muted">JPG, PNG or WEBP, up to 2 MB. Only you can change your photo.</small></div></div>
        <div class="row c2"><label class="field"><span>Full name</span><input name="name" required></label><label class="field"><span>Mobile number</span><input name="phone" required></label></div>
        <div class="row c2"><label class="field"><span>Email</span><input name="email" type="email" required></label><label class="field"><span>Gender</span><select name="gender"><option value="">Prefer not to say</option><option>Female</option><option>Male</option><option>Other</option></select></label></div>
        <div class="row c2"><label class="field"><span>Date of birth</span><input name="dob" type="date"></label><span></span></div>
        <h3 style="margin-top:10px">Address</h3><div class="row c2"><label class="field"><span>District</span><select name="district" id="pDistrict"></select></label><label class="field"><span>Province</span><input name="province" id="pProv" readonly></label></div>
        <div class="row c2"><label class="field"><span>Municipality</span><input name="municipality"></label><label class="field"><span>Ward</span><input name="ward" type="number" min="1" max="35"></label></div>
        <label class="field"><span>Street / Tole</span><input name="address"></label><div class="row c2"><label class="field"><span>Landmark</span><input name="landmark"></label><label class="field"><span>Map link</span><input name="map_url" placeholder="Google Maps / OSM link"></label></div>
        <button class="btn">Save changes</button></form>
        <form class="card" id="wform" novalidate><h3>Change password</h3><div class="form-error" role="alert"></div>
          <label class="field"><span>Current password</span><input type="password" name="currentPassword" autocomplete="current-password" required></label>
          <label class="field"><span>New password</span><input type="password" name="newPassword" autocomplete="new-password" minlength="8" required></label>
          <label class="field"><span>Confirm new password</span><input type="password" name="confirmPassword" autocomplete="new-password" required></label>
          <button class="btn">Update password</button><p class="muted" style="font-size:.85rem">Changing your password signs you out on other devices.</p></form></div>`;
      const pf = $('#pform'); await Swaad.fillDistricts($('#pProv'), $('#pDistrict'), me.district); Swaad.fill(pf, me); Swaad.bindAvatarUploader(pf);
      pf.onsubmit = async (e) => { e.preventDefault(); Swaad.clearError(pf); try { const r = await Swaad.busy($('button.btn:not(.small)', pf), () => Swaad.put('/api/auth/me', Swaad.form(pf))); Object.assign(u, r.user); hero(); Swaad.toast('Profile saved', 'ok'); } catch (er) { Swaad.showError(pf, er.message); } };
      const wf = $('#wform'); wf.onsubmit = async (e) => { e.preventDefault(); Swaad.clearError(wf); try { await Swaad.put('/api/auth/password', Swaad.form(wf)); wf.reset(); Swaad.toast('Password updated', 'ok'); } catch (er) { Swaad.showError(wf, er.message); } };
    },
  };
  async function show() { $('#panel').innerHTML = '<div class="skeleton" style="height:240px"></div>'; try { await views[tab](); } catch (e) { $('#panel').innerHTML = `<div class="card empty">${esc(e.message)}</div>`; } }
  on($('#panel'), 'click', '[data-buy]', async (e, b) => { try { const c = await Swaad.post('/api/cart', { product_id: Number(b.dataset.buy), qty: 1 }); Swaad.setCartCount(c.items.reduce((s, i) => s + i.qty, 0)); Swaad.toast('Added to cart', 'ok'); } catch (er) { Swaad.toast(er.message, 'err'); } });
  on($('#panel'), 'click', '[data-unfav]', async (e, b) => { await Swaad.post('/api/wishlist/' + b.dataset.unfav); show(); });
  on($('#panel'), 'click', '[data-delrev]', async (e, b) => { if (confirm('Delete this review?')) { await Swaad.del('/api/reviews/' + b.dataset.delrev); show(); } });
  show();
})();
