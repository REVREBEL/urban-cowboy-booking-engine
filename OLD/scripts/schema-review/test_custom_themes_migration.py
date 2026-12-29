"""Replay the D1 migration chain and exercise custom theme structural invariants."""
import pathlib
import sqlite3
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
MIGRATION = "0033_add_sys_theme.sql"


def replay(existing=False):
    db = sqlite3.connect(":memory:")
    db.execute("PRAGMA foreign_keys=ON")
    for path in sorted((ROOT / "migrations").glob("*.sql")):
        if path.name < MIGRATION:
            db.executescript(path.read_text())
    db.commit()
    if existing:
        db.executemany("INSERT INTO tenants(id,slug,name) VALUES(?,?,?)",
                       [("a", "urban-cowboy", "Urban Cowboy"), ("b", "other", "Other")])
        db.commit()
    db.executescript((ROOT / "migrations" / MIGRATION).read_text())
    return db


class ThemeMigration(unittest.TestCase):
    def setUp(self):
        self.db = replay(existing=True)
        self.addCleanup(self.db.close)

    def check_rejected(self, sql, parameters=()):
        with self.assertRaises(sqlite3.DatabaseError):
            self.db.execute(sql, parameters)

    def current(self, tenant):
        return self.db.execute(
            "SELECT theme_id,version FROM effective_custom_themes WHERE tenant_id=?",
            (tenant,)).fetchone()

    def add_theme(self, tenant, theme):
        self.db.execute("INSERT INTO custom_themes(id,tenant_id,theme_key,name,created_by,updated_by) VALUES(?,?,?,?,?,?)",
                        (theme, tenant, theme, theme, "system", "system"))

    def revision(self, theme, version):
        self.db.execute("""INSERT INTO custom_theme_revisions
          (theme_id,version,light_tokens_json,dark_tokens_json,dimensions_json,actor)
          SELECT ?,?,light_tokens_json,dark_tokens_json,dimensions_json,'system'
          FROM custom_theme_revisions WHERE theme_id='theme_default' AND version=1""",
                        (theme, version))

    def test_fresh_database(self):
        with replay() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM tenants").fetchone(), (0,))
            db.execute("INSERT INTO tenants(id,slug,name) VALUES('new','new','New')")
            self.assertEqual(db.execute("SELECT theme_id,version FROM effective_custom_themes WHERE tenant_id='new'").fetchone(), ("theme_default", 1))
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
            self.assertEqual(db.execute("PRAGMA integrity_check").fetchone(), ("ok",))

    def test_default_and_hostname(self):
        self.assertEqual(self.current("a"), ("theme_default", 1))
        self.assertEqual(self.current("b"), ("theme_default", 1))
        self.assertEqual(self.db.execute("SELECT tenant_id FROM tenant_hostnames WHERE hostname='be-admin.urbancowboy.revrebel.io'").fetchone(), ("a",))
        for hostname in ("be-admin.urbancowboy.revrebel.io", "BE-ADMIN.URBANCOWBOY.REVREBEL.IO", "https://wrong.example", "bad..example"):
            self.check_rejected("INSERT INTO tenant_hostnames(hostname,tenant_id) VALUES(?,?)", (hostname, "b"))
        self.check_rejected("INSERT INTO tenant_hostnames(hostname,tenant_id) VALUES('unknown.example','missing')")
        self.db.execute("INSERT INTO tenant_hostnames(hostname,tenant_id) VALUES('other.example','a')")
        self.assertEqual(self.db.execute("SELECT count(*) FROM tenant_hostnames h JOIN effective_custom_themes e USING(tenant_id) WHERE e.theme_id='theme_default' AND h.tenant_id='a'").fetchone(), (2,))

    def test_one_theme_per_tenant_and_default(self):
        self.add_theme("a", "theme_a")
        self.check_rejected("INSERT INTO custom_themes(id,tenant_id,theme_key,name,created_by,updated_by) VALUES('duplicate','a','extra','Extra','system','system')")
        self.check_rejected("INSERT INTO custom_themes(id,theme_key,name,created_by,updated_by) VALUES('duplicate','default','Default','system','system')")
        self.check_rejected("INSERT INTO custom_themes(id,theme_key,name,created_by,updated_by) VALUES('wrong','custom','Custom','system','system')")

    def test_publish_and_rollback_isolated(self):
        self.add_theme("a", "theme_a")
        self.add_theme("b", "theme_b")
        self.revision("theme_a", 1)
        self.db.execute("UPDATE custom_themes SET draft_version=1 WHERE id='theme_a'")
        self.assertEqual(self.current("a"), ("theme_default", 1))
        self.check_rejected("UPDATE custom_themes SET published_version=1,published_at=datetime('now') WHERE id='theme_b'")
        self.check_rejected("UPDATE custom_themes SET published_version=1,draft_version=NULL WHERE id='theme_a'")
        self.db.execute("UPDATE custom_themes SET published_version=1,draft_version=NULL,published_at=datetime('now') WHERE id='theme_a'")
        self.assertEqual(self.current("a"), ("theme_a", 1))
        self.assertEqual(self.current("b"), ("theme_default", 1))
        self.revision("theme_a", 2)
        self.db.execute("UPDATE custom_themes SET draft_version=2 WHERE id='theme_a'")
        self.assertEqual(self.current("a"), ("theme_a", 1))
        self.db.execute("UPDATE custom_themes SET published_version=2,draft_version=NULL,published_at=datetime('now') WHERE id='theme_a'")
        self.db.execute("""INSERT INTO custom_theme_revisions
          (theme_id,version,light_tokens_json,dark_tokens_json,dimensions_json,actor,note)
          SELECT theme_id,3,light_tokens_json,dark_tokens_json,dimensions_json,'system','Rollback to version 1'
          FROM custom_theme_revisions WHERE theme_id='theme_a' AND version=1""")
        self.db.execute("UPDATE custom_themes SET published_version=3,published_at=datetime('now') WHERE id='theme_a'")
        self.assertEqual(self.current("a"), ("theme_a", 3))
        self.assertEqual(self.db.execute("SELECT count(*) FROM custom_theme_revisions WHERE theme_id='theme_a'").fetchone(), (3,))
        self.check_rejected("DELETE FROM custom_themes WHERE id='theme_a'")
        self.check_rejected("DELETE FROM custom_theme_revisions WHERE theme_id='theme_a' AND version=3")
        self.check_rejected("UPDATE custom_themes SET draft_version=2 WHERE id='theme_a'")
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_revision_domains(self):
        for version, payload in [(1, "{}"), (0, "{}"), (-1, "{}"), (1.5, "{}"), (2, "[]"), (2, "null"), (2, "bad")]:
            self.check_rejected("""INSERT INTO custom_theme_revisions
              (theme_id,version,light_tokens_json,dark_tokens_json,dimensions_json,actor)
              VALUES('theme_default',?,?, '{}','{}','system')""", (version, payload))

    def test_schema_metadata(self):
        for table in ("custom_themes","custom_theme_revisions","tenant_hostnames"):
            fields = {row[1] for row in self.db.execute("PRAGMA table_info("+table+")")}
            for tenant in ("a","b"):
                registered = {row[0] for row in self.db.execute("SELECT field_name FROM schema_fields WHERE tenant_id=? AND table_name=?", (tenant,table))}
                self.assertEqual(fields,registered)

if __name__ == "__main__":
    unittest.main(verbosity=2)
