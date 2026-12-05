'use strict';
// Image uploads (JSON data-URL, no multipart parser needed). Validates real file type by magic bytes.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const { bad } = require('../http');

const MAX_BYTES = 2 * 1024 * 1024;
const SIGS = [
  { ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'png', test: (b) => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'webp', test: (b) => b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP' },
];
function saveImage(dataUrl, prefix = 'img') {
  const m = String(dataUrl || '').match(/^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw bad('Please choose a JPG, PNG or WEBP image');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > MAX_BYTES) throw bad('Image is too large. Maximum size is 2 MB.');
  const sig = SIGS.find((s) => s.test(buf));
  if (!sig) throw bad('That file is not a valid image');
  fs.mkdirSync(config.UPLOAD_DIR, { recursive: true });
  const name = `${prefix}-${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}.${sig.ext}`;
  fs.writeFileSync(path.join(config.UPLOAD_DIR, name), buf);
  return `/uploads/${name}`;
}
module.exports = { saveImage, MAX_BYTES };
