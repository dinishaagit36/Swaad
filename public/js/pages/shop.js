(async () => {
  const { $, $$, esc, money, src, on } = Swaad;
  await Swaad.load(); await Swaad.renderHeader(); await Swaad.renderFooter();
  const qs = new URLSearchParams(location.search);
  const state = { category: qs.get('category') || '', q: qs.get('q') || '', sort: '', veg: false, seller: qs.get('seller') || '' };
  let wished = new Set(), products = [];
  const isCustomer = () => Swaad.me && Swaad.me.role === 'customer';
  if (isCustomer()) wished = new Set((await Swaad.get('/api/wishlist/ids')).ids);
  const { categories } = await Swaad.get('/api/categories');

  $('#catStrip').innerHTML = categories.map((c) => `<button class="cat-tile" data-cat="${c.key}"><img src="${src(c.cover)}" alt=""><span>${esc(c.label)}<small>${c.count} products</small></span></button>`).join('');
  $('#chips').innerHTML = `<button class="chip" data-cat="">All</button>` + categories.map((c) => `<button class="chip" data-cat="${c.key}">${esc(c.label)}</button>`).join('');
  $('#q').value = state.q;

  function stars(p) { return Swaad.stars(p.rating, p.review_count || null); }
  function card(p, i) {
    return `<article class="pcard" style="--i:${Math.min(i, 14)}" data-id="${p.id}">
      <button class="pic fit" style="--bg:url('${src(p.image)}')" data-open="${p.id}" aria-label="View details of ${esc(p.name)}"><img src="${src(p.image)}" alt="${esc(p.name)}" loading="lazy"><span class="veg ${p.is_veg ? '' : 'non'}" title="${p.is_veg ? 'Vegetarian' : 'Non-vegetarian'}"></span>${p.stock <= 0 ? '<span class="sold-out">Sold out</span>' : ''}</button>
      <h3>${esc(p.name)}</h3><p class="seller">by ${esc(p.seller_name)}</p><div class="price">${money(p.price)}</div>${stars(p)}
      <div class="actions"><button class="round" data-cart="${p.id}" aria-label="Add ${esc(p.name)} to cart" ${p.stock <= 0 ? 'disabled' : ''}>🛒</button>
      <button class="round ${wished.has(p.id) ? 'on' : ''}" data-fav="${p.id}" aria-label="Favourite" aria-pressed="${wished.has(p.id)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.3 2.8 4.5 6.4 4.5c2 0 3.5 1 4.3 2.4.4.6.9.6 1.3 0 .8-1.4 2.3-2.4 4.3-2.4 3.6 0 5.5 3.8 4 7.3C19.500 16.400 12 21 12 21z"/></svg></button></div></article>`;
  }
  async function load() {
    const p = new URLSearchParams(); for (const [k, v] of Object.entries(state)) if (v) p.set(k, v === true ? '1' : v);
    $('#grid').innerHTML = Array.from({ length: 8 }, () => '<div class="skeleton" style="height:380px;border-radius:22px"></div>').join('');
    products = (await Swaad.get('/api/products?' + p)).products;
    $('#grid').innerHTML = products.length ? products.map(card).join('') : '<div class="empty" style="grid-column:1/-1"><div class="big">🫙</div><h3>Nothing matches your search</h3><p>Try another word or clear the filters.</p></div>';
    $('#count').textContent = `${products.length} product${products.length === 1 ? '' : 's'}`;
    $$('[data-cat]').forEach((b) => b.classList.toggle('active', b.dataset.cat === state.category));
    const cat = categories.find((c) => c.key === state.category);
    $('#shopTitle').textContent = cat ? cat.label : 'Our products';
    const mk = state.seller && products[0] ? products[0].seller_name : '';
    $('#shopSub').textContent = mk ? `Made by ${mk}` : 'Homemade, small-batch, delivered across Nepal.';
    history.replaceState(null, '', '?' + new URLSearchParams(Object.entries({ category: state.category, q: state.q, seller: state.seller }).filter(([, v]) => v)).toString());
  }
  on(document, 'click', '[data-cat]', (e, b) => { state.category = state.category === b.dataset.cat && b.classList.contains('cat-tile') ? '' : b.dataset.cat; load(); });
  let t; $('#q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { state.q = e.target.value.trim(); load(); }, 250); };
  $('#sort').onchange = (e) => { state.sort = e.target.value; load(); }; $('#veg').onchange = (e) => { state.veg = e.target.checked; load(); };

  // ----- cart + favourite from the grid and the modal -----
  const needLogin = () => { if (!Swaad.me) { location.href = '/login.html?next=' + encodeURIComponent(location.pathname + location.search); return true; } if (!isCustomer()) { Swaad.toast('Only customer accounts can shop. You are logged in as a ' + Swaad.me.role + '.', 'err'); return true; } return false; };
  async function addToCart(id, qty, fromImg) {
    if (needLogin()) return;
    try { const c = await Swaad.post('/api/cart', { product_id: id, qty }); Swaad.flyToCart(fromImg); Swaad.setCartCount(c.items.reduce((s, i) => s + i.qty, 0)); Swaad.toast('Added to cart', 'ok'); }
    catch (e) { Swaad.toast(e.message, 'err'); }
  }
  async function toggleFav(id, btns) {
    if (needLogin()) return;
    const r = await Swaad.post('/api/wishlist/' + id); r.wished ? wished.add(id) : wished.delete(id);
    $$(`[data-fav="${id}"]`).forEach((b) => { b.classList.toggle('on', r.wished); b.setAttribute('aria-pressed', r.wished); });
    Swaad.toast(r.wished ? 'Added to favourites' : 'Removed from favourites');
  }
  on($('#grid'), 'click', '[data-cart]', (e, b) => addToCart(Number(b.dataset.cart), 1, b.closest('.pcard').querySelector('img')));
  on($('#grid'), 'click', '[data-fav]', (e, b) => toggleFav(Number(b.dataset.fav)));
  on($('#grid'), 'click', '[data-open]', (e, b) => openProduct(Number(b.dataset.open)));

  // ----- product modal -----
  const modal = $('#modal'), sheet = $('#sheet'); let openId = null, qty = 1, replyTo = null;
  const close = () => { modal.classList.remove('open'); document.body.style.overflow = ''; openId = null; history.replaceState(null, '', location.pathname + location.search.replace(/[?&]open=\d+/, '')); };
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openId) close(); });

  async function openProduct(id) {
    openId = id; qty = 1; replyTo = null;
    modal.classList.add('open'); document.body.style.overflow = 'hidden';
    sheet.innerHTML = '<div class="skeleton" style="height:520px"></div>';
    try {
      const [{ product: p, seller, my_vote }, revs] = await Promise.all([Swaad.get('/api/products/' + id), Swaad.get(`/api/products/${id}/reviews`)]);
      renderModal(p, seller, my_vote, revs);
    } catch (e) { sheet.innerHTML = `<div class="empty"><div class="big">😕</div>${esc(e.message)}<p><button class="btn" id="mclose">Close</button></p></div>`; $('#mclose').onclick = close; }
  }
  function revHtml(r, revs, isReply) {
    const name = r.display_name, init = name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
    const avatar = r.user_avatar ? `<img class="ravatar" src="${src(r.user_avatar)}" alt="">` : `<div class="ravatar" style="${r.badge === 'Swaad Team' ? 'background:#e3f2fd' : ''}">${esc(r.badge === 'Swaad Team' ? 'ST' : init)}</div>`;
    const canReply = Swaad.me && (Swaad.me.role === 'admin' || r.user_id === Swaad.me.id || (Swaad.me.role === 'seller' && revs.product_seller_user === Swaad.me.id));
    return `<div class="${isReply ? 'reply' : 'review'}" data-rid="${r.id}">${avatar}
      <div class="who2"><b>${esc(name)}</b>${r.badge ? `<span class="vbadge ${r.badge === 'Swaad Team' ? 'team' : ''}">${esc(r.badge)}</span>` : ''}${r.verified ? '<span class="vbadge">✓ Verified buyer</span>' : ''}<span class="when">${Swaad.date(r.created_at)}</span></div>
      ${!isReply && r.rating ? `<div style="grid-column:2">${Swaad.stars(r.rating)}</div>` : ''}
      <p>${esc(r.text)}</p>
      <div class="rbar"><button data-rv="1" data-id="${r.id}" class="${r.my_vote === 1 ? 'on' : ''}" aria-label="Like">👍 <span>${r.likes}</span></button><button data-rv="-1" data-id="${r.id}" class="${r.my_vote === -1 ? 'on' : ''}" aria-label="Dislike">👎 <span>${r.dislikes}</span></button>
        ${!isReply && Swaad.me ? `<button data-reply="${r.id}">Reply</button>` : ''}${r.is_mine && !isReply ? `<button data-edit="${r.id}">Edit</button>` : ''}${r.is_mine || (Swaad.me && Swaad.me.role === 'admin') ? `<button data-delrev="${r.id}">Delete</button>` : ''}</div>
      ${isReply ? '' : (r.replies || []).map((x) => revHtml(x, revs, true)).join('')}
      <div class="reply-slot" style="grid-column:2" data-slot="${r.id}"></div></div>`;
  }
  function renderModal(p, seller, myVote, revs) {
    const stock = p.stock > 0 ? (p.stock <= 10 ? `<span class="badge warn">Only ${p.stock} left</span>` : '<span class="badge ok">In Stock</span>') : '<span class="badge bad">Out of stock</span>';
    const dist = revs.distribution.map((d) => `<div><span>${d.stars}★</span><span><i style="display:block;width:${revs.count ? (d.n / revs.count) * 100 : 0}%"></i></span><b>${d.n}</b></div>`).join('');
    let form = '';
    if (!Swaad.me) form = `<div class="rev-form">Want to share your experience? <a href="/login.html?next=${encodeURIComponent('/shop.html?open=' + p.id)}">Log in</a> and review after your order is delivered.</div>`;
    else if (revs.can_review && !revs.my_review) form = `<form class="rev-form" id="revForm"><b>Rate this product</b><div class="star-input" role="radiogroup" aria-label="Rating">${[5, 4, 3, 2, 1].map((n) => `<input type="radio" id="st${n}" name="rating" value="${n}"><label for="st${n}" title="${n} stars">★</label>`).join('')}</div>
      <textarea name="text" placeholder="How was the taste, packaging and delivery?" maxlength="1000" required></textarea><div class="form-error"></div><button class="btn small" style="margin-top:8px">Post review</button></form>`;
    else if (Swaad.me.role === 'customer' && !revs.my_review) form = '<div class="rev-form muted">You can review this product once your order with it has been delivered. This keeps every review honest.</div>';
    sheet.innerHTML = `<button class="x" aria-label="Close" id="mx">✕</button>
      <div class="pd"><div class="photo fit" id="photo" style="--bg:url('${src(p.image)}')" title="Click to zoom"><img src="${src(p.image)}" alt="${esc(p.name)}"></div>
      <div class="info"><div style="display:flex;gap:8px;align-items:center"><span class="veg ${p.is_veg ? '' : 'non'}"></span><span class="badge">${esc(p.category)}</span></div>
        <h2>${esc(p.name)}</h2>${Swaad.stars(p.rating, p.review_count || null)}
        <div class="maker-line"><img class="avatar" src="${src(seller.avatar || 'assets/user.jpg')}" alt=""><span>Made by <b>${esc(seller.business_name)}</b>, ${esc(seller.district || '')} ${seller.registered ? '<span class="vbadge">✓ Registered business</span>' : ''}</span></div>
        <dl><dt>Ingredients:</dt><dd>${esc(p.ingredients || 'Various spices and ingredients')}</dd><dt>Shelf life:</dt><dd>${esc(p.shelf_life || '1-2 months')}</dd><dt>Stock Status:</dt><dd>${stock}</dd>
        <dt>Price:</dt><dd class="price-big">${money(p.price)}</dd><dt>Description:</dt><dd>${esc(p.description || 'Store in a cool and dry place.')}</dd></dl>
        <div class="buy"><div class="qty"><button id="qm" aria-label="Less">−</button><span id="qv">1</span><button id="qp" aria-label="More">+</button></div>
          <button class="btn" id="madd" ${p.stock <= 0 ? 'disabled' : ''}>🛒 Add to cart</button>
          <button class="round ${wished.has(p.id) ? 'on' : ''}" data-fav="${p.id}" aria-label="Favourite" style="height:42px;width:50px">♥</button></div>
        <div class="buy" style="margin-top:0"><button class="btn ghost small ${myVote === 1 ? 'gold' : ''}" id="plike">👍 <span id="lc">${p.likes}</span></button><button class="btn ghost small ${myVote === -1 ? 'gold' : ''}" id="pdis">👎 <span id="dc">${p.dislikes}</span></button><small class="muted">Do you like this product?</small></div>
      </div></div>
      <div class="reviews"><div class="rev-head"><h3>Customer Reviews</h3><span class="rev-count">${revs.count} review${revs.count === 1 ? '' : 's'}</span></div>
        ${revs.count ? `<div class="dist" aria-label="Rating breakdown">${dist}</div>` : ''}${form}
        <div id="revList">${revs.reviews.length ? revs.reviews.map((r) => revHtml(r, revs)).join('') : '<div class="empty">No reviews yet.</div>'}</div></div>`;
    sheet.scrollTop = 0;
    $('#mx').onclick = close;
    $('#photo').onclick = (e) => e.currentTarget.classList.toggle('zoom');
    $('#photo').onmousemove = (e) => { const r = e.currentTarget.getBoundingClientRect(); $('img', e.currentTarget).style.transformOrigin = `${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`; };
    $('#qm').onclick = () => { qty = Math.max(1, qty - 1); $('#qv').textContent = qty; }; $('#qp').onclick = () => { qty = Math.min(Math.min(20, p.stock), qty + 1); $('#qv').textContent = qty; };
    $('#madd').onclick = () => addToCart(p.id, qty, $('#photo img'));
    $('#plike').onclick = () => vote(p.id, 1); $('#pdis').onclick = () => vote(p.id, -1);
    const rf = $('#revForm'); if (rf) rf.onsubmit = async (e) => { e.preventDefault(); const d = Swaad.form(rf); if (!d.rating) return Swaad.showError(rf, 'Please choose a star rating'); try { await Swaad.post(`/api/products/${p.id}/reviews`, { rating: Number(d.rating), text: d.text }); Swaad.toast('Thanks for your review!', 'ok'); refreshAll(p.id); } catch (er) { Swaad.showError(rf, er.message); } };
  }
  async function vote(id, v) {
    if (!Swaad.me) return needLogin();
    try { const r = await Swaad.post(`/api/products/${id}/vote`, { value: v }); $('#lc').textContent = r.likes; $('#dc').textContent = r.dislikes; $('#plike').classList.toggle('gold', r.my_vote === 1); $('#pdis').classList.toggle('gold', r.my_vote === -1); } catch (e) { Swaad.toast(e.message, 'err'); }
  }
  async function refreshAll(id) { const [{ product: p, seller, my_vote }, revs] = await Promise.all([Swaad.get('/api/products/' + id), Swaad.get(`/api/products/${id}/reviews`)]); const top = sheet.scrollTop; renderModal(p, seller, my_vote, revs); sheet.scrollTop = top; load(); }
  on(sheet, 'click', '[data-fav]', (e, b) => toggleFav(Number(b.dataset.fav)));
  on(sheet, 'click', '[data-rv]', async (e, b) => { if (!Swaad.me) return needLogin(); await Swaad.post(`/api/reviews/${b.dataset.id}/vote`, { value: Number(b.dataset.rv) }); refreshAll(openId); });
  on(sheet, 'click', '[data-delrev]', async (e, b) => { if (!confirm('Delete this review?')) return; await Swaad.del('/api/reviews/' + b.dataset.delrev); refreshAll(openId); });
  on(sheet, 'click', '[data-reply]', (e, b) => {
    const slot = $(`[data-slot="${b.dataset.reply}"]`); if (slot.innerHTML) { slot.innerHTML = ''; return; }
    slot.innerHTML = `<form class="rev-form" style="margin:8px 0 0"><textarea placeholder="Write a reply…" maxlength="1000" required></textarea><div class="form-error"></div><button class="btn small" style="margin-top:6px">Reply</button></form>`;
    $('form', slot).onsubmit = async (ev) => { ev.preventDefault(); try { await Swaad.post(`/api/products/${openId}/reviews`, { parent_id: Number(b.dataset.reply), text: $('textarea', slot).value }); refreshAll(openId); } catch (er) { Swaad.showError($('form', slot), er.message); } };
  });
  on(sheet, 'click', '[data-edit]', (e, b) => {
    const card = b.closest('.review'), slot = $('.reply-slot', card), old = $('p', card).textContent;
    slot.innerHTML = `<form class="rev-form" style="margin:8px 0 0"><div class="star-input">${[5, 4, 3, 2, 1].map((n) => `<input type="radio" id="e${n}" name="rating" value="${n}"><label for="e${n}">★</label>`).join('')}</div><textarea required maxlength="1000">${esc(old)}</textarea><div class="form-error"></div><button class="btn small" style="margin-top:6px">Save</button></form>`;
    $('form', slot).onsubmit = async (ev) => { ev.preventDefault(); const f = $('form', slot); const rating = (f.querySelector('input:checked') || {}).value; if (!rating) return Swaad.showError(f, 'Choose a rating'); try { await Swaad.put('/api/reviews/' + b.dataset.edit, { rating: Number(rating), text: $('textarea', f).value }); refreshAll(openId); } catch (er) { Swaad.showError(f, er.message); } };
  });

  await load();
  const open = Number(qs.get('open')); if (open) openProduct(open);
})();
