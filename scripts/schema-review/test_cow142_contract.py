#!/usr/bin/env python3
"""COW-142 candidate constraints and isolated proposed-design proof (no production writes)."""
from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3
import unittest

from audit_reference_seeds import load_manifest, seed_connection

ROOT = Path(__file__).resolve().parents[2]
CATALOG = ROOT / "docs/generated/schema-coverage-20261202"
BLUEPRINT = ROOT / "docs/admin-blueprint/v2.9"

def connect(version):
    db = sqlite3.connect(":memory:")
    db.executescript((CATALOG / f"m4-owner-feedback-v{version}/target-schema.sql").read_text())
    db.execute("PRAGMA foreign_keys=ON")
    return db

class Contract(unittest.TestCase):
    def test_candidate_catalog_counts_and_integrity(self):
        for version, expected in [(10,(103,1053,223)),(11,(103,1054,224)),(12,(106,1099,228))]:
            with self.subTest(version=version), closing(connect(version)) as db:
                names = [r[0] for r in db.execute("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'")]
                columns = sum(len(db.execute("SELECT * FROM pragma_table_xinfo(?)",(n,)).fetchall()) for n in names)
                fks = sum(len({r[0] for r in db.execute("SELECT * FROM pragma_foreign_key_list(?)",(n,))}) for n in names)
                self.assertEqual((len(names),columns,fks), expected)
                self.assertEqual(db.execute("PRAGMA integrity_check").fetchall(),[("ok",)])
                self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(),[])
    def test_production_evidence_and_immutable_ledger(self):
        evidence = BLUEPRINT / "reports/schema-reference/2026-12-08T20-29-17-558Z-76175/evidence/deployed-schema.json"
        inventory = BLUEPRINT / "reports/migration-inventory/2026-12-08T20-29-20-235Z/migration-inventory.json"
        self.assertEqual(hashlib.sha256(evidence.read_bytes()).hexdigest(),"22a054c0dda075f2f08851c29fb7eacd1e9b9f9930f33ec9b034c8e8bf8d11b3")
        self.assertEqual(hashlib.sha256(inventory.read_bytes()).hexdigest(),"fbb3ef5b740ef31b07b828a683d1f24e790e2c884f7a8a754e2767d77b65c4e8")
        e = json.loads(evidence.read_text())
        baseline = json.loads(inventory.read_text())["live"]["migrations"]
        manifest = json.loads((ROOT/"migrations/manifest.json").read_text())["migrations"]
        self.assertEqual(e["schema"],"cow.admin-blueprint.deployed-schema.v3")
        self.assertEqual((e["counts"]["tables"],e["counts"]["columns"],e["counts"]["foreignKeys"]),(95,846,178))
        self.assertEqual(sum(c["generated"] for t in e["tables"].values() for c in t["columns"]),3)
        self.assertEqual([x["name"] for x in e["migrations"]],[x["file"] for x in manifest])
        self.assertEqual(manifest,[{k:m[k] for k in ("id","file","sha256")} for m in baseline])
        self.assertEqual([(m["name"],m["applied_at"]) for m in e["migrations"]],[(m["file"],m["appliedAt"]) for m in baseline])
        for m in baseline:
            self.assertEqual(hashlib.sha256((ROOT/"migrations"/m["file"]).read_bytes()).hexdigest(),m["sha256"])
    def test_v10_registry_is_exact_column_inventory(self):
        r=json.loads((BLUEPRINT/"registry.json").read_text())
        with closing(connect(10)) as db:
            for t,v in r["tables"].items():
                cols=[x[1] for x in db.execute("SELECT * FROM pragma_table_xinfo(?)",(t,))]
                self.assertEqual(set(cols),set(v["columns"]),t)
    def setUp(self):
        self.db=connect(12)
        seed_connection(self.db,load_manifest(),scope="global")
        self.db.row_factory=None
        for t in ("a","b"):
            self.db.execute("INSERT INTO tenants(id,slug,name) VALUES(?,?,?)",(t,t,t))
            self.db.execute("INSERT INTO locations(id,tenant_id,slug,name,time_zone) VALUES(?,?,?,?,?)",(t+"1",t,t,t,"America/New_York"))
            self.db.execute("INSERT INTO rates(id,tenant_id,location_id,name) VALUES(?,?,?,?)",(t+"r",t,t+"1","Rate"))
    def tearDown(self):
        self.db.close()
    def reject(self,sql,params=()):
        with self.assertRaises(sqlite3.IntegrityError): self.db.execute(sql,params)
    def test_system_seed_and_scope(self):
        db=self.db
        self.assertEqual(db.execute("SELECT is_global,count(*) FROM sys_app_settings GROUP BY is_global").fetchall(),[(0,4),(1,5)])
        self.assertEqual(db.execute("SELECT count(*) FROM sys_app_copy").fetchone()[0],19)
        self.assertEqual(db.execute("SELECT count(*),sum(enabled) FROM sys_urgency_triggers").fetchone(),(9,0))
        self.reject("INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global,value) VALUES('x','a','booking.member_rates','boolean',1,'true')")
        self.reject("INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global,value) VALUES('x','a','booking.configurable_rate_cards','boolean',1,'1')")
        db.execute("INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global,value) VALUES('x','a','booking.configurable_rate_cards','boolean',1,'true')")
        self.reject("INSERT INTO app_settings_locations(tenant_id,setting_id,location_id,value_type,value) VALUES('a','x','a1','boolean','false')")
    def test_policy_definition_and_assignment(self):
        db=self.db
        db.execute("INSERT INTO policies(id,tenant_id,type_id,name,slug) VALUES('p','a','rate','Policy','policy')")
        db.execute("INSERT INTO policy_assignments(id,tenant_id,policy_id,policy_type_id,rate_id) VALUES('pa','a','p','rate','ar')")
        self.reject("INSERT INTO policy_assignments(id,tenant_id,policy_id,policy_type_id,rate_id) VALUES('x','a','p','rate','br')")
        self.reject("INSERT INTO policy_assignments(id,tenant_id,policy_id,policy_type_id,location_id) VALUES('x','a','p','property','a1')")
        self.reject("INSERT INTO policy_assignments(id,tenant_id,policy_id,policy_type_id,rate_id,is_global) VALUES('x','a','p','rate','ar',1)")
        self.reject("INSERT INTO policy_assignments(id,tenant_id,policy_id,policy_type_id,rate_id,booking_start_date,booking_end_date) VALUES('x','a','p','rate','ar','2027-02-01','2027-01-01')")
    def test_media_identity_scope_and_artwork(self):
        db=self.db
        for t in ("a","b"):
            db.execute("INSERT INTO media_assets(id,tenant_id,kind) VALUES(?,?,?)",(t+"m",t,"image"))
            db.execute("INSERT INTO media_versions(id,tenant_id,media_asset_id,version) VALUES(?,?,?,1)",(t+"v",t,t+"m"))
        db.execute("UPDATE media_assets SET current_version_id='av' WHERE id='am'")
        self.reject("UPDATE media_assets SET current_version_id='bv' WHERE id='am'")
        self.reject("INSERT INTO media_placements(id,tenant_id,media_asset_id,location_id,placement_type) VALUES('x','a','am','b1','gallery')")
        self.reject("INSERT INTO media_placements(id,tenant_id,media_asset_id,placement_type) VALUES('x','a','am','gallery')")
        db.execute("INSERT INTO rate_cards(tenant_id,rate_id) VALUES('a','ar')")
        self.reject("INSERT INTO media_placements(id,tenant_id,media_asset_id,rate_card_id,placement_type) VALUES('x','a','am','ar','full_card')")
        db.execute("INSERT INTO media_placements(id,tenant_id,media_asset_id,location_id,placement_type) VALUES('p','a','am','a1','gallery')")
        self.assertEqual(db.execute("SELECT target_table,target_id FROM media_placements WHERE id='p'").fetchone(),("locations","a1"))
    def test_theme_existing_color_and_font_constraints(self):
        db=self.db
        self.reject("INSERT INTO ref_colors(tenant_id,code,name,hex_value) VALUES('a','color','Color','#aabbcc')")
        db.execute("INSERT INTO ref_colors(tenant_id,code,name,hex_value) VALUES('a','color','Color','#AABBCC')")
        self.reject("INSERT INTO ref_themes(tenant_id,code,name,button_color_code) VALUES('b','theme','Theme','color')")
        db.execute("INSERT INTO ref_fonts(tenant_id,code,name,css_family,file_path) VALUES('a','font','Font','serif','fonts/example.woff2')")
        self.reject("UPDATE ref_fonts SET fallback_font_code='unknown' WHERE code='font'")
    def test_revision_and_snapshot_scope(self):
        db=self.db
        for t in ("a","b"):
            db.execute("INSERT INTO content_items(id,tenant_id,location_id,kind,slug) VALUES(?,?,?,?,?)",(t+"c",t,t+"1","location","location"))
            db.execute("INSERT INTO content_revisions(id,content_item_id,revision,payload_json) VALUES(?,?,1,'{}')",(t+"v",t+"c"))
        self.reject("UPDATE content_items SET working_revision_id='bv' WHERE id='ac'")
        self.reject("UPDATE content_items SET status='published' WHERE id='ac'")
        db.execute("UPDATE content_items SET working_revision_id='av' WHERE id='ac'")
        self.assertIsNone(db.execute("SELECT current_revision_id FROM content_items WHERE id='ac'").fetchone()[0])
        self.reject("INSERT INTO snapshot_pointers(tenant_id,location_id,collection,current_version) VALUES('a','a1','rooms','missing')")
    def test_proposed_card_and_fill_contract_fixture(self):
        # Deliberately separate proof of relational design; NOT candidate DDL or migration.
        with closing(sqlite3.connect(":memory:")) as db:
            db.executescript("""
            PRAGMA foreign_keys=ON;
            CREATE TABLE card(tenant TEXT,id TEXT,name TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'draft',
                is_default_card INTEGER NOT NULL DEFAULT 0 CHECK(is_default_card IN (0,1)),
                CHECK(is_default_card=0 OR status='published'),PRIMARY KEY(tenant,id));
            CREATE UNIQUE INDEX one_default ON card(tenant) WHERE is_default_card=1;
            CREATE TABLE rate(tenant TEXT,id TEXT,card_id TEXT,PRIMARY KEY(tenant,id),
                FOREIGN KEY(tenant,card_id) REFERENCES card(tenant,id));
            CREATE TABLE placement(tenant TEXT,id TEXT,card_id TEXT NOT NULL,PRIMARY KEY(tenant,id),
                FOREIGN KEY(tenant,card_id) REFERENCES card(tenant,id));
            CREATE TABLE color(tenant TEXT,code TEXT,PRIMARY KEY(tenant,code));
            CREATE TABLE theme(tenant TEXT,code TEXT,fill TEXT,PRIMARY KEY(tenant,code),
                FOREIGN KEY(tenant,fill) REFERENCES color(tenant,code));
            INSERT INTO card VALUES('a','card','Card','published',1),('a','other','Other','published',0);
            INSERT INTO rate VALUES('a','r1','card'),('a','r2','card'),('a','r3',NULL);
            INSERT INTO placement VALUES('a','p','card');
            INSERT INTO color VALUES('a','blue');
            INSERT INTO theme VALUES('a','theme','blue'),('b','theme',NULL);
            """)
            for sql in ["INSERT INTO rate VALUES('b','r','card')","INSERT INTO placement VALUES('b','p','card')","UPDATE theme SET fill='blue' WHERE tenant='b'","DELETE FROM card WHERE id='card'","UPDATE card SET is_default_card=1 WHERE id='other'","UPDATE card SET status='archived' WHERE id='card'"]:
                with self.assertRaises(sqlite3.IntegrityError): db.execute(sql)
            db.execute("DELETE FROM rate WHERE id='r1'")
            self.assertEqual(db.execute("SELECT count(*) FROM card WHERE id='card'").fetchone()[0],1)
            self.assertEqual(db.execute("SELECT count(*) FROM rate WHERE card_id='card'").fetchone()[0],1)

if __name__ == "__main__":
    unittest.main(verbosity=2)
