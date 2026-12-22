# SVG Icon Import and Review

Bulk import existing SVG artwork into the Urban Cowboy Icon Registry through the local admin API or direct remote D1 API. Run all commands from the repository root. The workflow is local first, staging second, production only after explicit approval.

## Prerequisites

- Node.js with native TypeScript stripping and `Object.groupBy` support (Node 26 used locally).
- Install repository dependencies with `pnpm install`.
- Start the local admin and Worker using `pnpm dev:admin`.
- Apply pending local migrations using `pnpm d1:migrate:local`.
- Local admin API must be reachable at `http://127.0.0.1:3001`.

## Source artwork and categories

The importer recursively scans `public/assets/icons/` and includes only `amenities`, `badges`, `buildings`, `detailed`, and `icons-simple`. Root-level SVGs, `ui`, `social`, and `badges/eligibility/` are excluded. Original artwork is not modified.

Categories are validated against the live `sys_content_categories` taxonomy:

| Code | Name | Typical artwork |
| --- | --- | --- |
| `property` | Property | Pool, sauna, trails, shared facilities |
| `rooms` | Rooms | Beds, furnishings, room amenities |
| `outlet` | Outlet | Restaurants, bars, bowling |
| `location` | Location | Building illustrations |
| `policy` | Policy | All artwork under `badges/policy/` |
| `other` | Other | Rate badges and uncategorized assets |

All artwork under `badges/features/` maps to `rooms`, regardless of filename. All artwork under `badges/policy/` maps to `policy`. Other classification is inferred from paths and filenames. Review the manifest and adjust `category` where appropriate. The API stores both the canonical category ID and its matching code. New imports are global icons with no explicit location assignments.

## 1. Generate a manifest and dry run

```sh
node scripts/import-svg-icons.mjs --env local
```

This generates `svg-icon-import-manifest.json` and `svg-icon-import-local-report.json`. No registry records are written without `--apply`. The manifest includes source path, name, slug, category, source and optimized SHA-256 hashes, original and optimized sizes, and rejection reason. Existing manifests are not regenerated when `--manifest` is supplied. Source and optimized hashes must match the current artwork.

## 2. Apply locally

```sh
node scripts/import-svg-icons.mjs --env local \
  --manifest svg-icon-import-manifest.json --apply
```

To allow replacement of existing matching slugs, explicitly add `--replace`. Run without `--apply` first to preview replacements. Replacement preserves registry IDs, links, and scope; approved review replacements can also update the category. Exact and normalized duplicate artwork is skipped. Similar names are held for review unless explicitly approved.

## 3. Review flagged icons

After each local import, regenerate the review page from the latest report:

```sh
node scripts/review-svg-icons.mjs
open svg-icon-review.html
```

The page displays incoming artwork and existing candidate matches, with a category selector. For each entry select Import as new, Replace a selected existing icon, or Skip. The export button becomes available after every entry has a decision. Export `svg-icon-approved-manifest.json` (normally saved in Downloads). The page is a local static HTML file; decisions are not written to the database until the importer runs. Regenerating or reloading the page discards unsaved selections.

```sh
node scripts/import-svg-icons.mjs --env local \
  --manifest ~/Downloads/svg-icon-approved-manifest.json --replace
node scripts/import-svg-icons.mjs --env local \
  --manifest ~/Downloads/svg-icon-approved-manifest.json --replace --apply
```

The approved manifest contains only new and replacement decisions; skipped entries are omitted. Explicit replacements use the selected target ID and expected SVG hash, so a changed target is rejected. New decisions authorize similar names only, not duplicate artwork. The review generator currently reads the default local report and full manifest, not a custom report path or remote environment.

## 4. Interpret results

| Status | Meaning |
| --- | --- |
| `ready` | New icon eligible for import in a dry run |
| `replace_ready` | Replacement eligible in a dry run |
| `imported` | New icon created |
| `replaced` | Existing icon updated |
| `review` | Similar-name matches need a decision |
| `skipped` | Duplicate artwork or unchanged replacement |
| `rejected` | Invalid SVG or exceeds the API size limit |
| `conflict` | Existing slug without replacement authorization |
| `error` | API or processing failure; inspect the report reason |

The report is overwritten on each run unless `--report` specifies another filename. Preserve reports needed for later review. Errors cause a nonzero exit code; review, rejection and conflict statuses do not.

## SVG validation and optimization

The importer validates the original SVG, optimizes accepted input using SVGO multipass with three-decimal numeric precision, preserves viewBox and IDs, removes root dimensions, and validates the optimized result again. If optimized output fails validation, the initial sanitized SVG is used. Unsafe or unsupported input is rejected before optimization. The API currently limits SVG content to 100,000 characters.

The current source inventory contains 146 eligible files; a previous run identified 40 oversized and 9 invalid files. These counts can change as artwork changes. Inspect the report for exact filenames and reasons:

```sh
node -e 'console.table(require("./svg-icon-import-local-report.json").filter(x=>x.status==="rejected"||x.status==="error"||x.status==="conflict"))'
```

## 5. Staging and production

The configured targets are:

| Environment | Base URL |
| --- | --- |
| local | `http://127.0.0.1:3001` |
| staging | `urban-cowboy-content-staging` (D1) |
| production | `urban-cowboy-content` (D1) |

Remote imports require a manifest and the existing project .env with CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (D1 read/write permission). No Access cookie or service token is required. SVG content is stored in D1, not R2. Remote imports create new icons only; replacement remains available through the local/Admin workflow because published snapshots must be refreshed.

```sh
node scripts/import-svg-icons.mjs --env staging --manifest svg-icon-import-manifest.json
node scripts/import-svg-icons.mjs --env staging --manifest svg-icon-import-manifest.json --apply
```

Review staging results and rendering before production. After explicit production approval:

```sh
node scripts/import-svg-icons.mjs --env production --manifest svg-icon-import-manifest.json
node scripts/import-svg-icons.mjs --env production --manifest svg-icon-import-manifest.json --apply --confirm-production
```

Use environment-specific review decisions: registry IDs and hashes from local may not match staging or production. The full source manifest is portable, but replacement approval manifests are target-specific. Remote review page generation is not currently implemented.

## Command options

| Option | Purpose |
| --- | --- |
| `--env local\|staging\|production` | Select target (default local) |
| `--manifest PATH` | Read a source or approved manifest |
| `--apply` | Enable registry writes |
| `--replace` | Authorize matching-slug or approved target replacements |
| `--allow-similar` | Globally authorize similar-name imports; exact duplicates remain blocked |
| `--report PATH` | Override the default environment-specific report filename |
| `--confirm-production` | Required for production writes |

## Local reset

For an intentionally disposable local registry, SQLite uses `DELETE FROM icons;`, not `TRUNCATE`. This removes all icon records, including manually created icons. Foreign-key dependencies may prevent deletion or require unlinking first. Never use this reset as part of normal staging or production imports. Regenerate the manifest and rerun the local import after a reset.

## Files

- `scripts/import-svg-icons.mjs` — inventory, optimization, validation, API import and replacement.
- `scripts/review-svg-icons.mjs` — local visual review generator.
- `svg-icon-import-manifest.json` — source manifest.
- `svg-icon-import-<env>-report.json` — latest import results.
- `svg-icon-review.html` — generated local review page.
- `svg-icon-approved-manifest.json` — exported review decisions.
