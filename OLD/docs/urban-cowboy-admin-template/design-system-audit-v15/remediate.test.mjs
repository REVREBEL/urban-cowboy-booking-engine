import test from 'node:test';
import assert from 'node:assert/strict';
import {plan, apply} from './remediate.mjs';
import {readFileSync} from 'node:fs';
const config = JSON.parse(readFileSync(new URL('./design-system.rules.json', import.meta.url))).remediation;
const edits = s => plan(s, 'fixture.html', config);
test('explicit corrections and idempotence', () => {
  const s = '<style>.admin-field{gap:8px}.button{border:1px solid black}.admin-field input{border-radius:var(--field-radius, 8px)}</style><button>Cancel</button>';
  const e = edits(s);
  assert.deepEqual(e.map(x => x.rule), ['DS-003','DS-008','DS-009','DS-005']);
  const out = apply(s,e);
  assert.match(out,/class="button outline"/);
  assert.match(out,/var\(--ap-input-radius, 8px\)/);
  assert.deepEqual(edits(out),[]);
});
test('unknown buttons and valid variants unchanged', () => {
  const s = '<button>Unknown action</button><button class="button secondary">Cancel</button>';
  assert.deepEqual(edits(s),[]);
});
test('guide borders and commented markup unchanged', () => {
  const s = '<style>.admin-card{border:1px dotted #aaa}</style><!-- <button>Cancel</button> -->';
  assert.deepEqual(edits(s),[]);
});
test('stale and overlapping edits rejected', () => {
  assert.throws(()=>apply('abc',[{offset:0,before:'z',after:'x'}]),/stale/);
  assert.throws(()=>apply('abc',[{offset:0,before:'ab',after:'x'},{offset:1,before:'bc',after:'y'}]),/Overlapping/);
});
