(async () => {
  const { $, $$ } = Swaad;
  await Swaad.load(); await Swaad.renderHeader({ light: true }); await Swaad.renderFooter();
  const qs = new URLSearchParams(location.search), next = qs.get('next');
  if (Swaad.me) { location.replace(next && next.startsWith('/') ? next : Swaad.home(Swaad.me)); return; }
  $$('.rate').forEach((r) => (r.textContent = Math.round(Swaad.config.commission_rate * 100) + '%'));
  await Promise.all([Swaad.fillDistricts($('#rProvince'), $('#rDistrict')), Swaad.fillDistricts(null, $('#bDistrict'), 'Kaski')]);

  function mode(m) {
    $$('#seg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
    $('#loginForm').classList.toggle('hidden', m !== 'login'); $('#regForm').classList.toggle('hidden', m === 'login');
    const seller = m === 'seller'; $('#sellerOnly').classList.toggle('hidden', !seller); $('#regForm [name=role]').value = seller ? 'seller' : 'customer';
    $$('[data-s]').forEach((el) => (el.required = seller && el.name !== 'business_district'));
    $('#regTitle').textContent = seller ? 'Open your shop on Swaad' : 'Create your account'; $('#regBtn').textContent = seller ? 'Submit application' : 'Create account';
  }
  $('#seg').onclick = (e) => { const b = e.target.closest('button'); if (b) mode(b.dataset.mode); };
  mode(['seller', 'customer'].includes(qs.get('mode')) ? qs.get('mode') : 'login');

  const go = (user) => { location.href = next && next.startsWith('/') ? next : Swaad.home(user); };
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; Swaad.clearError(f);
    try { const r = await Swaad.busy($('button', f), () => Swaad.post('/api/auth/login', Swaad.form(f))); go(r.user); } catch (er) { Swaad.showError(f, er.message); }
  };
  $('#regForm').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; Swaad.clearError(f);
    try { const r = await Swaad.busy($('#regBtn'), () => Swaad.post('/api/auth/register', Swaad.form(f)));
      if (r.user.role === 'seller') Swaad.toast('Application submitted. Swaad will review it soon.', 'ok'); go(r.user); }
    catch (er) { Swaad.showError(f, er.message); }
  };

  const demo = await Swaad.get('/api/demo');
  if (demo.enabled) {
    $('#demo').classList.remove('hidden');
    $('#demoBtns').innerHTML = demo.accounts.map((a) => `<button type="button" class="btn small ghost" data-role="${a.role}" title="${Swaad.esc(a.note)}">${Swaad.esc(a.label)}</button>`).join('');
    $('#demoBtns').onclick = async (e) => { const b = e.target.closest('button'); if (!b) return; try { const r = await Swaad.post('/api/demo/login', { role: b.dataset.role }); location.href = Swaad.home(r.user); } catch (er) { Swaad.showError($('#loginForm'), er.message); } };
  }
})();
