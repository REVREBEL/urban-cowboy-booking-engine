// COW-158: migration 0014 extras/upgrades merchandising integrity and rollback.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { listScopedAddOns, listScopedExtraAssignments } from "../worker/d1.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

function migratedDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of readdirSync(new URL("migrations/", root)).filter((name) => name.endsWith(".sql")).sort()) {
    db.exec(read(`migrations/${file}`));
  }
  db.exec(`
    INSERT INTO tenants (id, slug, name) VALUES ('urban-cowboy','urban-cowboy','Urban Cowboy');
    INSERT INTO locations (id, tenant_id, slug, name) VALUES ('catskills','urban-cowboy','catskills','Catskills');
    INSERT INTO media_assets (id, tenant_id, kind) VALUES ('media-1','urban-cowboy','image');
    INSERT INTO extras (id, tenant_id, name, icon_media_asset_id, quantity_cap, status, sort_order)
      VALUES ('extra-1','urban-cowboy','Truffles','media-1',2,'published',1),
             ('extra-2','urban-cowboy','Wine',NULL,999,'draft',2);
    INSERT INTO location_extras (tenant_id, location_id, extra_id)
      VALUES ('urban-cowboy','catskills','extra-1');
    INSERT INTO upgrades (id, tenant_id, location_id, media_asset_id, name, status)
      VALUES ('upgrade-1','urban-cowboy','catskills','media-1','Suite upgrade','published');
    INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status)
      VALUES ('ci-extra','urban-cowboy','catskills','add_on','truffles','published'),
             ('ci-upgrade','urban-cowboy','catskills','upgrade','suite','published');
    INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, extra_id)
      VALUES ('urban-cowboy','ci-extra','add_on','extra-1');
    INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, upgrade_id)
      VALUES ('urban-cowboy','ci-upgrade','upgrade','upgrade-1');
  `);
  return db;
}

function rejects(db: DatabaseSync, sql: string, pattern: RegExp) {
  assert.throws(() => db.exec(sql), pattern);
}

/** Minimal D1-shaped adapter over node:sqlite. */
function d1(db: DatabaseSync): D1Database {
  return {
    prepare(query: string) {
      let params: unknown[] = [];
      return {
        bind(...values: unknown[]) { params = values; return this; },
        async all() { return { results: db.prepare(query).all(...params) }; },
        async first() { return db.prepare(query).get(...params) ?? null; },
        async run() { return { success: true, meta: db.prepare(query).run(...params) }; },
      };
    },
  } as unknown as D1Database;
}

test("0014 keeps rows and child links while enforcing the merchandising constraints", () => {
  const db = migratedDb();
  try {
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM extras").get() as { n: number }).n, 2);
    assert.deepEqual(
      (db.prepare("SELECT extra_id FROM location_extras").all() as Array<{ extra_id: string }>).map((row) => row.extra_id),
      ["extra-1"],
    );
    assert.equal(
      (db.prepare("SELECT COUNT(*) AS n FROM editorial_entity_links").get() as { n: number }).n,
      2,
    );
    assert.ok(
      (db.prepare("PRAGMA table_info(location_extras)").all() as Array<{ name: string }>)
        .some((column) => column.name === "updated_at"),
    );

    rejects(db, "INSERT INTO extras (id,tenant_id,name,status) VALUES ('x','urban-cowboy','x','live')", /CHECK/);
    rejects(db, "INSERT INTO extras (id,tenant_id,name,quantity_cap) VALUES ('x','urban-cowboy','x',-1)", /CHECK/);
    // Fractional caps would fail the Zod contract on read, so SQL rejects them.
    rejects(db, "INSERT INTO extras (id,tenant_id,name,quantity_cap) VALUES ('x','urban-cowboy','x',2.5)", /CHECK/);
    rejects(db, "INSERT INTO extras (id,tenant_id,name,icon_media_asset_id) VALUES ('x','urban-cowboy','x','missing')", /FOREIGN KEY/);
    rejects(db, "INSERT INTO upgrades (id,tenant_id,name,status) VALUES ('x','urban-cowboy','x','live')", /CHECK/);
    rejects(db, "INSERT INTO upgrades (id,tenant_id,location_id,name) VALUES ('x','urban-cowboy','missing','x')", /FOREIGN KEY/);
    rejects(db, "INSERT INTO location_extras (tenant_id,location_id,extra_id) VALUES ('urban-cowboy','missing','extra-1')", /FOREIGN KEY/);
  } finally {
    db.close();
  }
});

test("property assignments scope the extras read and keep merchandising order", async () => {
  const db = migratedDb();
  try {
    db.exec(`
      INSERT INTO locations (id, tenant_id, slug, name) VALUES ('denver','urban-cowboy','denver','Denver');
      INSERT INTO extras (id, tenant_id, name, status, sort_order)
        VALUES ('extra-tenant','urban-cowboy','Tenant-wide', 'published', 0),
               ('extra-denver','urban-cowboy','Denver only', 'published', 3);
      INSERT INTO location_extras (tenant_id, location_id, extra_id)
        VALUES ('urban-cowboy','denver','extra-denver');
    `);
    const atCatskills = await listScopedAddOns(d1(db), { tenantId: "urban-cowboy", locationId: "catskills" });
    // Draft extra-2 is excluded; unassigned extra-tenant is visible everywhere;
    // extra-1 is assigned here; extra-denver is not.
    assert.deepEqual(atCatskills.map((row) => row.id), ["extra-tenant", "extra-1"]);

    const atDenver = await listScopedAddOns(d1(db), { tenantId: "urban-cowboy", locationId: "denver" });
    assert.deepEqual(atDenver.map((row) => row.id), ["extra-tenant", "extra-denver"]);

    const assignments = await listScopedExtraAssignments(d1(db), {
      tenantId: "urban-cowboy",
      locationId: "catskills",
    });
    assert.deepEqual(assignments.map((row) => row.extraId), ["extra-1"]);
  } finally {
    db.close();
  }
});

test("the 0014 rollback restores the pre-0014 shape without losing rows", () => {
  const db = migratedDb();
  try {
    db.exec(read("scripts/d1-rollback/0014_cow158_extras_upgrades_merchandising_down.sql"));
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM extras").get() as { n: number }).n, 2);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM location_extras").get() as { n: number }).n, 1);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM editorial_entity_links").get() as { n: number }).n, 2);
    assert.equal(
      (db.prepare("PRAGMA table_info(location_extras)").all() as Array<{ name: string }>)
        .some((column) => column.name === "updated_at"),
      false,
    );
    // Constraints are gone after the compensating rebuild.
    db.exec("INSERT INTO extras (id,tenant_id,name,status) VALUES ('legacy','urban-cowboy','Legacy','live')");
    assert.equal(
      (db.prepare("SELECT status FROM extras WHERE id='legacy'").get() as { status: string }).status,
      "live",
    );
    assert.equal((db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check, "ok");
  } finally {
    db.close();
  }
});
