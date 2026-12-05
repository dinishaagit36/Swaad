'use strict';
// Copies ingredients / shelf life / description from data/products.json into the EXISTING database,
// matching products by name. Orders, users and reviews are NOT touched (unlike `npm run db:reset`).
//   npm run sync:products            -> shows what would change (dry run)
//   npm run sync:products -- --apply -> applies the changes
const fs = require('node:fs'); const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../server/config');
const apply = process.argv.includes('--apply');
const items = JSON.parse(fs.readFileSync(path.join(config.ROOT, 'data', 'products.json'), 'utf8'));
const db = new DatabaseSync(config.DB_FILE);
const find = db.prepare('SELECT id, ingredients, shelf_life, description FROM products WHERE name = ?');
const upd = db.prepare('UPDATE products SET ingredients = ?, shelf_life = ?, description = ? WHERE id = ?');
let changed = 0, missing = 0;
for (const p of items) {
  const row = find.get(p.name);
  if (!row) { missing++; console.log(`! not in database: ${p.name}`); continue; }
  if (row.ingredients !== p.ingredients || row.shelf_life !== p.shelf_life || row.description !== p.description) {
    changed++; console.log(`~ ${p.name}\n    was: ${row.ingredients}\n    now: ${p.ingredients}`);
    if (apply) upd.run(p.ingredients, p.shelf_life, p.description, row.id);
  }
}
console.log(`\n${changed} product(s) ${apply ? 'updated' : 'would change (dry run, add --apply to save)'}; ${missing} not found.`);
