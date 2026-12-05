'use strict';
// Nepal geography, delivery zones/fees/dates, and map-link parsing for the delivery form.
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { bad } = require('../http');

const GEO = JSON.parse(fs.readFileSync(path.join(config.ROOT, 'data', 'nepal-geo.json'), 'utf8'));
const DISTRICT_TO_PROVINCE = new Map();
for (const [prov, ds] of Object.entries(GEO)) for (const d of ds) DISTRICT_TO_PROVINCE.set(d, prov);

const SLOTS = { morning: '8 am - 12 pm', afternoon: '12 pm - 4 pm', evening: '4 pm - 7 pm' };

function zoneFor(district) {
  if (district === 'Kaski') return 'kaski';
  if (DISTRICT_TO_PROVINCE.get(district) === 'Gandaki') return 'gandaki';
  return 'nepal';
}
function deliveryFee(district, subtotal) {
  if (!subtotal) return 0;
  if (subtotal >= config.FREE_DELIVERY_ABOVE) return 0;
  return config.DELIVERY_FEES[zoneFor(district)];
}
const nepalToday = () => new Date(Date.now() + 5.75 * 3600e3).toISOString().slice(0, 10); // UTC+5:45
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
function deliveryWindow(district) {
  const today = nepalToday();
  return { min: addDays(today, config.LEAD_DAYS[zoneFor(district)]), max: addDays(today, config.MAX_ADVANCE_DAYS), zone: zoneFor(district) };
}

const inNepal = (lat, lng) => lat >= 26.3 && lat <= 30.5 && lng >= 80.0 && lng <= 88.3;
const MAP_HOSTS = /(^|\.)(google\.[a-z.]+|goo\.gl|openstreetmap\.org|maps\.apple\.com)$/i;

// Accepts a pasted Google Maps / OpenStreetMap link (or plain "lat,lng") and returns {lat,lng,url}.
function parseMapInput(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const plain = raw.match(/^(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/);
  let lat, lng, url = null;
  if (plain) { lat = +plain[1]; lng = +plain[2]; }
  else {
    let u;
    try { u = new URL(raw); } catch { throw bad('That does not look like a map link. Paste a Google Maps or OpenStreetMap link, or "lat,lng".'); }
    if (u.protocol !== 'https:' || !MAP_HOSTS.test(u.hostname)) throw bad('Only https Google Maps or OpenStreetMap links are accepted.');
    if (/goo\.gl$/i.test(u.hostname)) throw bad('Short links (maps.app.goo.gl) cannot be read. Open the link in your browser and paste the full address, or use "Use my current location".');
    const s = decodeURIComponent(u.href);
    let m = s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)                       // google: .../@28.2096,83.9856,15z
      || s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/)                      // google place data
      || s.match(/[?&](?:q|ll|query|destination|center|daddr)=(-?\d+\.\d+)[ ,+]+(-?\d+\.\d+)/) // google query forms
      || s.match(/[?&]mlat=(-?\d+\.\d+)&mlon=(-?\d+\.\d+)/)             // osm marker
      || s.match(/#map=\d+\/(-?\d+\.\d+)\/(-?\d+\.\d+)/);               // osm view
    if (!m) throw bad('Could not find coordinates in that link. Use "Share > Copy link" from a dropped pin, or use "Use my current location".');
    lat = +m[1]; lng = +m[2]; url = u.href.slice(0, 500);
  }
  if (!inNepal(lat, lng)) throw bad('That location is outside Nepal. We deliver within Nepal only.');
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, url };
}
const osmLink = (lat, lng) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
const googleLink = (lat, lng) => `https://www.google.com/maps?q=${lat},${lng}`;

module.exports = { GEO, DISTRICT_TO_PROVINCE, SLOTS, zoneFor, deliveryFee, deliveryWindow, nepalToday, addDays, inNepal, parseMapInput, osmLink, googleLink };
