'use strict';
// Read-only SQL helper for DB testing:   npm run db:query -- "SELECT status, COUNT(*) n FROM orders GROUP BY status"
// Only SELECT / PRAGMA / EXPLAIN are allowed, so you cannot damage the data by accident.
const { DatabaseSync } = require('node:sqlite');
const config = require('../server/config');
const sql = process.argv.slice(2).join(' ').trim();
if (!sql) { console.log('Usage: npm run db:query -- "SELECT * FROM sellers"\nTables: users sellers products orders order_items payments payouts reviews notifications testimonials audit_log ...'); process.exit(0); }
if (!/^\s*(select|pragma|explain|with)\b/i.test(sql) || /;\s*\S/.test(sql)) { console.error('Only a single SELECT / PRAGMA / EXPLAIN statement is allowed.'); process.exit(1); }
const db = new DatabaseSync(config.DB_FILE);
try { console.table(db.prepare(sql).all().map((r) => ({ ...r }))); } catch (e) { console.error('SQL error:', e.message); process.exit(1); }
