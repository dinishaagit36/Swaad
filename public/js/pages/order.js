(async () => {
  const { $, $$, esc, money, src, on } = Swaad;
  await Swaad.load(); if (!Swaad.requireRole()) return;
  await Swaad.renderHeader(); await Swaad.renderFooter();
  const qs = new URLSearchParams(location.search), id = Number(qs.get('id'));
  $('#printBtn').onclick = () => print();
  const STEPS = [['pending', '📝', 'Placed'], ['confirmed', '✅', 'Confirmed'], ['preparing', '🍳', 'Preparing'], ['out_for_delivery', '🚚', 'On the way'], ['delivered', '🏠', 'Delivered']];

  const pay = qs.get('payment'), note = $('#payNote');
  const msg = { success: ['ok', '🎉 Payment received. Thank you! The makers have been notified.'], failed: ['bad', 'Payment did not go through. No money was taken. You can try again below.'],
    cancelled: ['bad', 'You cancelled the payment. Your order is waiting; you can pay again below.'], invalid: ['bad', 'We could not verify that payment response.'] }[pay];
  if (msg) note.innerHTML = `<div class="paynote ${msg[0]}" role="status">${msg[1]}</div>`;
  if (qs.get('placed')) note.innerHTML = '<div class="paynote ok" role="status">🎉 Order placed! You will get a notification at every step. Please keep your phone nearby on delivery day.</div>';
  if (msg || qs.get('placed')) history.replaceState(null, '', `?id=${id}`);

  async function render() {
    let o; try { o = (await Swaad.get('/api/orders/' + id)).order; } catch (e) { $('#order').innerHTML = `<div class="card empty"><div class="big">🤷</div>${esc(e.message)}</div>`; return; }
    $('#otitle').textContent = `Order #${o.id}`;
    const idx = STEPS.findIndex((s) => s[0] === o.status);
    const tracker = o.status === 'cancelled' ? `<div class="paynote bad">This order was cancelled${o.cancel_reason ? ': ' + esc(o.cancel_reason) : ''}.${o.payment_status === 'refunded' ? ' Your payment will be refunded to eSewa.' : ''}</div>`
      : o.status === 'awaiting_payment' ? `<div class="paynote wait">⏳ Waiting for your eSewa payment. Unpaid orders are released after ${30} minutes. <button class="btn small" id="payNow" style="margin-left:8px">Pay Rs. ${o.total} now</button></div>`
      : `<div class="tracker" aria-label="Order progress">${STEPS.map((s, i) => `<div class="tstep ${i < idx || o.status === 'delivered' ? 'done' : i === idx ? 'now' : ''}"><div class="dot">${s[1]}</div>${s[2]}</div>`).join('')}</div>`;
    const canCancel = ['awaiting_payment', 'pending', 'confirmed'].includes(o.status);
    $('#order').innerHTML = `<div class="card">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><div><span class="muted">Placed ${Swaad.date(o.created_at, true)}</span><br>${Swaad.badge(o.status)} ${Swaad.badge(o.payment_status)} <span class="badge gray">${o.payment_method === 'esewa' ? 'eSewa' : 'Cash on delivery'}</span></div>
      <div style="text-align:right"><small class="muted">Deliver on</small><br><b>${Swaad.date(o.delivery_date)}</b> · ${esc(o.slot_label)}</div></div>${tracker}
      <h3>Items</h3>${o.items.map((i) => `<div class="line"><img src="${src(i.image)}" alt=""><div><b>${esc(i.name)}</b><small>by ${esc(i.seller_name)} · ${money(i.unit_price)} × ${i.qty}</small></div><div style="text-align:right"><b>${money(i.line_total)}</b><br>${o.status !== 'cancelled' && o.status !== 'awaiting_payment' ? Swaad.badge(i.fulfil_status === 'pending' ? 'pending' : i.fulfil_status).replace('Order placed', 'Waiting for maker') : ''}</div></div>`).join('')}
      <div class="sumrow" style="margin-top:8px"><span>Subtotal</span><span>${money(o.subtotal)}</span></div><div class="sumrow"><span>Delivery</span><span>${o.delivery_fee ? money(o.delivery_fee) : 'Free'}</span></div><div class="sumrow total"><span>Total</span><span>${money(o.total)}</span></div>
      <div class="row c2" style="margin-top:22px"><div><h3>Delivering to</h3><p style="margin:0"><b>${esc(o.customer_name)}</b><br>📞 ${esc(o.phone)}${o.alt_phone ? ' / ' + esc(o.alt_phone) : ''}<br>${esc(o.address)}${o.landmark ? ' (near ' + esc(o.landmark) + ')' : ''}<br>${esc(o.municipality)}${o.ward ? '-' + o.ward : ''}, ${esc(o.district)}, ${esc(o.province)}</p>
        ${o.map_link ? `<p><a href="${esc(o.map_link)}" target="_blank" rel="noopener">📍 View pinned location ↗</a></p>` : ''}</div>
        <div><h3>Your notes</h3><ul style="margin:0;padding-left:18px">${o.notes ? `<li>Custom request: ${esc(o.notes)}</li>` : ''}${o.delivery_instructions ? `<li>Instructions: ${esc(o.delivery_instructions)}</li>` : ''}${o.contactless ? '<li>Contactless delivery</li>' : ''}${o.is_gift ? `<li>🎁 Gift${o.gift_from ? ' from ' + esc(o.gift_from) : ''}: “${esc(o.gift_message || '')}”</li>` : ''}${!o.notes && !o.delivery_instructions && !o.contactless && !o.is_gift ? '<li class="muted" style="list-style:none;margin-left:-18px">None</li>' : ''}</ul></div></div>
      ${o.payment ? `<p class="muted" style="font-size:.85rem">Payment ref: ${esc(o.payment.provider_ref || o.payment.txn_uuid)} (${esc(o.payment.status)})</p>` : ''}
      <h3 class="no-print" style="margin-top:22px">Timeline</h3><ul class="timeline no-print">${o.events.map((e) => `<li><b>${esc(Swaad.statusBadge(e.status)[1])}</b> <small class="muted">${Swaad.date(e.created_at, true)}</small>${e.note ? `<br><small>${esc(e.note)}</small>` : ''}</li>`).join('')}</ul>
      ${o.status === 'delivered' ? `<p class="no-print"><a class="btn" href="/profile.html?tab=purchases">⭐ Review your products</a></p>` : ''}
      ${canCancel && Swaad.me.role === 'customer' ? '<p class="no-print"><button class="btn danger small" id="cancelBtn">Cancel order</button></p>' : ''}</div>`;
    const pn = $('#payNow'); if (pn) pn.onclick = async () => { const { payment } = await Swaad.post(`/api/orders/${id}/pay`); const f = document.createElement('form'); f.method = payment.method; f.action = payment.action; for (const [k, v] of Object.entries(payment.fields)) { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.append(i); } document.body.append(f); f.submit(); };
    const cb = $('#cancelBtn'); if (cb) cb.onclick = async () => { if (!confirm('Cancel this order?')) return; try { await Swaad.post(`/api/orders/${id}/cancel`, { reason: 'Cancelled by customer' }); Swaad.toast('Order cancelled'); render(); } catch (e) { Swaad.toast(e.message, 'err'); } };
  }
  await render(); setInterval(() => { if (!document.hidden) render(); }, 20000);   // live-ish tracking
})();
