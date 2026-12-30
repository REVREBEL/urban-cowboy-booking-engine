---
name: nextjs
description: Version-aware Next.js engineering router for App Router, React Server Components, data fetching, caching, authentication, SEO, code review, Next Forge and application templates. Use for building, debugging, migrating or reviewing Next.js projects.
---
# Next.js master router

## Version gate
Inspect package.json, lockfile, next.config.*, router type and installed dependencies before choosing recipes. For 13–14 use source-era App Router guidance; for 15 verify async request APIs and changed caching defaults; for 16+ verify proxy conventions and whether Cache Components are enabled. Never silently upgrade or downgrade. Check version-specific official documentation when compatibility is uncertain. Treat code snippets as examples rather than production-ready replacements. Respect project conventions and authorization boundaries. Do not expose secrets, cache private responses across users, or assume frontend checks enforce access control.

## Selective routing
Load only the guide(s) relevant to the request. All guide-relative assets and references are resolved from that guide's directory. For review use the code review guide plus relevant implementation guides. For caching choose data fetching or Cache Components based on configuration, not keyword alone. General framework and App Router guides are complementary, not sequential requirements.

| Task | Guide |
|---|---|
| General framework, routing, rendering and deployment | [nextjs-framework](guides/nextjs-framework/GUIDE.md) |
| App Router foundations and Pages Router migration | [nextjs-app-router-fundamentals](guides/nextjs-app-router-fundamentals/GUIDE.md) |
| App Router implementation recipes | [nextjs-app-router-patterns](guides/nextjs-app-router-patterns/GUIDE.md) |
| File conventions, RSC boundaries, async APIs and optimization | [nextjs-best-practices](guides/nextjs-best-practices/GUIDE.md) |
| Server/client fetching, ISR, loading and errors | [nextjs-data-fetching](guides/nextjs-data-fetching/GUIDE.md) |
| Next.js 16+ Cache Components, tags and invalidation | [nextjs-cache-architecture](guides/nextjs-cache-architecture/GUIDE.md) |
| Review changes and identify actionable findings | [nextjs-code-review](guides/nextjs-code-review/GUIDE.md) |
| React/Next.js development and TypeScript conventions | [react-nextjs-development](guides/react-nextjs-development/GUIDE.md) |
| Crawlability, canonical URLs, indexing and sitemaps | [nextjs-seo-indexing](guides/nextjs-seo-indexing/GUIDE.md) |
| Auth.js v5 / Next.js 15 example | [nextjs-authjs](guides/nextjs-authjs/GUIDE.md) |
| Clerk authentication starter (not HTTP Basic Auth) | [nextjs-clerk-auth](guides/nextjs-clerk-auth/GUIDE.md) |
| Next Forge SaaS template and integrations | [next-forge](guides/next-forge/GUIDE.md) |

## Project templates

- [nextjs-static](templates/nextjs-static/TEMPLATE.md) — historical Next.js 14 blueprint.
- [nextjs-fullstack](templates/nextjs-fullstack/TEMPLATE.md) — historical Next.js 14 blueprint.
- [nextjs-saas](templates/nextjs-saas/TEMPLATE.md) — historical Next.js 14 blueprint.

For general monorepo task orchestration use the separate Turborepo skill if installed; Next Forge remains here. Validate builds, types, tests, accessibility and security as applicable; report only checks actually performed.
