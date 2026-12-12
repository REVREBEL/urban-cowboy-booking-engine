import Link from "next/link";
import {
  Sparkles,
  ArrowRight,
  ExternalLink,
} from "lucide-react";
import { BLUEPRINT_GROUPS, BLUEPRINT_PAGES } from "../../lib/blueprint-nav.ts";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "../../components/ui/card.tsx";
import { Button } from "../../components/ui/button.tsx";
import { getAdminRuntimeConfig } from "../../lib/env.ts";

export const dynamic = "force-dynamic";

export default function AdminHome() {
  const config = getAdminRuntimeConfig();
  const deliveredPages = BLUEPRINT_PAGES.filter((p) => p.isDelivered);

  return (
    <section className="flex flex-col gap-8">
      {/* Hero Welcome Banner */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
            <Sparkles className="h-3.5 w-3.5" />
            Admin Dashboard v2.9
          </span>
          <span className="rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground">
            shadcn/ui + Tailwind v4
          </span>
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          Urban Cowboy Admin Portal
        </h1>
        <p className="max-w-3xl text-sm text-muted-foreground leading-relaxed">
          Schema-driven management console covering all 8 blueprint groups and 30
          pages across the Urban Cowboy portfolio. Component primitives are powered
          by shadcn/ui and Radix UI in the isolated admin workspace, keeping the
          guest booking engine completely unaffected.
        </p>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Button asChild variant="default" size="sm">
            <Link href="/rooms">
              Open Rooms Editor
              <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/design-layout">Explore Design + Layout</Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <a href="/api/health" target="_blank" rel="noreferrer">
              Health Status
              <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
            </a>
          </Button>
        </div>
      </div>

      {/* Metric Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Blueprint Pages</CardDescription>
            <CardTitle className="text-2xl font-bold">30 Pages</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            100% classified in Master Blueprint v2.9 control matrix.
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Delivered Live Panels</CardDescription>
            <CardTitle className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {deliveredPages.length} Active
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Rooms, Hotspots, Amenities, Icons, Media, Rates, Policies, and more.
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Portfolio Scope</CardDescription>
            <CardTitle className="text-2xl font-bold">4 Properties</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Catskills, Nashville, The Dive Motel, and Denver.
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Runtime Engine</CardDescription>
            <CardTitle className="text-2xl font-bold">Cloudflare D1</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Next.js vinext app backed by Cloudflare Worker APIs.
          </CardContent>
        </Card>
      </div>

      {/* Blueprint Navigation Groups Grid */}
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            Blueprint Groups
          </h2>
          <p className="text-xs text-muted-foreground">
            Explore domain sections structured by the Master Blueprint specification
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {BLUEPRINT_GROUPS.map((group) => {
            const pageCount =
              group.pages.length +
              (group.subgroups?.reduce((sum, s) => sum + s.pages.length, 0) ?? 0);
            return (
              <Card
                key={group.id}
                className="flex flex-col justify-between transition-colors hover:border-primary/50"
              >
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {pageCount} {pageCount === 1 ? "Page" : "Pages"}
                    </span>
                  </div>
                  <CardTitle className="text-base font-semibold text-foreground mt-1">
                    {group.title}
                  </CardTitle>
                  <CardDescription className="text-xs line-clamp-2">
                    {group.description}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <ul className="space-y-1 text-xs">
                    {group.pages.slice(0, 3).map((page) => (
                      <li key={page.slug}>
                        <Link
                          href={page.path}
                          className="flex items-center justify-between text-muted-foreground hover:text-foreground hover:underline"
                        >
                          <span className="truncate">{page.label}</span>
                          {page.isDelivered && (
                            <span className="rounded bg-emerald-500/10 px-1 py-0.2 text-[9px] font-semibold text-emerald-600">
                              Live
                            </span>
                          )}
                        </Link>
                      </li>
                    ))}
                    {group.subgroups?.map((sub) => (
                      <li key={sub.title} className="text-muted-foreground/75 font-medium">
                        ↳ {sub.title} ({sub.pages.length})
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>

      {/* System Environment Footer Card */}
      <Card className="bg-muted/20">
        <CardHeader>
          <CardTitle className="text-sm font-semibold">
            System Runtime Configuration
          </CardTitle>
          <CardDescription className="text-xs">
            Admin API gateway bindings and deadline policies
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 text-xs">
            <div>
              <dt className="uppercase tracking-wide text-muted-foreground text-[10px]">
                Shared API origin
              </dt>
              <dd className="mt-1 font-mono break-all text-foreground">
                {config.apiBaseUrl || "same-origin (relative /api requests)"}
              </dd>
            </div>
            <div>
              <dt className="uppercase tracking-wide text-muted-foreground text-[10px]">
                API request deadline
              </dt>
              <dd className="mt-1 font-mono text-foreground">
                {config.requestTimeoutMs} ms
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>
    </section>
  );
}

