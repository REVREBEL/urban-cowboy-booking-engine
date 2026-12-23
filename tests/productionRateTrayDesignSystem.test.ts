import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("production rate actions render named slots through the shared Button", () => {
  const tray = read("components/rates/ProductionBasicRateTray.tsx");
  const replacement = read("components/rates/BasicRateComponents.tsx");
  const source = tray + "\n" + replacement;
  assert.match(source, /import \{ Button \} from ["']@\/components\/ui\/Button["']/);
  assert.match(tray, /type RateActionSlot =/);
  assert.match(tray, /data-slot=\{slot\}/);
  assert.match(tray, /<BasicRateCard/);
  assert.match(tray, /<BasicRateDetailPopup/);
  assert.match(replacement, /<BasicPolicyTimeline/);
  assert.match(source, /<Button\b/);
  assert.doesNotMatch(source, /<button\b/);
  for (const slot of ["change-room", "details", "select", "close-details", "browse-rooms"]) {
    assert.ok(source.includes(`slot="${slot}"`), `Missing shared-button rate action slot: ${slot}`);
  }
});

test("production rate roles resolve through the published semantic token and dimension contract", () => {
  const css = read("styles/RateCard.css");
  const production = css.slice(css.indexOf("/* ---------- Production rate selection"));
  assert.match(production, /--rc-ink: var\(--card-foreground, var\(--foreground\)\)/);
  assert.match(production, /--rc-paper: var\(--card, var\(--background\)\)/);
  assert.match(production, /--rc-free: var\(--muted-foreground, var\(--foreground\)\)/);
  assert.match(production, /--rc-kept: var\(--accent, var\(--primary\)\)/);
  assert.match(production, /--rc-locked: var\(--destructive, var\(--bandana-red\)\)/);
  assert.match(production, /--rc-card-radius: var\(--ap-card-radius/);
  assert.match(production, /--rc-card-padding: var\(--ap-card-padding/);
  assert.match(production, /--rc-card-border: var\(--ap-card-border-width/);
  assert.match(production, /background: var\(--rc-paper\); color: var\(--rc-ink\)/);
  assert.match(production, /border: var\(--rc-card-border\) solid var\(--border\); border-radius: var\(--rc-card-radius\)/);
  assert.match(production, /\.rc-production \.rc-action-primary/);
  assert.doesNotMatch(production, /var\(--paper\)|var\(--lake-forest(?:-fade)?\)/);
  assert.doesNotMatch(production, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(production, /\.rc-production \.rc-book/);
});
