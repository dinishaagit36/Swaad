(async () => {
  const { $, $$, esc, money, src } = Swaad;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const bg = (url) => `--bg:url('${esc(url)}')`;          // blurred backdrop for .fit boxes

  await Swaad.load();
  await Swaad.renderHeader({ light: true });
  await Swaad.renderFooter({ home: true });

  // ---------- headline: animate word by word ----------
  const title = $('#heroTitle');
  title.innerHTML = title.textContent.trim().split(/\s+/).map((w, i) => `<span class="w" style="--i:${i}">${esc(w)}</span>`).join(' ');

  // ---------- hero slideshow: crossfade, full picture (no crop), progress bars ----------
  // Pauses on hover, keyboard focus and when the tab is hidden; stays still if the user prefers reduced motion.
  const art = $('#heroArt'), slides = $$('.slide', art), dotsBox = $('#heroDots');
  const dots = slides.map((_, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('aria-label', `Show photo ${i + 1}`); b.innerHTML = '<i></i>';
    b.onclick = () => { show(i); play(); };
    dotsBox.append(b); return b;
  });
  let cur = -1, timer = null;
  function show(i) {
    if (cur >= 0) { slides[cur].classList.remove('active'); slides[cur].setAttribute('aria-hidden', 'true'); dots[cur].classList.remove('active'); }
    cur = i;
    slides[cur].classList.add('active'); slides[cur].removeAttribute('aria-hidden');
    void dots[cur].offsetWidth;                          // restart the progress-bar animation
    dots[cur].classList.add('active');
  }
  const stop = () => { clearInterval(timer); timer = null; };
  const play = () => { stop(); if (!reduceMotion && slides.length > 1) timer = setInterval(() => show((cur + 1) % slides.length), 5000); };
  show(0); play();
  art.addEventListener('mouseenter', stop); art.addEventListener('mouseleave', play);
  art.addEventListener('focusin', stop); art.addEventListener('focusout', play);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : play()));

  // ---------- numbers that come from the server config ----------
  const cfg = Swaad.config, rate = Math.round(cfg.commission_rate * 100);
  $('#makerShare').textContent = $('#makerShare2').textContent = 100 - rate + '%';
  $('#swaadShare').textContent = rate + '%';
  $('#stYears').textContent = new Date().getFullYear() - cfg.founded;

  // ---------- data (one failing request must not blank the whole page) ----------
  const safe = (p, fallback) => p.catch(() => fallback);
  const [{ categories }, { products }, { sellers }, { testimonials }] = await Promise.all([
    safe(Swaad.get('/api/categories'), { categories: [] }),
    safe(Swaad.get('/api/products?sort=popular'), { products: [] }),
    safe(Swaad.get('/api/sellers'), { sellers: [] }),
    safe(Swaad.get('/api/testimonials'), { testimonials: [] }),
  ]);
  Swaad.countUp($('#stProducts'), products.length);
  Swaad.countUp($('#stMakers'), sellers.length);

  // ---------- services (category circles) ----------
  $('#services').innerHTML = categories.map((c, i) => `
    <a class="service reveal" style="transition-delay:${i * 90}ms" href="/shop.html?category=${esc(c.key)}">
      <div class="circle"><img src="${src(c.cover)}" alt="${esc(c.label)}" loading="lazy"></div>
      <h3>${esc(c.label)}</h3><small>${c.count} products</small>
    </a>`).join('');

  // ---------- customer favourites: compact row, photo fits fully in its box ----------
  $('#featured').innerHTML = products.slice(0, 7).map((p, i) => `
    <a class="fav" href="/shop.html?open=${p.id}" aria-label="View ${esc(p.name)}">
      <span class="rank">${i + 1}</span>
      <span class="pic fit" style="${bg(src(p.image))}"><img src="${src(p.image)}" alt="${esc(p.name)}" loading="lazy"></span>
      <h3>${esc(p.name)}</h3>
      <div class="fp"><span>${money(p.price)}</span>${Swaad.stars(p.rating)}</div>
    </a>`).join('');

  // ---------- testimonials: admin-managed, each with its date ----------
  const box = $('#testi'), dotWrap = $('#testiDots');
  if (!testimonials.length) {
    box.innerHTML = '<p class="center muted">Be the first to tell us about your Swaad experience.</p>';
  } else {
    box.innerHTML = testimonials.map((x, i) => `
      <blockquote class="${i ? '' : 'active'}">${Swaad.stars(x.rating)}<q>${esc(x.text)}</q>
        <footer>${esc(x.name)}<small>${esc(x.location || '')}${x.location ? ' · ' : ''}<time datetime="${esc(x.given_on)}">${Swaad.date(x.given_on)}</time></small></footer>
      </blockquote>`).join('');
    dotWrap.innerHTML = testimonials.map((_, i) => `<button type="button" class="${i ? '' : 'active'}" aria-label="Testimonial ${i + 1}"></button>`).join('');
    const quotes = $$('blockquote', box), tdots = $$('button', dotWrap);
    let k = 0, tt = null;
    const go = (i) => { quotes[k].classList.remove('active'); tdots[k].classList.remove('active'); k = i; quotes[k].classList.add('active'); tdots[k].classList.add('active'); };
    const auto = () => { clearInterval(tt); if (!reduceMotion && quotes.length > 1) tt = setInterval(() => go((k + 1) % quotes.length), 6500); };
    tdots.forEach((b, i) => (b.onclick = () => { go(i); auto(); }));
    auto();
  }

  Swaad.reveal();
})();
