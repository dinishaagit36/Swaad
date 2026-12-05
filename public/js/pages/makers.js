(async () => {
  const { $, esc } = Swaad;
  await Swaad.load();
  await Swaad.renderHeader({ light: true });
  await Swaad.renderFooter({ home: true });
  const { sellers } = await Swaad.get('/api/sellers');
  $('#makers').innerHTML = sellers.length ? sellers.map((s, i) => `<article class="maker reveal" style="transition-delay:${i * 70}ms"><img class="avatar" src="${Swaad.src(s.avatar || 'assets/user.jpg')}" alt=""><h3>${esc(s.business_name)}</h3>
    <span class="badge">${esc(s.business_type || 'Home kitchen')}</span> ${s.registered ? '<span class="badge ok">✓ Registered</span>' : ''}
    <p>${esc(s.bio || '')}</p><p><b>${s.products}</b> products · ${esc(s.district)}</p><a href="/shop.html?seller=${s.id}">View products →</a></article>`).join('') : '<p class="center muted">Our makers will appear here soon.</p>';
  Swaad.reveal();
})();
