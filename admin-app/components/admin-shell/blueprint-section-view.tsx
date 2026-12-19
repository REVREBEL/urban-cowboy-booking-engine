"use client";

import * as React from "react";
import Link from "next/link";
import {
  Database,
  ExternalLink,
  Eye,
  FileCode,
  Tag,
  ShieldAlert,
  Info,
  LayoutGrid,
  Palette,
} from "lucide-react";
import { PageStack } from "./page-layout.tsx";
import type { BlueprintPage } from "../../lib/blueprint-nav.ts";
import { useRateCardsFlag } from "../../lib/use-engine-options.ts";
import { getNavIcon } from "./icons.tsx";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../ui/tabs.tsx";
import { RateCardsPanel } from "../rate-cards/RateCardsPanel.tsx";
import {
  OutletsAdminPanel,
  LocalInsightsAdminPanel,
} from "../outlets-events/OutletsEventsInsightsPanels.tsx";
import { BookingRecoveryAdminPanel } from "../recovery/BookingRecoveryAdminPanel.tsx";
import { AuditLogPanel } from "../audit-sync/AuditLogPanel.tsx";
import { DataSyncPanel } from "../audit-sync/DataSyncPanel.tsx";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "../ui/card.tsx";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { ResponsiveCollection } from "../ui/responsive-collection.tsx";
import { BottomActionBar } from "../ui/bottom-action-bar.tsx";
import { getSectionTable } from "../../lib/schema-registry.ts";
import { TableDefinitionHeader } from "../ui/schema-help.tsx";

interface SpecRecord {
  id: string;
  name: string;
  subtitle: string;
  status: "active" | "draft" | "archived";
  updatedAt: string;
  schemaClassification: string;
}

export function BlueprintSectionView({ page }: { page: BlueprintPage }) {
  // COW-146 review: the flag hook runs unconditionally before any early
  // return, keeping the guard below rules-of-hooks safe.
  const { rateCardsEnabled } = useRateCardsFlag();
  const Icon = getNavIcon(page.iconName);
  const [activeTab, setActiveTab] = React.useState("overview");
  const [isDialogOpen, setIsDialogOpen] = React.useState(false);
  const [selectedRecord, setSelectedRecord] = React.useState<SpecRecord | null>(null);

  // Status message with timer cancellation
  const [statusMessage, setStatusMessage] = React.useState<string | undefined>(undefined);
  const statusTimerRef = React.useRef<NodeJS.Timeout | null>(null);

  const setTimedStatus = React.useCallback((message: string) => {
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
    }
    setStatusMessage(message);
    statusTimerRef.current = setTimeout(() => {
      setStatusMessage(undefined);
      statusTimerRef.current = null;
    }, 3000);
  }, []);

  React.useEffect(() => {
    return () => {
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  // Contextual blueprint specification items (read-only reference models)
  const specRecords: SpecRecord[] = React.useMemo(() => {
    return [
      {
        id: `${page.slug}-spec-1`,
        name: `${page.label} Standard Model`,
        subtitle: `Baseline contract schema for ${page.label}`,
        status: "active",
        updatedAt: "v2.9 Schema Baseline",
        schemaClassification: page.classification,
      },
      {
        id: `${page.slug}-spec-2`,
        name: `${page.label} Portfolio Rule Set`,
        subtitle: `Property-scoped inheritance definitions`,
        status: "active",
        updatedAt: "Inherited Scope",
        schemaClassification: page.classification,
      },
      {
        id: `${page.slug}-spec-3`,
        name: `${page.label} Work Order Target`,
        subtitle: `Planned mutations tracked in ${page.issue}`,
        status: "draft",
        updatedAt: `Scheduled: ${page.issue}`,
        schemaClassification: page.classification,
      },
    ];
  }, [page]);

  const handleInspect = (record: SpecRecord) => {
    setSelectedRecord(record);
    setIsDialogOpen(true);
  };

  const isRateCardOrTheme = page.slug === "rate-cards" || page.slug === "themes";

  // COW-146 review: direct routes to flag-gated pages are checked, not just
  // sidebar links. The blueprint spec view stays readable for administrators,
  // but is marked unavailable while the option is off.
  const flagDisabled = page.featureFlag === "configurable-rate-cards" && !rateCardsEnabled;

  return (
    <PageStack>
      {flagDisabled && (
        <section
          role="status"
          aria-label={`${page.label} availability`}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-xs"
        >
          <p className="text-sm text-muted-foreground">
            This feature is off. Enable Configurable Rate Cards in Engine Options.
          </p>
          <Button asChild variant="outline" size="sm">
            <Link href="/settings">Open Engine Options</Link>
          </Button>
        </section>
      )}
      {/* Blueprint Header */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight text-foreground">
                  {page.label}
                </h1>
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                  {page.issue}
                </span>
                <span className="rounded border border-border px-2 py-0.5 text-xs text-muted-foreground uppercase tracking-wider">
                  {page.classification}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Blueprint Group:{" "}
                <span className="font-medium text-foreground">
                  {page.group}
                </span>
                {page.subgroup && (
                  <>
                    {" "}
                    /{" "}
                    <span className="font-medium text-foreground">
                      {page.subgroup}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Blueprint Readiness / Durable Workflow Notice */}
        <div className="mt-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-4 text-xs">
          <div className="flex items-start gap-2.5">
            <Info className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-foreground">
                Blueprint Specification Stage
              </p>
              <p className="text-muted-foreground leading-relaxed">
                This section is registered in Master Blueprint v2.9 with classified schema
                contracts. In accordance with the owner-approved publication contract (D06),
                durable mutations and live publishing workflows are scheduled under issue{" "}
                <span className="font-mono font-medium text-foreground">{page.issue}</span>.
                Direct editing is currently locked to prevent unpersisted draft divergence.
              </p>
              {isRateCardOrTheme && (
                <p className="text-muted-foreground pt-1 border-t border-amber-500/20 mt-2">
                  <span className="font-semibold text-foreground">Feature Flag: </span>
                  Rate Cards and Themes require the{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                    configurable-rate-cards
                  </code>{" "}
                  flag (<code className="font-mono text-[11px]">booking.configurable_rate_cards</code>).
                  Final live UI integration is delivered under{" "}
                  <span className="font-mono font-medium text-foreground">COW-146</span>.
                </p>
              )}
            </div>
          </div>
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed">
          {page.description}
        </p>
      </div>

      {/* Record Inspection Dialog (Read-only schema details; no phantom dirty state) */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Inspect Specification Model</DialogTitle>
            <DialogDescription>
              {selectedRecord
                ? `Contract schema details for ${selectedRecord.name}`
                : `Blueprint specification details for ${page.label}`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="rounded-md border border-border bg-muted/40 p-3 space-y-1.5 font-mono">
              <p className="text-muted-foreground">
                Blueprint Slug: <span className="text-foreground">{page.slug}</span>
              </p>
              <p className="text-muted-foreground">
                Classification: <span className="text-foreground">{page.classification}</span>
              </p>
              <p className="text-muted-foreground">
                Owning Issue: <span className="text-foreground">{page.issue}</span>
              </p>
              <p className="text-muted-foreground">
                Status: <span className="text-foreground">Schema Reconciled / UI Delivery Pending</span>
              </p>
            </div>
            {selectedRecord && (
              <div className="rounded-md border border-border p-3 space-y-1 text-muted-foreground">
                <p className="font-semibold text-foreground text-xs">{selectedRecord.name}</p>
                <p>{selectedRecord.subtitle}</p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsDialogOpen(false)}
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Blueprint Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="grid h-auto w-full max-w-md grid-cols-3">
          <TabsTrigger value="overview" className="min-w-0 whitespace-normal px-1 text-xs sm:text-sm">Overview</TabsTrigger>
          <TabsTrigger value="collection" className="min-w-0 whitespace-normal px-1 text-xs sm:text-sm">Specification Model</TabsTrigger>
          <TabsTrigger value="schema" className="min-w-0 whitespace-normal px-1 text-xs sm:text-sm">Schema Matrix</TabsTrigger>
        </TabsList>

        {/* Tab 1: Overview */}
        <TabsContent value="overview" className="mt-4 space-y-4">
          {page.slug === "rate-cards" && <RateCardsPanel />}
          {page.slug === "outlets" && <OutletsAdminPanel />}
          {page.slug === "local-insights" && <LocalInsightsAdminPanel />}
          {page.slug === "messaging" && <BookingRecoveryAdminPanel />}
          {page.slug === "audit-log" && <AuditLogPanel />}
          {page.slug === "data-sync" && <DataSyncPanel />}

          {page.slug === "design-layout" && (
            <div className="space-y-4">
              <div className="flex flex-col gap-1">
                <h2 className="text-lg font-semibold text-foreground">
                  Design + Layout Studio
                </h2>
                <p className="text-xs text-muted-foreground">
                  Direct access to reusable rate merchandising cards, typography tokens, and property color themes.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {/* Rate Cards Landing Card */}
                <Card className="flex flex-col justify-between">
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                        COW-155
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          rateCardsEnabled
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {rateCardsEnabled ? "Flag: Active" : "Flag: Disabled"}
                      </span>
                    </div>
                    <CardTitle className="text-base font-semibold flex items-center gap-2 mt-2">
                      <LayoutGrid className="h-4 w-4 text-primary" />
                      Reusable Rate Cards
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Commercial rate merchandising catalog, theme assignments, artwork paths, and overlay positioning governed by the configurable-rate-cards flag.
                    </CardDescription>
                  </CardHeader>
                  <CardFooter className="border-t border-border/50 py-3">
                    <Button asChild size="sm" className="w-full">
                      <Link href="/rate-cards">
                        Open Rate Cards Catalog
                        <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </CardFooter>
                </Card>

                {/* Themes & Typography Landing Card */}
                <Card className="flex flex-col justify-between">
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                        COW-156
                      </span>
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                        Tokens & CSS
                      </span>
                    </div>
                    <CardTitle className="text-base font-semibold flex items-center gap-2 mt-2">
                      <Palette className="h-4 w-4 text-primary" />
                      Themes & Typography
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Property color themes, dark/light contrast pairs, cowboy typography tokens, and custom web font uploads bound to rate cards.
                    </CardDescription>
                  </CardHeader>
                  <CardFooter className="border-t border-border/50 py-3">
                    <Button asChild size="sm" className="w-full">
                      <Link href="/themes">
                        Open Themes & Typography
                        <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </CardFooter>
                </Card>
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">
                  Owning Work Order
                </CardDescription>
                <CardTitle className="text-xl font-bold flex items-center gap-1.5">
                  <Tag className="h-4 w-4 text-primary" />
                  {page.issue}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Assigned delivery issue for persistent workflow and D1 tables.
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">
                  Classification
                </CardDescription>
                <CardTitle className="text-xl font-bold capitalize text-foreground">
                  {page.classification}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Access role requirement: {page.classification === "editable" ? "Admin (Edit)" : "Viewer (Read-only)"}.
              </CardContent>
            </Card>

            <Card className="sm:col-span-2 lg:col-span-1">
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">
                  Blueprint Domain
                </CardDescription>
                <CardTitle className="text-xl font-bold text-foreground">
                  {page.group}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Subgroup: {page.subgroup || "Top-level domain section"}.
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold">
                Implementation Specification
              </CardTitle>
              <CardDescription className="text-xs">
                Master Blueprint v2.9 architectural requirements
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs leading-relaxed text-muted-foreground">
              <p>
                The {page.label} console is defined in Master Blueprint v2.9. Navigation routing,
                role authorization, and component layout are active under the shadcn/ui admin shell.
              </p>
              <div className="rounded-lg border border-border bg-muted/20 p-3 font-mono text-[11px]">
                <p className="text-foreground">App Router Route: {page.path}</p>
                <p className="text-muted-foreground mt-1">
                  Status: Registered Blueprint Section (COW-143)
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: Specification Models Collection */}
        <TabsContent value="collection" className="mt-4 space-y-4">
          <ResponsiveCollection<SpecRecord>
            items={specRecords}
            keyExtractor={(record) => record.id}
            searchFilter={(record, query) =>
              record.name.toLowerCase().includes(query.toLowerCase()) ||
              record.subtitle.toLowerCase().includes(query.toLowerCase())
            }
            searchPlaceholder={`Filter ${page.label} models...`}
            renderCard={(record) => (
              <Card key={record.id} className="flex flex-col justify-between">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {record.schemaClassification}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {record.status}
                    </span>
                  </div>
                  <CardTitle className="text-sm font-semibold text-foreground mt-2">
                    {record.name}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {record.subtitle}
                  </CardDescription>
                </CardHeader>
                <CardFooter className="flex items-center justify-between pt-0 text-[11px] text-muted-foreground border-t border-border/50 py-2.5">
                  <span>{record.updatedAt}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleInspect(record)}
                    className="h-7 px-2 text-xs"
                  >
                    <Eye className="mr-1 h-3 w-3" />
                    Inspect
                  </Button>
                </CardFooter>
              </Card>
            )}
            renderListItem={(record) => (
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-primary/70" />
                  <div className="flex flex-col truncate">
                    <span className="truncate text-xs font-medium text-foreground">
                      {record.name}
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground">
                      {record.subtitle}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="hidden sm:inline-block text-[11px] text-muted-foreground">
                    {record.updatedAt}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleInspect(record)}
                    className="h-7 px-2 text-xs"
                  >
                    <Eye className="mr-1 h-3 w-3" />
                    Inspect
                  </Button>
                </div>
              </div>
            )}
          />
        </TabsContent>

        {/* Tab 3: Schema Architecture */}
        <TabsContent value="schema" className="mt-4 space-y-4">
          {getSectionTable(page.slug) && (
            <TableDefinitionHeader tableName={getSectionTable(page.slug)!} />
          )}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Database className="h-4 w-4 text-primary" />
                Data Model & Control Matrix
              </CardTitle>
              <CardDescription className="text-xs">
                Classification metadata from Master Blueprint v2.9
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-md border border-border p-3">
                  <p className="font-semibold text-foreground">Owning Linear Issue</p>
                  <p className="mt-1 font-mono text-muted-foreground">{page.issue}</p>
                </div>
                <div className="rounded-md border border-border p-3">
                  <p className="font-semibold text-foreground">App Router Route</p>
                  <p className="mt-1 font-mono text-muted-foreground">{page.path}</p>
                </div>
              </div>
              <div className="rounded-md border border-border bg-muted/30 p-3 font-mono text-[11px]">
                <p className="text-muted-foreground">
                  // Blueprint registry definition
                </p>
                <p className="text-foreground mt-1">
                  {JSON.stringify(
                    {
                      name: page.name,
                      label: page.label,
                      navigation: page.group,
                      subgroup: page.subgroup ?? null,
                      classification: page.classification,
                      issue: page.issue,
                      repoRoute: page.repoRoute,
                      featureFlag: page.featureFlag ?? null,
                      integrationIssue: page.integrationIssue ?? null,
                    },
                    null,
                    2,
                  )}
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Sticky Bottom Action Bar with D06-compliant disabled actions */}
      <BottomActionBar
        isDirty={false}
        statusText={statusMessage}
        saveDisabled={true}
        publishDisabled={true}
        disabledReason={`Durable workflow delivered under ${page.issue} (D06 publication contract)`}
      />
    </PageStack>
  );
}
