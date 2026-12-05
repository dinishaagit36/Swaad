'use strict';
// Shared test harness: boots the real server on a random port with a throwaway in-memory database.
const fs = require('fs');
const os = require('os');
const path = require('path');

function boot(extra = {}) {
  process.env.DB_FILE = ':memory:';
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'swaad-test-'));
  process.env.ADMIN_PHONE = '9800000000';
  process.env.ADMIN_PASSWORD = 'adminpass1';
  process.env.PAYMENT_MODE = 'simulator';
  process.env.DEMO_MODE = '';
  Object.assign(process.env, extra);
  const { server } = require('../server/index.js');
  return new Promise((resolve) => server.listen(0, () => {
    const base = `http://localhost:${server.address().port}`;
    resolve({ base, server, close: () => server.close(), client: () => client(base) });
  }));
}

function client(base) {
  let cookie = '';
  const call = async (method, url, body, opts = {}) => {
    const headers = { ...(body !== undefined && { 'Content-Type': opts.contentType || 'application/json' }), ...(cookie && { Cookie: cookie }), ...(opts.headers || {}) };
    const res = await fetch(base + url, { method, headers, redirect: 'manual', body: body === undefined ? undefined : (opts.raw ? body : JSON.stringify(body)) });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
  return call;
}

const addDays = (n) => new Date(Date.now() + 5.75 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const customer = (n) => ({ name: `Test Buyer ${n}`, phone: `98123456${String(n).padStart(2, '0')}`, email: `buyer${n}@t.com`, address: 'Tole 4, Pokhara-10', gender: 'Female', password: 'secret123', confirmPassword: 'secret123' });

const delivery = (over = {}) => ({ name: 'Receiver Name', phone: '9812345678', province: 'Gandaki', district: 'Kaski', municipality: 'Pokhara', ward: 10,
  address: 'Lakeside road, house 12', delivery_date: addDays(5), delivery_slot: 'morning', payment_method: 'cod', ...over });

module.exports = { boot, client, addDays, customer, delivery };
