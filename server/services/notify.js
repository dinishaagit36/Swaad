'use strict';
// In-app notifications (bell icon). Every important business event creates one.
const { db } = require('../db');

function notify(userId, type, title, body, link) {
  if (!userId) return;
  db.prepare('INSERT INTO notifications (user_id,type,title,body,link) VALUES (?,?,?,?,?)')
    .run(userId, type, String(title).slice(0, 120), body ? String(body).slice(0, 300) : null, link || null);
}
function notifyAdmins(type, title, body, link) {
  for (const a of db.prepare("SELECT id FROM users WHERE role='admin' AND status='active'").all()) notify(a.id, type, title, body, link);
}
function notifySeller(sellerId, type, title, body, link) {
  const s = db.prepare('SELECT user_id FROM sellers WHERE id=?').get(sellerId);
  if (s) notify(s.user_id, type, title, body, link);
}
module.exports = { notify, notifyAdmins, notifySeller };
