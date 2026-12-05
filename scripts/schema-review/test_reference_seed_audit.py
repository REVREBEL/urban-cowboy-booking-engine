#!/usr/bin/env python3
"""Regression tests for reference ownership, tenant seeding and seed auditing."""
import importlib.util
import json
import pathlib
import re
import sqlite3
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
SCHEMA = ROOT / 'docs/generated/schema-coverage-20261202/m4-owner-feedback-v3/target-schema.sql'
MANIFEST = ROOT / 'seeds/reference-data-manifest-v1.json'
SPEC = importlib.util.spec_from_file_location('audit_reference_seeds', ROOT / 'scripts/schema-review/audit_reference_seeds.py')
AUDIT = importlib.util.module_from_spec(SPEC)
import sys
sys.modules[SPEC.name] = AUDIT
SPEC.loader.exec_module(AUDIT)


class ReferenceSeedAuditTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.schema_sql = SCHEMA.read_text()
        cls.manifest = json.loads(MANIFEST.read_text())

    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.row_factory = sqlite3.Row
        self.db.executescript(self.schema_sql)
        self.db.execute('PRAGMA foreign_keys=ON')
        AUDIT.seed_connection(self.db, self.manifest, scope='global')

    def tearDown(self):
        self.db.close()

    def add_tenant(self, tenant_id='tenant-a'):
        self.db.execute('INSERT INTO tenants(id,slug,name) VALUES(?,?,?)', (tenant_id, tenant_id, tenant_id))
        self.db.commit()

    def test_all_master_reference_tables_have_boolean_ownership(self):
        for entry in self.manifest['reference_tables']:
            table = entry['table']
            cols = {row['name']: row for row in self.db.execute('PRAGMA table_xinfo("' + table + '")')}
            flag = cols['is_system_owned']
            self.assertEqual(flag['type'].upper(), 'INTEGER', table)
            self.assertEqual(flag['notnull'], 1, table)
            self.assertEqual(str(flag['dflt_value']).strip("()'"), '0', table)
            ddl = self.db.execute('SELECT sql FROM sqlite_schema WHERE name=?', (table,)).fetchone()[0]
            self.assertRegex(ddl, re.compile(r'CHECK\s*\(\s*is_system_owned\s+IN\s*\(\s*0\s*,\s*1\s*\)\s*\)', re.I), table)
        for exception in self.manifest['non_master_ref_prefix_exceptions']:
            cols = {row['name'] for row in self.db.execute('PRAGMA table_xinfo("' + exception['table'] + '")')}
            self.assertNotIn('is_system_owned', cols)

    def test_tenant_seeds_are_deferred_until_tenant_exists(self):
        report = AUDIT.audit_connection(self.db, self.manifest)
        self.assertTrue(report['ok'])
        self.assertEqual(report['expected_record_checks'], 15)
        self.assertEqual(report['matched_seed_records'], 15)
        self.assertEqual(report['deferred_tenant_seeds'][0]['table'], 'ref_policy_types')
        self.assertEqual(report['deferred_tenant_seeds'][0]['record_count_per_tenant'], 3)

    def test_policy_types_seed_after_tenant_and_is_idempotent(self):
        self.add_tenant()
        first = AUDIT.seed_connection(self.db, self.manifest, scope='tenant', tenant_id='tenant-a')
        self.assertEqual(first['inserted'], 3)
        self.assertEqual(first['updated'], 0)
        self.assertEqual(first['audit']['matched_seed_records'], 18)
        second = AUDIT.seed_connection(self.db, self.manifest, scope='tenant', tenant_id='tenant-a')
        self.assertEqual(second['inserted'], 0)
        self.assertEqual(second['updated'], 3)
        rows = self.db.execute('SELECT code,name,is_system_owned FROM ref_policy_types WHERE tenant_id=? ORDER BY sort_order', ('tenant-a',)).fetchall()
        self.assertEqual([tuple(row) for row in rows], [('property','Property',1),('room_type','Room Type',1),('rate','Rate',1)])

    def test_global_seeds_initialize_without_a_tenant(self):
        global_records = sum(len(item['records']) for item in self.manifest['reference_tables'] if item['scope'] == 'global' and item['seed_definition_status'] == 'complete')
        result = AUDIT.seed_connection(self.db, self.manifest, scope='global')
        self.assertEqual(result['inserted'], 0)
        self.assertEqual(result['updated'], global_records)
        self.assertEqual(result['audit']['matched_seed_records'], global_records)
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM ref_overlay_positions WHERE is_system_owned=1').fetchone()[0], 3)
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM ref_geo_regions WHERE is_system_owned=1').fetchone()[0], 5)
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM ref_time_units WHERE is_system_owned=1').fetchone()[0], 2)

    def test_missing_required_policy_records_are_reported(self):
        self.add_tenant()
        report = AUDIT.audit_connection(self.db, self.manifest)
        missing = [issue for issue in report['issues'] if issue['code'] == 'missing_seed_record']
        self.assertEqual(len(missing), 3)
        self.assertFalse(report['ok'])

    def test_seed_value_drift_is_reported(self):
        self.add_tenant()
        AUDIT.seed_connection(self.db, self.manifest, scope='tenant', tenant_id='tenant-a')
        self.db.execute("UPDATE ref_policy_types SET name='Property Scope' WHERE tenant_id='tenant-a' AND code='property'")
        report = AUDIT.audit_connection(self.db, self.manifest)
        self.assertTrue(any(issue['code'] == 'seed_value_drift' for issue in report['issues']))

    def test_seed_runner_refuses_to_overwrite_tenant_owned_key(self):
        self.add_tenant()
        self.db.execute("INSERT INTO ref_policy_types(tenant_id,code,name,description,sort_order,active,is_system_owned) VALUES('tenant-a','property','Custom',NULL,10,1,0)")
        self.db.commit()
        with self.assertRaisesRegex(ValueError, 'tenant-owned'):
            AUDIT.seed_connection(self.db, self.manifest, scope='tenant', tenant_id='tenant-a')
        self.assertEqual(tuple(self.db.execute("SELECT name,is_system_owned FROM ref_policy_types WHERE tenant_id='tenant-a' AND code='property'").fetchone()), ('Custom', 0))

    def test_invalid_boolean_is_rejected_by_schema(self):
        self.add_tenant()
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO ref_policy_types(tenant_id,code,name,sort_order,is_system_owned) VALUES('tenant-a','property','Property',10,2)")

    def test_unmanifested_system_owned_rows_are_reported_for_pending_tables(self):
        self.add_tenant()
        self.db.execute("INSERT INTO ref_review_sources(tenant_id,code,name,sort_order,is_system_owned) VALUES('tenant-a','custom-source','Custom',10,1)")
        report = AUDIT.audit_connection(self.db, self.manifest)
        self.assertTrue(any(issue['code'] == 'unmanifested_system_owned_rows' and issue['table'] == 'ref_review_sources' for issue in report['issues']))
        strict = AUDIT.audit_connection(self.db, self.manifest, strict=True)
        self.assertFalse(strict['ok'])

    def test_manifest_has_explicit_assignment_exceptions(self):
        report = AUDIT.audit_connection(self.db, self.manifest)
        self.assertEqual(set(report['reference_prefix_exceptions']), {'ref_geo_rules','ref_geo_rule_regions'})
        self.assertFalse(any(issue['code'] == 'unregistered_ref_table' for issue in report['issues']))

    def test_unregistered_ref_prefix_table_is_detected(self):
        self.db.execute('CREATE TABLE ref_untracked (code TEXT PRIMARY KEY)')
        report = AUDIT.audit_connection(self.db, self.manifest)
        self.assertTrue(any(issue['code'] == 'unregistered_ref_table' and issue['table'] == 'ref_untracked' for issue in report['issues']))

    def test_unexpected_system_owned_global_record_is_detected(self):
        self.db.execute("INSERT INTO ref_overlay_positions(code,name,sort_order,is_system_owned) VALUES('center','Center',40,1)")
        report = AUDIT.audit_connection(self.db, self.manifest)
        self.assertTrue(any(issue['code'] == 'unexpected_system_owned_record' and issue['table'] == 'ref_overlay_positions' for issue in report['issues']))

    def test_expected_record_cannot_be_reclassified_as_non_system_owned(self):
        self.db.execute("UPDATE ref_overlay_positions SET is_system_owned=0 WHERE code='normal'")
        report = AUDIT.audit_connection(self.db, self.manifest)
        self.assertTrue(any(issue['code'] == 'incorrect_ownership' and issue['table'] == 'ref_overlay_positions' for issue in report['issues']))

    def test_seed_runner_requires_existing_tenant(self):
        with self.assertRaisesRegex(ValueError, 'does not exist'):
            AUDIT.seed_connection(self.db, self.manifest, scope='tenant', tenant_id='missing-tenant')

    def test_strict_mode_rejects_pending_seed_definitions(self):
        report = AUDIT.audit_connection(self.db, self.manifest, strict=True)
        self.assertFalse(report['ok'])
        self.assertTrue(any(issue['code'] == 'seed_definition_pending' for issue in report['issues']))


if __name__ == '__main__':
    unittest.main(verbosity=2)
