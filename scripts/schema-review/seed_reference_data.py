#!/usr/bin/env python3
"""Apply complete, version-controlled reference seeds to a local SQLite database."""
import argparse
import json
import pathlib
import sqlite3
from audit_reference_seeds import DEFAULT_MANIFEST, load_manifest, seed_connection


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database', type=pathlib.Path)
    parser.add_argument('--manifest', type=pathlib.Path, default=DEFAULT_MANIFEST)
    parser.add_argument('--scope', choices=('all', 'global', 'tenant'), default='all')
    parser.add_argument('--tenant-id', help='Limit tenant seeds to this existing tenant; otherwise seed every existing tenant.')
    parser.add_argument('--apply', action='store_true', help='Required to write changes; without it the script only prints the planned seed set.')
    args = parser.parse_args()
    if not args.database.is_file():
        parser.error(f'database does not exist: {args.database}')
    manifest = load_manifest(args.manifest)
    selected = [entry for entry in manifest['reference_tables'] if entry['seed_definition_status'] == 'complete' and entry.get('records') and (args.scope == 'all' or entry['scope'] == args.scope)]
    if not args.apply:
        print(json.dumps({'mode': 'dry_run', 'database': str(args.database), 'scope': args.scope, 'tenant_id': args.tenant_id, 'tables': [{'table': e['table'], 'scope': e['scope'], 'record_count': len(e['records'])} for e in selected]}, indent=2))
        return
    db = sqlite3.connect(args.database)
    db.execute('PRAGMA foreign_keys=ON')
    try:
        result = seed_connection(db, manifest, scope=args.scope, tenant_id=args.tenant_id)
    finally:
        db.close()
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
