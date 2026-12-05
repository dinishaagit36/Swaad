'use strict';
// eSewa ePay v2 integration (HMAC-SHA256 signed form + signed callback verification).
// Modes: simulator (built-in demo gateway), sandbox (eSewa test env), live (production).
const crypto = require('crypto');
const config = require('../config');

const ENDPOINTS = {
  sandbox: 'https://rc-epay.esewa.com.np/api/epay/main/v2/form',
  live: 'https://epay.esewa.com.np/api/epay/main/v2/form',
  simulator: '/mock-esewa',
};
const sign = (fields, names, secret = config.ESEWA_SECRET) =>
  crypto.createHmac('sha256', secret).update(names.split(',').map((n) => `${n}=${fields[n]}`).join(',')).digest('base64');

// Behind a hosting proxy (Render, Railway, Fly) the public scheme arrives in x-forwarded-proto; BASE_URL overrides everything.
const baseUrl = (req) => config.BASE_URL || `${(req.headers['x-forwarded-proto'] || 'http').split(',')[0]}://${req.headers.host}`;

// Build the signed form the browser auto-submits to eSewa.
function buildForm({ amount, delivery, txnUuid, req }) {
  const total = amount + delivery;
  const fields = {
    amount: String(amount), tax_amount: '0', product_service_charge: '0', product_delivery_charge: String(delivery),
    total_amount: String(total), transaction_uuid: txnUuid, product_code: config.ESEWA_PRODUCT_CODE,
    success_url: `${baseUrl(req)}/payment/esewa/success`, failure_url: `${baseUrl(req)}/payment/esewa/failure`,
    signed_field_names: 'total_amount,transaction_uuid,product_code',
  };
  fields.signature = sign(fields, fields.signed_field_names);
  return { action: ENDPOINTS[config.PAYMENT_MODE] || ENDPOINTS.simulator, method: 'POST', fields, mode: config.PAYMENT_MODE };
}

// Verify the `data` query param eSewa appends to success_url (base64 JSON, signed).
function verifyCallback(dataB64) {
  let data;
  try { data = JSON.parse(Buffer.from(String(dataB64), 'base64').toString('utf8')); } catch { return { ok: false, reason: 'unreadable' }; }
  if (!data || typeof data.signature !== 'string' || typeof data.signed_field_names !== 'string') return { ok: false, reason: 'malformed' };
  const expected = sign(data, data.signed_field_names);
  const a = Buffer.from(expected), b = Buffer.from(data.signature);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, reason: 'bad signature' };
  if (data.product_code !== config.ESEWA_PRODUCT_CODE) return { ok: false, reason: 'wrong merchant' };
  return { ok: true, data, amount: Number(String(data.total_amount).replace(/,/g, '')) };
}
// Used by the built-in simulator to answer like eSewa would.
function simulatorResponse(fields, status = 'COMPLETE') {
  const out = {
    transaction_code: 'SIM' + crypto.randomBytes(4).toString('hex').toUpperCase(), status,
    total_amount: fields.total_amount, transaction_uuid: fields.transaction_uuid, product_code: fields.product_code,
    signed_field_names: 'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names',
  };
  out.signature = sign(out, out.signed_field_names);
  return Buffer.from(JSON.stringify(out)).toString('base64');
}
module.exports = { buildForm, verifyCallback, simulatorResponse, sign };
