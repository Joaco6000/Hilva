const test = require('node:test');
const assert = require('node:assert/strict');
const Stock = require('../assets/core.js');

test('new inventory starts empty', () => {
  assert.deepEqual(Stock.empty(), { version: 1, products: [], movements: [] });
});

test('an empty inventory is accepted by validation', () => {
  assert.deepEqual(Stock.validate(Stock.empty()), Stock.empty());
});

test('an unsupported backup version is rejected', () => {
  assert.throws(() => Stock.validate({ version: 999, products: [], movements: [] }));
});

test('invalid inventory data is rejected', () => {
  assert.throws(() => Stock.validate({ version: 1, products: null, movements: [] }));
});
