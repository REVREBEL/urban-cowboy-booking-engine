#!/usr/bin/env python3
"""Audit system-owned reference records against the source-controlled seed manifest."""
import argparse
import json
import pathlib
import re
import sqlite3

DEFAULT_MANIFEST = pathlib.Path(__file__).resolve().parents[2] / 'seeds/reference-data-manifest.json'
ASSIGNMENT_EXCEPTIONS = {'ref_geo_rules', 'ref_geo_rule_regions'}


def qi(value):
    return '"' + value.replace('"', '""') + '"'


def load_manifest(path=DEFAULT_MANIFEST):
    return json.loads(pathlib.Path(path).read_text())


def audit_connection(db, manifest, strict=False):
    db.row_factory = sqlite3.Row
    issues = []
    pending = []
    deferred = []
    checked = 0
    expected_checks = 0
    matched = 0
    system_owned_counts = {}
    system_owned_records = []
    entries = {entry['table']: entry for entry in manifest['reference_tables']}
    exceptions = {entry['table']: entry['reason'] for entry in manifest.get('non_master_ref_prefix_exceptions', [])}
    tables = {row['name'] for row in db.execute("SELECT name FROM sqlite_schema WHERE type='table'")}
    actual_refs = {name for name in tables if name.startswith(('ref_', 'sys_'))}
    expected_refs = set(entries) | set(exceptions)

    def issue(code, table=None, detail='', severity='error'):
        issues.append({'code': code, 'table': table, 'detail': detail, 'severity': 'error' if strict and severity == 'warning' else severity})

    for table in sorted(expected_refs - tables):
        issue('missing_registered_table', table, 'Manifest or exception table is absent from the database.')
    for table in sorted(actual_refs - expected_refs):
        issue('unregistered_ref_table', table, 'Every ref_* or sys_* table must be registered or explicitly classified as a non-master assignment.')

    tenant_ids = [row[0] for row in db.execute('SELECT id FROM tenants ORDER BY id')] if 'tenants' in tables else []
    for table, entry in entries.items():
        if table not in tables:
            continue
        checked += 1
        cols = {row['name']: row for row in db.execute('PRAGMA table_xinfo(' + qi(table) + ')')}
        ddl_row = db.execute('SELECT sql FROM sqlite_schema WHERE type=? AND name=?', ('table', table)).fetchone()
        ddl = ddl_row['sql'] or ''
        flag = cols.get(manifest['ownership']['column'])
        system_table = table.startswith('sys_')
        owned_where = '' if system_table else ' WHERE is_system_owned=1'
        if system_table and (flag or 'tenant_id' in cols):
            issue('invalid_system_scope', table, 'sys_* tables must not have tenant_id or an ownership flag.')
        if not system_table and not flag:
            issue('missing_ownership_column', table, 'Required is_system_owned column is missing.')
            continue
        if not system_table and (flag['type'].upper() != 'INTEGER' or flag['notnull'] != 1 or str(flag['dflt_value']).strip("()'") != '0'):
            issue('invalid_ownership_column', table, 'is_system_owned must be INTEGER NOT NULL DEFAULT 0.')
        if not system_table and not re.search(r'CHECK\s*\(\s*is_system_owned\s+IN\s*\(\s*0\s*,\s*1\s*\)\s*\)', ddl, re.I):
            issue('missing_ownership_check', table, 'is_system_owned must be constrained to 0 or 1.')
        scope = entry['scope']
        if (scope == 'tenant') != ('tenant_id' in cols):
            issue('scope_mismatch', table, 'Manifest scope does not match presence of tenant_id.')
        invalid_keys = False
        for key in entry['key_columns']:
            if key not in cols:
                issue('missing_key_column', table, f'Manifest key column {key} is absent.')
                invalid_keys = True
        if invalid_keys: continue
        owned_rows = db.execute('SELECT ' + ','.join(qi(k) for k in entry['key_columns']) + ' FROM ' + qi(table) + owned_where).fetchall()
        system_owned_counts[table] = len(owned_rows)
        for owned in owned_rows:
            system_owned_records.append({'table': table, **{key: owned[key] for key in entry['key_columns']}})
        status = entry['seed_definition_status']
        records = entry.get('records', [])
        if status != 'complete':
            pending.append(table)
            detail = 'Required seed set is not yet defined.' if entry.get('seed_requirement') == 'required' else 'Seed requirement, visibility or exact records still need owner review.'
            issue('seed_definition_pending', table, detail, 'warning')
            if flag or system_table:
                stray = db.execute('SELECT COUNT(*) FROM ' + qi(table) + owned_where).fetchone()[0]
                if stray:
                    issue('unmanifested_system_owned_rows', table, f'{stray} system-owned rows exist but this table has no complete seed definition.', 'warning')
            continue
        if entry.get('seed_requirement') == 'required' and not records:
            issue('required_seed_set_empty', table, 'A required seed set must define at least one record.')
            continue
        if scope == 'tenant' and not tenant_ids:
            deferred.append({'table': table, 'record_count_per_tenant': len(records), 'reason': 'No tenant exists yet; tenant-scoped seeds are deferred until tenant creation.'})
            continue
        scopes = [(tenant_id,) for tenant_id in tenant_ids] if scope == 'tenant' else [()]
        allowed = set()
        for scope_values in scopes:
            for record in records:
                expected_checks += 1
                key_values = dict(zip(entry['key_columns'], scope_values))
                key_values.update({key: record[key] for key in entry['key_columns'] if key in record})
                if scope == 'tenant':
                    key_values['tenant_id'] = scope_values[0]
                key = tuple(key_values[k] for k in entry['key_columns'])
                allowed.add(key)
                where = ' AND '.join(qi(k) + ' IS ?' for k in entry['key_columns'])
                row = db.execute('SELECT * FROM ' + qi(table) + ' WHERE ' + where, key).fetchone()
                if row is None:
                    issue('missing_seed_record', table, f'Expected system-owned record {dict(zip(entry["key_columns"], key))} is missing.')
                    continue
                if not system_table and row['is_system_owned'] != manifest['ownership']['system_owned_value']:
                    issue('incorrect_ownership', table, f'Record {dict(zip(entry["key_columns"], key))} is not marked system-owned.')
                    continue
                differences = {field: {'expected': value, 'actual': row[field]} for field, value in record.items() if field not in entry['key_columns'] and row[field] != value}
                if differences:
                    issue('seed_value_drift', table, f'Record {dict(zip(entry["key_columns"], key))} differs from manifest: {differences}')
                else:
                    matched += 1
        if allowed or status == 'complete':
            actual_system = db.execute('SELECT ' + ','.join(qi(k) for k in entry['key_columns']) + ' FROM ' + qi(table) + owned_where).fetchall()
            for row in actual_system:
                actual_key = tuple(row[k] for k in entry['key_columns'])
                if actual_key not in allowed:
                    issue('unexpected_system_owned_record', table, f'Unlisted system-owned key {dict(zip(entry["key_columns"], actual_key))}.')

    report = {
        'status': 'fail' if any(item['severity'] == 'error' for item in issues) else ('pass_with_pending_review' if pending else 'pass'),
        'master_reference_tables_checked': checked,
        'master_reference_tables_registered': len(entries),
        'reference_prefix_exceptions': exceptions,
        'tenant_count': len(tenant_ids),
        'expected_record_checks': expected_checks,
        'matched_seed_records': matched,
        'system_owned_record_counts': system_owned_counts,
        'system_owned_records': system_owned_records,
        'pending_seed_definitions': pending,
        'deferred_tenant_seeds': deferred,
        'issues': issues,
    }
    report['ok'] = report['status'] != 'fail'
    return report


def seed_connection(db, manifest, scope='all', tenant_id=None):
    """Apply complete manifest records; never overwrite a tenant-owned key."""
    db.row_factory = sqlite3.Row
    ownership = manifest['ownership']
    inserted = updated = 0
    if scope not in ('all', 'global', 'tenant'):
        raise ValueError('scope must be all, global or tenant')
    if scope in ('all', 'tenant') and tenant_id:
        if not db.execute('SELECT 1 FROM tenants WHERE id=?', (tenant_id,)).fetchone():
            raise ValueError(f'Tenant {tenant_id!r} does not exist; create the tenant before tenant-scoped seeds.')
        tenant_ids = [tenant_id]
    elif scope in ('all', 'tenant'):
        tenant_ids = [row[0] for row in db.execute('SELECT id FROM tenants ORDER BY id')]
    else:
        tenant_ids = []

    db.execute('BEGIN IMMEDIATE')
    try:
        for entry in manifest['reference_tables']:
            if entry['seed_definition_status'] != 'complete' or not entry.get('records'):
                continue
            table_scope = entry['scope']
            if scope != 'all' and table_scope != scope:
                continue
            scopes = [(value,) for value in tenant_ids] if table_scope == 'tenant' else [()]
            if table_scope == 'tenant' and not scopes:
                continue
            cols = {row['name'] for row in db.execute('PRAGMA table_xinfo(' + qi(entry['table']) + ')')}
            system_table = entry['table'].startswith('sys_')
            if not system_table and ownership['column'] not in cols:
                raise ValueError(f'{entry["table"]} is missing {ownership["column"]}; apply the schema first.')
            for scope_values in scopes:
                for record in entry['records']:
                    values = dict(record)
                    if table_scope == 'tenant':
                        values['tenant_id'] = scope_values[0]
                    if not system_table:
                        values[ownership['column']] = ownership['system_owned_value']
                    key_columns = entry['key_columns']
                    key = tuple(values[k] for k in key_columns)
                    where = ' AND '.join(qi(k) + ' IS ?' for k in key_columns)
                    existing = db.execute('SELECT '+('1' if system_table else 'is_system_owned')+' FROM ' + qi(entry['table']) + ' WHERE ' + where, key).fetchone()
                    if existing and not system_table and existing['is_system_owned'] != ownership['system_owned_value']:
                        raise ValueError(f'{entry["table"]} key {key!r} already belongs to a tenant-owned record; refusing to overwrite it.')
                    if existing:
                        updates = [k for k in record if k not in key_columns]
                        if 'updated_at' in cols:
                            updates.append('updated_at')
                            values['updated_at'] = db.execute("SELECT datetime('now')").fetchone()[0]
                        if updates:
                            sql = 'UPDATE ' + qi(entry['table']) + ' SET ' + ','.join(qi(k) + '=?' for k in updates) + ' WHERE ' + where
                            db.execute(sql, tuple(values[k] for k in updates) + key)
                        updated += 1
                    else:
                        insert_cols = list(values)
                        sql = 'INSERT INTO ' + qi(entry['table']) + ' (' + ','.join(qi(k) for k in insert_cols) + ') VALUES (' + ','.join('?' for _ in insert_cols) + ')'
                        db.execute(sql, tuple(values[k] for k in insert_cols))
                        inserted += 1
        report = audit_connection(db, manifest)
        if not report['ok']:
            raise ValueError('Seed audit failed after applying manifest: ' + json.dumps(report['issues'], default=str))
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {'inserted': inserted, 'updated': updated, 'audit': audit_connection(db, manifest)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database', type=pathlib.Path)
    parser.add_argument('--manifest', type=pathlib.Path, default=DEFAULT_MANIFEST)
    parser.add_argument('--report', type=pathlib.Path)
    parser.add_argument('--strict', action='store_true', help='Treat incomplete seed definitions as errors.')
    args = parser.parse_args()
    db = sqlite3.connect(args.database.resolve().as_uri() + '?mode=ro', uri=True)
    report = audit_connection(db, load_manifest(args.manifest), strict=args.strict)
    db.close()
    rendered = json.dumps(report, indent=2)
    print(rendered)
    if args.report:
        args.report.write_text(rendered + '\n')
    raise SystemExit(0 if report['ok'] else 1)


if __name__ == '__main__':
    main()
