(async () => {
  const { $, $$, esc, money, src, on } = Swaad;
  await Swaad.load(); if (!Swaad.requireRole('customer')) return;
  await Swaad.renderHeader(); await Swaad.renderFooter();
  const form = $('#dform'); let cart = null, win = null;

  await Swaad.fillDistricts($('#province'), $('#district'));
  $('#payMode').textContent = { simulator: '(demo gateway)', sandbox: '(eSewa test mode)', live: '' }[Swaad.config.payment_mode] || '';
  $('#slots').innerHTML = Object.entries(Swaad.config.slots).map(([k, v], i) => `<label class="slot"><input type="radio" name="delivery_slot" value="${k}" ${i === 0 ? 'checked' : ''}><b>${k[0].toUpperCase() + k.slice(1)}</b>${v}</label>`).join('');

  // prefill from the saved profile
  const u = Swaad.me; Swaad.fill(form, { name: u.name, phone: u.phone, municipality: u.municipality, ward: u.ward, address: u.address, landmark: u.landmark, map_url: u.map_url });
  if (u.district) { $('#district').value = u.district; $('#district').dispatchEvent(new Event('change')); }

  const district = () => $('#district').value || '';
  async function loadCart() {
    cart = await Swaad.get('/api/cart' + (district() ? '?district=' + encodeURIComponent(district()) : ''));
    $('#empty').classList.toggle('hidden', cart.items.length > 0); $('#checkout').classList.toggle('hidden', !cart.items.length);
    Swaad.setCartCount(cart.items.reduce((s, i) => s + i.qty, 0)); renderSummary();
  }
  function renderSummary() {
    $('#lines').innerHTML = cart.items.map((i) => `<div class="line"><img src="${src(i.image)}" alt=""><div><b>${esc(i.name)}</b><small>by ${esc(i.seller_name)} · ${money(i.price)}</small>
      <div class="qty" style="margin-top:6px"><button data-q="${i.product_id}" data-d="-1" aria-label="Less">−</button><span>${i.qty}</span><button data-q="${i.product_id}" data-d="1" aria-label="More">+</button></div></div>
      <div style="text-align:right"><b>${money(i.price * i.qty)}</b><br><button class="btn small ghost" data-rm="${i.product_id}" aria-label="Remove ${esc(i.name)}">✕</button></div></div>`).join('');
    const left = cart.free_delivery_above - cart.subtotal, pct = Math.min(100, (cart.subtotal / cart.free_delivery_above) * 100);
    $('#totals').innerHTML = `<div class="free-bar"><i style="width:${pct}%"></i></div><small class="muted">${left > 0 ? `Add ${money(left)} more for <b>free delivery</b>` : '🎉 You get free delivery!'}</small>
      <div class="sumrow" style="margin-top:10px"><span>Subtotal</span><span>${money(cart.subtotal)}</span></div>
      <div class="sumrow"><span>Delivery ${district() ? '(' + esc(district()) + ')' : ''}</span><span>${district() ? (cart.delivery_fee ? money(cart.delivery_fee) : 'Free') : 'Choose district'}</span></div>
      <div class="sumrow total"><span>Total</span><span>${money(cart.total)}</span></div>`;
  }
  on($('#lines'), 'click', '[data-q]', async (e, b) => {
    const item = cart.items.find((i) => i.product_id === Number(b.dataset.q));
    try { cart = await Swaad.put(`/api/cart/${item.product_id}` + (district() ? '?district=' + district() : ''), { qty: item.qty + Number(b.dataset.d) }); } catch (er) { Swaad.toast(er.message, 'err'); }
    $('#empty').classList.toggle('hidden', cart.items.length > 0); $('#checkout').classList.toggle('hidden', !cart.items.length); Swaad.setCartCount(cart.items.reduce((s, i) => s + i.qty, 0)); renderSummary();
  });
  on($('#lines'), 'click', '[data-rm]', async (e, b) => { cart = await Swaad.del(`/api/cart/${b.dataset.rm}` + (district() ? '?district=' + district() : '')); $('#empty').classList.toggle('hidden', cart.items.length > 0); $('#checkout').classList.toggle('hidden', !cart.items.length); Swaad.setCartCount(cart.items.reduce((s, i) => s + i.qty, 0)); renderSummary(); });

  // delivery window depends on the district (homemade = prepared fresh, so far places need more days)
  async function loadWindow() {
    if (!district()) { $('#leadNote').textContent = 'Choose your district to see the earliest delivery date.'; return; }
    win = await Swaad.get('/api/delivery-window?district=' + encodeURIComponent(district()));
    const d = $('#ddate'); d.min = win.min; d.max = win.max; if (!d.value || d.value < win.min) d.value = win.min;
    const days = { kaski: 'Pokhara valley', gandaki: 'Gandaki Province', nepal: 'the rest of Nepal' }[win.zone];
    $('#leadNote').innerHTML = `📅 Earliest delivery to <b>${esc(district())}</b> is <b>${Swaad.date(win.min)}</b> (${days}, delivery fee ${money(win.fee)}). Schedule up to ${Swaad.config.max_advance_days} days ahead.`;
    await loadCart();
  }
  $('#district').addEventListener('change', loadWindow);

  // ----- location pin -----
  const status = (html) => { const s = $('#geoStatus'); s.innerHTML = html; s.classList.toggle('show', !!html); };
  function pin(lat, lng, note) {
    $('#lat').value = lat; $('#lng').value = lng;
    status(`✅ Location pinned: <b>${(+lat).toFixed(5)}, ${(+lng).toFixed(5)}</b> ${note || ''} <a href="https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}" target="_blank" rel="noopener">View ↗</a> · <button type="button" class="btn small ghost" id="unpin">Remove pin</button>`);
    $('#mapFrame').src = `https://www.openstreetmap.org/export/embed.html?bbox=${lng - 0.004}%2C${lat - 0.0025}%2C${+lng + 0.004}%2C${+lat + 0.0025}&layer=mapnik&marker=${lat}%2C${lng}`; $('#mapbox').classList.add('show');
  }
  on(document, 'click', '#unpin', () => { $('#lat').value = ''; $('#lng').value = ''; $('#mapbox').classList.remove('show'); status(''); $('#mapUrl').value = ''; });
  $('#geoBtn').onclick = () => {
    if (!navigator.geolocation) return status('⚠️ Your browser cannot share location. Paste a map link instead.');
    status('Finding your location…');
    navigator.geolocation.getCurrentPosition((p) => pin(p.coords.latitude.toFixed(6), p.coords.longitude.toFixed(6), `(accurate to about ${Math.round(p.coords.accuracy)} m)`),
      (er) => status('⚠️ ' + (er.code === 1 ? 'Location permission was denied. You can paste a map link instead.' : 'Could not get your location. Try pasting a map link.')), { enableHighAccuracy: true, timeout: 12000 });
  };
  async function checkLink() {
    const v = $('#mapUrl').value.trim(); if (!v) return status('');
    try { const r = await Swaad.post('/api/geo/parse-map', { input: v }); pin(r.lat, r.lng, '(from your link)'); } catch (er) { $('#lat').value = ''; $('#lng').value = ''; $('#mapbox').classList.remove('show'); status('⚠️ ' + esc(er.message)); }
  }
  $('#mapCheck').onclick = checkLink; $('#mapUrl').addEventListener('change', checkLink);
  $('#isGift').onchange = (e) => $('#giftBox').classList.toggle('hidden', !e.target.checked);

  form.onsubmit = async (e) => {
    e.preventDefault(); Swaad.clearError(form);
    const d = Swaad.form(form);
    for (const k of ['contactless', 'is_gift', 'save_address']) d[k] = form.elements[k].checked;
    try {
      const r = await Swaad.busy($('#proceed'), () => Swaad.post('/api/orders', d));
      if (r.payment) {               // hand over to eSewa (or the built-in demo gateway) with a signed form
        const f = document.createElement('form'); f.method = r.payment.method; f.action = r.payment.action;
        for (const [k, v] of Object.entries(r.payment.fields)) { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.append(i); }
        document.body.append(f); Swaad.toast('Redirecting to eSewa…'); f.submit();
      } else location.href = `/order.html?id=${r.order.id}&placed=1`;
    } catch (er) { Swaad.showError(form, er.message); }
  };
  await loadCart(); await loadWindow();
})();
