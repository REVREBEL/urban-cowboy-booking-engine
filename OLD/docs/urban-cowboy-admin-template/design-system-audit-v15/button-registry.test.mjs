import test from 'node:test';
import assert from 'node:assert/strict';
import { actions, buttonEdits, extractStaticClasses, scanButtons } from './button-registry.mjs';

for (const [label, v] of Object.entries(actions)) {
  test(`action label: ${label}`, () => {
    const s = `<button type="button" data-custom disabled>${label.toUpperCase()}</button>`;
    const e = buttonEdits(s);
    assert.equal(e.length, 1);
    assert.equal(e[0].after, `<button class="button ${v}" type="button" data-custom disabled>`);
  });
}

test('unknown remains flagged as violation when static', () => {
  const s = '<button>Cancel reservation</button>';
  assert.equal(buttonEdits(s).length, 0);
  const res = scanButtons(s)[0];
  assert.equal(res.valid, false);
  assert.equal(res.status, 'violation');
});

test('dynamic template label without explicit data-contract is flagged as review', () => {
  const s = '<button type="submit">${t==="users"?"Save User":"Save locally"}</button>';
  const res = scanButtons(s)[0];
  assert.equal(res.valid, false);
  assert.equal(res.status, 'review');
});

test('valid preserved', () => {
  assert.equal(buttonEdits('<button class="button secondary">Cancel</button>').length, 0);
});

test('specialized attribute preserved', () => {
  assert.equal(scanButtons('<button data-word-view="card">Cards view</button>')[0].specialized, true);
});

test('specialized interactive surface preserved (collection-card, tile, catalog-item)', () => {
  assert.equal(scanButtons('<button class="collection-card" data-c-open="1">Card</button>')[0].specialized, true);
  assert.equal(scanButtons('<button class="catalog-item ${active}" data-catalog="1">Item</button>')[0].specialized, true);
  assert.equal(scanButtons('<button class="tile" type="button">Photo</button>')[0].specialized, true);
});

test('dynamic template interpolation on specialized class (lib-tab) preserved', () => {
  const s = `<button type="button" class="lib-tab\${i===0?' active':''}" role="tab">Buttons</button>`;
  assert.deepEqual(extractStaticClasses("lib-tab${i===0?' active':''}"), ['lib-tab']);
  assert.equal(scanButtons(s)[0].specialized, true);
});

test('navigation', () => {
  assert.match(buttonEdits('<button class="nav-btn" data-nav="Rooms">Rooms</button>')[0].after, /button link nav-btn/);
});
