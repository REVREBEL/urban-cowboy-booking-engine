# Retired migration history

The original 48 migrations and their checksum manifest are preserved here for historical verification. Production was deliberately rebaselined to the consolidated active migrations/0001_baseline.sql on 2026-12-27, before client launch. The next new migration is 0002. Do not apply archived files to the new baseline.

Production contains the REVREBEL template tenant and generic system defaults only. Local and staging D1 instances were not reset; their old migration ledgers must not be applied against the new active sequence without a separately authorized rebaseline.

To provision a tenant in production, run:

    node scripts/provision-tenant.mjs tenant-slug "Tenant Name"

The script copies reference and approved non-secret setting defaults, preserves existing tenant values on reruns, and does not copy client-specific records. Add the tenant's property/content data after provisioning.
