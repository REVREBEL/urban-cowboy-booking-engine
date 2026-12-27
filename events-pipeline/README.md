# Urban Cowboy Catskills — Automated Events Pipeline (`COW-213`)

Automated daily ingestion pipeline for **Urban Cowboy Lodge & Resort** (`37 Alpine Rd, Big Indian, NY 12410`), syncing upcoming on-property and local Catskills events into the monorepo's **Cloudflare D1** database (`ingested_events` table) via GitHub Actions.

## Architecture
- **Priority 1:** Urban Cowboy Instagram (`@urbancowboylodge`, `@ralphsbarandbowling`) via Instagram Graph API (`v21.0`) + `gemini-2.5-flash` structured extraction.
- **Priority 2:** The Upstate Vibe (`theupstatevibe.com`) via WordPress *The Events Calendar* REST API with `.ics` fallback.
- **Priority 3:** Visit Ulster County (`visitulstercountyny.com`) via Tribe REST API with `.ics` fallback.
- **Storage:** Writes to `ingested_events` (added in `migrations/0045_cow213_ingested_events.sql`), kept separate from the `COW-161` editorial `events` table. All upserts and cancel/duplicate reconciliations honor `is_locked = 0`.

## Quick Start

1. **Create virtual environment & install dependencies**
   ```bash
   cd events-pipeline
   python3 -m venv .venv && source .venv/bin/activate
   pip install -r requirements.txt
   ```

2. **Configure environment**
   ```bash
   cp .env.example .env
   # Populate Cloudflare D1, Gemini, and Instagram credentials
   ```

3. **Apply D1 Migration (from repo root)**
   ```bash
   npx wrangler d1 migrations apply urban-cowboy-content --remote
   # Or staging first:
   npx wrangler d1 migrations apply urban-cowboy-content-staging --env staging --remote
   ```

4. **Run offline unit tests**
   ```bash
   cd events-pipeline
   pytest -v tests/test_pipeline.py
   ```

5. **Run fetch -> QA gate -> D1 sync**
   ```bash
   cd events-pipeline
   python run_pipeline.py --fetch-only
   pytest -v tests/test_validation.py
   python run_pipeline.py --sync-only
   ```
