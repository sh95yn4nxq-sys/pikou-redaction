'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const pending = require('../src/pending-images');

test('images en attente : garder, relire, nettoyer', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pikou-att-'));
  const k1 = await pending.save(dir, { bytes: new Uint8Array([1, 2, 3]), filename: 'été.jpg', mimeType: 'image/jpeg' });
  const k2 = await pending.save(dir, { bytes: new Uint8Array([4]), filename: 'b.png', mimeType: 'image/png' });
  const r = await pending.read(dir, k1);
  assert.deepStrictEqual(Array.from(r.bytes), [1, 2, 3]);
  assert.strictEqual(r.filename, 'été.jpg');
  assert.strictEqual(await pending.gc(dir, [k1]), 2); // k2 : .bin + .json
  await assert.rejects(() => pending.read(dir, k2), (e) => e.code === 'pending_missing');
  await assert.rejects(() => pending.read(dir, '../reglages'), /invalide/);
  await pending.remove(dir, k1);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});
