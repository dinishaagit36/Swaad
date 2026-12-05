(async () => {
  const { $, $$, esc, money, src, on } = Swaad;
  await Swaad.load(); if (!Swaad.requireRole('seller')) return;
  await Swaad.renderHeader(); await Swaad.renderFooter();
  const rate = (r) => Math.round(r * 100) + '%';
  let seller = Swaad.me.seller, tab = (location.hash || '#overview').slice(1);
  const TABS = [['overview', '📊', 'Overview'], ['products', '🫙', 'My products'], ['orders', '📦', 'Orders to pack'], ['earnings', '💰', 'Earnings'], ['profile', '🏪', 'Shop & account']];
  const modal = $('#modal'), sheet = $('#sheet');
  const closeModal = () => modal.classList.remove('open'); modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  function side(badges = {}) {
    $('#side').innerHTML = `<div class="me"><img class="avatar" src="${Swaad.avatar(Swaad.me)}" alt=""><div><b>${esc(seller.business_name)}</b><small>${esc(Swaad.me.name)}</small></div></div>` +
      TABS.map(([k, i, l]) => `<button data-tab="${k}" class="${k === tab ? 'active' : ''}">${i} ${l}${badges[k] ? `<span class="n">${badges[k]}</span>` : ''}</button>`).join('') + '<a href="/profile.html?tab=settings">⚙️ Password &amp; security</a>';
  }
  on($('#side'), 'click', '[data-tab]', (e, b) => { tab = b.dataset.tab; location.hash = tab; show(); });
  window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (TABS.some((t) => t[0] === h)) { tab = h; show(); } });

  if (seller.status !== 'approved') $('#banner').innerHTML = seller.status === 'pending'
    ? '<div class="notice">⏳ <b>Your application is being reviewed by Swaad.</b> You can complete your shop profile now. Listing products unlocks as soon as you are approved.</div>'
    : '<div class="notice" style="background:#fde8e8;border-color:#f3b3b3;color:#8c1d1d">Your seller account is suspended. Please contact Swaad support.</div>';
  const locked = seller.status !== 'approved';

  const views = {
    async overview() {
      const o = await Swaad.get('/api/seller/overview'); side({ orders: o.to_pack || '' });
      const e = o.earnings;
      $('#panel').innerHTML = `<h1 style="font-size:1.8rem">Welcome, ${esc(Swaad.me.name.split(' ')[0])} 👋</h1>
        <div class="kpis">${[['Available to be paid', e.available, 1, 'accent'], ['Pending delivery', e.pending], ['Paid out so far', e.paid], ['Live products', o.products, 0], ['Orders to pack', o.to_pack, 0], ['Rating', o.rating.n ? o.rating.avg.toFixed(1) + ' ★ (' + o.rating.n + ')' : '–', 0]].map(([l, v, m, c], i) => `<div class="kpi ${c || ''}" style="--i:${i}"><small>${l}</small><b data-v="${typeof v === 'number' ? v : ''}" data-m="${m === 0 ? 0 : 1}">${typeof v === 'number' ? '0' : v}</b></div>`).join('')}</div>
        <div class="grid2"><div class="panel"><h3>Your earnings, last 14 days</h3><div id="c1"></div></div><div class="panel"><h3>Best sellers</h3><div id="c2"></div></div></div>
        <div class="grid2"><div class="panel"><h3>How your money is split</h3><p class="muted" style="margin:0 0 8px">On every sale Swaad keeps <b>${rate(seller.commission_rate)}</b> for payments, delivery and support. You receive the rest after delivery.</p><div id="c3"></div></div>
        <div class="panel"><h3>Stock alerts</h3>${o.low_stock.length ? o.low_stock.map((p) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line)"><span>${esc(p.name)}</span>${p.stock === 0 ? '<span class="badge bad">Out of stock</span>' : `<span class="badge warn">${p.stock} left</span>`}</div>`).join('') : '<p class="muted">All good. Nothing is running low.</p>'}</div></div>`;
      $$('.kpi b[data-v]').forEach((b) => { if (b.dataset.v !== '') Swaad.countUp(b, Number(b.dataset.v), b.dataset.m === '1' ? Swaad.money : undefined); });
      Charts.line($('#c1'), { labels: o.last14.length ? o.last14.map((d) => d.d) : [new Date().toISOString().slice(0, 10)], series: [{ name: 'Your earnings (Rs.)', color: '#00897b', values: o.last14.length ? o.last14.map((d) => d.revenue) : [0] }], fmt: Swaad.money });
      Charts.bars($('#c2'), o.top.map((t) => ({ label: t.name, value: t.sold, sub: Swaad.money(t.revenue) + ' earned' })), { fmt: (n) => n + ' sold' });
      Charts.donut($('#c3'), [{ label: 'You receive', value: 100 - Math.round(seller.commission_rate * 100) }, { label: 'Swaad commission', value: Math.round(seller.commission_rate * 100) }], { center: 100 - Math.round(seller.commission_rate * 100) + '%' });
    },
    async products() {
      const { products } = await Swaad.get('/api/seller/products'); side();
      $('#panel').innerHTML = `<div class="page-title" style="margin-top:0"><h1 style="font-size:1.8rem">My products</h1><button class="btn" id="addP" ${locked ? 'disabled' : ''}>+ Add product</button></div>
        <div class="card">${products.length ? products.map((p) => `<div class="prod-row" data-id="${p.id}"><img src="${src(p.image)}" alt=""><div><b>${esc(p.name)}</b> ${p.active ? '' : '<span class="badge gray">Hidden</span>'}<br><small class="muted">${esc(p.category)} · ${money(p.price)} · ${p.sold} sold · ${p.review_count} reviews</small></div>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:flex-end"><label title="Stock quantity" style="display:flex;gap:6px;align-items:center;font-size:.85rem">Stock <input type="number" min="0" value="${p.stock}" data-stock="${p.id}" style="width:84px;padding:6px 10px"></label>
          <label class="switch" title="Available to customers"><input type="checkbox" data-avail="${p.id}" ${p.active && p.stock > 0 ? 'checked' : ''}><i></i></label><button class="btn small ghost" data-edit="${p.id}">Edit</button></div></div>`).join('') : '<div class="empty"><div class="big">🫙</div>No products yet. Add your first recipe!</div>'}</div>
        <p class="muted" style="font-size:.85rem">The switch makes a product available or unavailable (it will show “Sold out”). Setting stock to 0 also marks it out of stock.</p>`;
      const all = products;
      if ($('#addP')) $('#addP').onclick = () => productForm();
      on($('#panel'), 'click', '[data-edit]', (e, b) => productForm(all.find((p) => p.id === Number(b.dataset.edit))));
      on($('#panel'), 'change', '[data-stock]', async (e, inp) => { try { const r = await Swaad.put(`/api/seller/products/${inp.dataset.stock}/stock`, { stock: Number(inp.value) }); Swaad.toast('Stock updated', 'ok'); views.products(); } catch (er) { Swaad.toast(er.message, 'err'); } });
      on($('#panel'), 'change', '[data-avail]', async (e, inp) => { try { const p = all.find((x) => x.id === Number(inp.dataset.avail)); const body = inp.checked ? { active: true, stock: p.stock > 0 ? p.stock : 10 } : { stock: 0, active: true }; await Swaad.put(`/api/seller/products/${p.id}/stock`, body); Swaad.toast(inp.checked ? 'Available again' : 'Marked out of stock', 'ok'); views.products(); } catch (er) { Swaad.toast(er.message, 'err'); inp.checked = !inp.checked; } });
    },
    async orders() {
      const { orders } = await Swaad.get('/api/seller/orders'); const open = orders.filter((o) => o.items.some((i) => i.fulfil_status !== 'packed') && ['pending', 'confirmed', 'preparing'].includes(o.order_status));
      side({ orders: open.length || '' });
      $('#panel').innerHTML = `<div class="page-title" style="margin-top:0"><h1 style="font-size:1.8rem">Orders to pack</h1><div class="chips"><button class="chip active" data-f="open">To pack (${open.length})</button><button class="chip" data-f="all">All orders (${orders.length})</button></div></div>
        <p class="muted">Swaad delivers to the customer. You only prepare and pack your items: accept the order, then mark it packed. Customer contact details stay private.</p><div id="olist"></div>`;
      const draw = (list) => { $('#olist').innerHTML = list.length ? list.map((o) => `<div class="card" style="margin-bottom:14px"><div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px"><div><b>Order #${o.order_id}</b> ${Swaad.badge(o.order_status)} ${o.is_gift ? '<span class="badge info">🎁 Gift</span>' : ''}<br><small class="muted">For ${esc(o.customer_first_name)} · ${esc(o.district)} · Deliver by ${Swaad.date(o.delivery_date)} · ${Swaad.date(o.created_at)}</small></div><div style="text-align:right"><small class="muted">Your share</small><br><b>${money(o.seller_total)}</b></div></div>
        ${o.items.map((i) => `<div class="line"><img src="${src(i.image)}" alt=""><div><b>${esc(i.name)} × ${i.qty}</b><small>Sale ${money(i.line_total)} · Swaad ${money(i.commission_amount)} · <b>You ${money(i.seller_amount)}</b></small></div><div>${Swaad.badge(i.fulfil_status)}
          ${['pending', 'confirmed', 'preparing'].includes(o.order_status) && !locked ? (i.fulfil_status === 'pending' ? `<button class="btn small" data-item="${i.item_id}" data-s="accepted">Accept</button>` : i.fulfil_status === 'accepted' ? `<button class="btn small gold" data-item="${i.item_id}" data-s="packed">Mark packed</button>` : '') : ''}</div></div>`).join('')}</div>`).join('') : '<div class="card empty"><div class="big">✅</div>Nothing to show here.</div>'; };
      draw(open);
      on($('#panel'), 'click', '[data-f]', (e, b) => { $$('[data-f]').forEach((x) => x.classList.toggle('active', x === b)); draw(b.dataset.f === 'all' ? orders : open); });
      on($('#panel'), 'click', '[data-item]', async (e, b) => { try { await Swaad.put(`/api/seller/items/${b.dataset.item}`, { status: b.dataset.s }); Swaad.toast(b.dataset.s === 'packed' ? 'Marked as packed. Swaad will collect it.' : 'Order accepted', 'ok'); views.orders(); } catch (er) { Swaad.toast(er.message, 'err'); } });
    },
    async earnings() {
      const d = await Swaad.get('/api/seller/earnings'); side(); const s = d.summary;
      $('#panel').innerHTML = `<h1 style="font-size:1.8rem">Earnings</h1><div class="kpis">${[['Gross sales', s.gross], ['Swaad commission (' + rate(d.rate) + ')', s.commission], ['Pending delivery', s.pending], ['Available now', s.available, 'accent'], ['Paid out', s.paid]].map(([l, v, c], i) => `<div class="kpi ${c || ''}" style="--i:${i}"><small>${l}</small><b>${money(v)}</b></div>`).join('')}</div>
        <div class="notice">💡 You earn <b>${100 - Math.round(d.rate * 100)}%</b> of every sale. Money becomes <b>available</b> once the order is delivered, and Swaad pays it to your ${esc(seller.payout_method)} account in the next payout.</div>
        <div class="grid2"><div class="panel"><h3>Sales lines</h3><div class="tbl-wrap" style="max-height:420px"><table class="tbl"><thead><tr><th>Order</th><th>Product</th><th>Sale</th><th>Swaad</th><th>You</th><th>Status</th></tr></thead><tbody>${d.lines.map((l) => `<tr><td>#${l.order_id}</td><td>${esc(l.name)} ×${l.qty}</td><td class="num">${money(l.line_total)}</td><td class="num">${money(l.commission_amount)}</td><td class="num"><b>${money(l.seller_amount)}</b></td><td><span class="badge ${l.state === 'paid out' ? 'ok' : l.state === 'available' ? 'info' : 'gray'}">${l.state}</span></td></tr>`).join('') || '<tr><td colspan="6" class="empty">No sales yet</td></tr>'}</tbody></table></div></div>
        <div class="panel"><h3>Payout history</h3>${d.payouts.length ? d.payouts.map((p) => `<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--line)"><span><b>${esc(p.reference)}</b><br><small class="muted">${Swaad.date(p.created_at)}${p.note ? ' · ' + esc(p.note) : ''}</small></span><b>${money(p.amount)}</b></div>`).join('') : '<p class="muted">No payouts yet.</p>'}</div></div>`;
    },
    async profile() {
      const { user: u, seller: s } = await Swaad.get('/api/seller/profile'); side(); seller = s;
      $('#panel').innerHTML = `<h1 style="font-size:1.8rem">Shop &amp; account</h1><form class="card" id="sform" novalidate><div class="form-error" role="alert"></div>
        <div class="avatar-edit"><img src="${Swaad.avatar(u)}" alt="Profile photo"><div><label class="btn small ghost" style="cursor:pointer">Change photo<input type="file" accept="image/png,image/jpeg,image/webp" hidden></label> ${u.avatar ? '<button type="button" class="btn small ghost" data-remove-photo>Remove</button>' : ''}<br><small class="muted">Shown on your shop card and reviews.</small></div></div>
        <h3>Business details</h3><div class="row c2"><label class="field"><span>Business / kitchen name</span><input name="business_name" required></label><label class="field"><span>Business type</span><input name="business_type"></label></div>
        <div class="row c2"><label class="field"><span>PAN number</span><input name="pan_no" maxlength="9" required></label><label class="field"><span>Registration number</span><input name="registration_no" required></label></div>
        <label class="field"><span>Registered address</span><input name="registered_address" required></label>
        <div class="row c3"><label class="field"><span>Business phone</span><input name="contact_phone" required></label><label class="field"><span>Business email</span><input name="contact_email" type="email" required></label><label class="field"><span>Website / page</span><input name="website"></label></div>
        <div class="row c2"><label class="field"><span>District</span><select name="district" id="sDist"></select></label><span></span></div>
        <label class="field"><span>About your kitchen</span><textarea name="bio" maxlength="400"></textarea></label>
        <h3>Payout account <span class="badge ok">🔒 private</span></h3><div class="row c2"><label class="field"><span>Method</span><select name="payout_method"><option value="esewa">eSewa</option><option value="khalti">Khalti</option><option value="bank">Bank account</option></select></label><label class="field"><span>Number / account</span><input name="payout_account" required><small>Only you can see this. Swaad admins cannot.</small></label></div>
        <h3>Your personal details</h3><div class="row c2"><label class="field"><span>Full name</span><input name="p_name" required></label><label class="field"><span>Mobile</span><input name="p_phone" required></label></div><div class="row c2"><label class="field"><span>Email</span><input name="p_email" type="email" required></label><label class="field"><span>Address</span><input name="p_address"></label></div>
        <p class="muted" style="font-size:.85rem">Commission rate on your account: <b>${rate(s.commission_rate)}</b> (set by Swaad).</p><button class="btn">Save changes</button></form>`;
      const f = $('#sform'); await Swaad.fillDistricts(null, $('#sDist'), s.district); Swaad.fill(f, s); Swaad.fill(f, { p_name: u.name, p_phone: u.phone, p_email: u.email, p_address: u.address }); Swaad.bindAvatarUploader(f);
      f.onsubmit = async (e) => { e.preventDefault(); Swaad.clearError(f); const d = Swaad.form(f);
        const body = { ...d, personal: { name: d.p_name, phone: d.p_phone, email: d.p_email, address: d.p_address } };
        try { const r = await Swaad.busy($('button.btn:not(.small)', f), () => Swaad.put('/api/seller/profile', body)); seller = r.seller; Swaad.me.seller = r.seller; Swaad.toast('Saved', 'ok'); side(); } catch (er) { Swaad.showError(f, er.message); } };
    },
  };

  // every view re-creates #panel first, so delegated click/change handlers never pile up across re-renders
  // Renders run one at a time, in click order (so a slow earlier request can never overwrite a newer one),
  // and each starts from a fresh #panel so delegated listeners never pile up.
  let queue = Promise.resolve();
  for (const k of Object.keys(views)) { const orig = views[k]; views[k] = (...a) => (queue = queue.catch(() => {}).then(() => { const o = $('#panel'), n = o.cloneNode(false); o.replaceWith(n); return orig(...a); })); }

  function productForm(p) {
    const cats = ['pickles', 'jam', 'titaura', 'spreads']; let image = p ? p.image : '';
    sheet.innerHTML = `<button class="x" aria-label="Close" id="mx">✕</button><h2>${p ? 'Edit product' : 'Add a product'}</h2><form id="pf" novalidate><div class="form-error" role="alert"></div>
      <div class="row c2"><label class="field"><span>Name</span><input name="name" required></label><label class="field"><span>Category</span><select name="category">${cats.map((c) => `<option value="${c}">${c}</option>`).join('')}</select></label></div>
      <div class="row c3"><label class="field"><span>Price (Rs.)</span><input name="price" type="number" min="1" required></label><label class="field"><span>Stock</span><input name="stock" type="number" min="0" required></label><label class="field"><span>Shelf life</span><input name="shelf_life" placeholder="e.g. 3 months"></label></div>
      <label class="field"><span>Ingredients</span><input name="ingredients" maxlength="300"></label><label class="field"><span>Description</span><textarea name="description" maxlength="500"></textarea></label>
      <div class="avatar-edit"><img id="pimg" src="${src(image)}" alt="" style="border-radius:16px"><div><label class="btn small ghost" style="cursor:pointer">Upload photo<input type="file" id="pfile" accept="image/png,image/jpeg,image/webp" hidden></label><br><small class="muted">Square photos look best. Up to 2 MB.</small></div></div>
      <label class="check"><input type="checkbox" name="is_veg" ${!p || p.is_veg ? 'checked' : ''}> <span>Vegetarian (shows the green mark)</span></label><label class="check"><input type="checkbox" name="active" ${!p || p.active ? 'checked' : ''}> <span>Visible to customers</span></label>
      <button class="btn">${p ? 'Save product' : 'Add product'}</button></form>`;
    modal.classList.add('open'); $('#mx').onclick = closeModal;
    const f = $('#pf'); if (p) Swaad.fill(f, p);
    $('#pfile').onchange = async (e) => { const file = e.target.files[0]; if (!file) return; if (file.size > 2 * 1024 * 1024) return Swaad.toast('Image must be under 2 MB', 'err'); try { image = (await Swaad.post('/api/seller/upload', { data: await Swaad.readFile(file) })).path; $('#pimg').src = image; } catch (er) { Swaad.toast(er.message, 'err'); } };
    f.onsubmit = async (e) => { e.preventDefault(); Swaad.clearError(f); const d = Swaad.form(f);
      const body = { name: d.name, category: d.category, price: Number(d.price), stock: Number(d.stock), shelf_life: d.shelf_life, ingredients: d.ingredients, description: d.description, image, is_veg: f.elements.is_veg.checked, active: f.elements.active.checked };
      try { p ? await Swaad.put('/api/seller/products/' + p.id, body) : await Swaad.post('/api/seller/products', body); closeModal(); Swaad.toast(p ? 'Product saved' : 'Product added', 'ok'); views.products(); } catch (er) { Swaad.showError(f, er.message); } };
  }
  async function show() { $('#panel').innerHTML = '<div class="skeleton" style="height:300px"></div>'; try { await views[tab]?.(); } catch (e) { $('#panel').innerHTML = `<div class="card empty">${esc(e.message)}</div>`; } }
  if (!views[tab]) tab = 'overview'; side(); show();
})();
