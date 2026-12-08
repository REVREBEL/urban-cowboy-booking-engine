"use client";

import * as React from "react";
import {
  Sparkles,
  Database,
  ExternalLink,
  Plus,
  Eye,
  FileCode,
  Tag,
  CheckCircle,
} from "lucide-react";
import type { BlueprintPage } from "../../lib/blueprint-nav.ts";
import { getNavIcon } from "./icons.tsx";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../ui/tabs.tsx";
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
  DialogTrigger,
} from "../ui/dialog.tsx";
import { ResponsiveCollection } from "../ui/responsive-collection.tsx";
import { BottomActionBar } from "../ui/bottom-action-bar.tsx";

interface SampleItem {
  id: string;
  name: string;
  subtitle: string;
  status: "active" | "draft" | "archived";
  updatedAt: string;
}

export function BlueprintSectionView({ page }: { page: BlueprintPage }) {
  const Icon = getNavIcon(page.iconName);
  const [activeTab, setActiveTab] = React.useState("overview");
  const [isDialogOpen, setIsDialogOpen] = React.useState(false);
  const [selectedItem, setSelectedItem] = React.useState<SampleItem | null>(null);
  const [isDirty, setIsDirty] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState<string | undefined>(
    undefined,
  );

  // Generate 4 contextual sample items based on the page slug
  const sampleItems: SampleItem[] = React.useMemo(() => {
    return [
      {
        id: `${page.slug}-1`,
        name: `${page.label} Default Specification`,
        subtitle: `Primary configuration entry for ${page.label}`,
        status: "active",
        updatedAt: "Today, 14:20",
      },
      {
        id: `${page.slug}-2`,
        name: `${page.label} Seasonal Variant`,
        subtitle: `Custom property-scoped override`,
        status: "active",
        updatedAt: "Yesterday",
      },
      {
        id: `${page.slug}-3`,
        name: `${page.label} Draft Concept`,
        subtitle: `Staged changes pending review`,
        status: "draft",
        updatedAt: "3 days ago",
      },
      {
        id: `${page.slug}-4`,
        name: `${page.label} Archived Baseline`,
        subtitle: `Historical record version`,
        status: "archived",
        updatedAt: "Last month",
      },
    ];
  }, [page]);

  const handleInspect = (item: SampleItem) => {
    setSelectedItem(item);
    setIsDialogOpen(true);
  };

  const handleSave = () => {
    setIsDirty(false);
    setStatusMessage("Draft specification saved to local staging");
    setTimeout(() => setStatusMessage(undefined), 3000);
  };

  const handlePublish = () => {
    setIsDirty(false);
    setStatusMessage("Staged changes published to blueprint ledger");
    setTimeout(() => setStatusMessage(undefined), 3000);
  };

  const handleDiscard = () => {
    setIsDirty(false);
    setStatusMessage("Unsaved modifications reverted");
    setTimeout(() => setStatusMessage(undefined), 3000);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Blueprint Header */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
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

          <div className="flex items-center gap-2">
            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
              <DialogTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedItem(null)}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  New Specification
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>
                    {selectedItem ? "Inspect Record" : `New ${page.label} Item`}
                  </DialogTitle>
                  <DialogDescription>
                    {selectedItem
                      ? `Viewing schema details for ${selectedItem.name}`
                      : `Draft a new entry for ${page.label} under ${page.group}.`}
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-3 py-2 text-xs">
                  <div className="rounded-md border border-border bg-muted/40 p-3">
                    <p className="font-mono text-muted-foreground">
                      Blueprint Slug:{" "}
                      <span className="text-foreground">{page.slug}</span>
                    </p>
                    <p className="mt-1 font-mono text-muted-foreground">
                      Classification:{" "}
                      <span className="text-foreground">{page.classification}</span>
                    </p>
                    <p className="mt-1 font-mono text-muted-foreground">
                      Owning Issue:{" "}
                      <span className="text-foreground">{page.issue}</span>
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="spec-title"
                      className="font-medium text-foreground"
                    >
                      Record Title
                    </label>
                    <input
                      id="spec-title"
                      type="text"
                      defaultValue={selectedItem ? selectedItem.name : ""}
                      onChange={() => setIsDirty(true)}
                      placeholder="e.g. Standard Room Configuration"
                      className="h-8 rounded-md border border-border bg-background px-2.5 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setIsDialogOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="default"
                    size="sm"
                    onClick={() => {
                      setIsDirty(true);
                      setIsDialogOpen(false);
                    }}
                  >
                    Save Changes
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">
          {page.description}
        </p>
      </div>

      {/* Blueprint Tabs Navigation */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-3 max-w-md">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="collection">Collection View</TabsTrigger>
          <TabsTrigger value="schema">Blueprint Architecture</TabsTrigger>
        </TabsList>

        {/* Tab 1: Overview */}
        <TabsContent value="overview" className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">Classification</CardDescription>
                <CardTitle className="text-lg capitalize">
                  {page.classification}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {page.classification === "backend-only" &&
                  "Backend-only schema: managed through worker API, migrations, and system bindings."}
                {page.classification === "editable" &&
                  "Editable collection: server-authorized editor writes this section's records."}
                {page.classification === "read-only" &&
                  "Read-only section: renders Worker D1 data with no direct write controls."}
                {page.classification === "inherited" &&
                  "Inherited definitions: resolved from property or global tenant configuration."}
                {page.classification === "system" &&
                  "System platform records: immutable audit log and engine state."}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">Delivery Stage</CardDescription>
                <CardTitle className="text-lg">
                  {page.isDelivered ? "Delivered Live" : "Planned (Blueprint)"}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {page.isDelivered
                  ? `Delivered panel mounted at route ${page.repoRoute}.`
                  : `Schema reconciled under Master Blueprint v2.9, tracked in Linear issue ${page.issue}.`}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">Component Stack</CardDescription>
                <CardTitle className="text-lg">shadcn / Radix</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Tailwind v4 tokens, accessible ARIA dialogs, tabs, responsive
                collection view, and action controls.
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold">
                Blueprint Roadmap & Scope
              </CardTitle>
              <CardDescription className="text-xs">
                Specification summary for {page.name} within {page.group}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs text-muted-foreground">
              <p>
                This blueprint section is part of the 30-page Urban Cowboy Admin
                Dashboard architecture. Component primitives are powered by
                shadcn/ui and Radix UI in the isolated admin app workspace,
                preserving the guest booking engine design system.
              </p>
              <div className="flex flex-wrap gap-2 pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsDirty(true)}
                >
                  Simulate Draft Edit
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setActiveTab("collection")}
                >
                  View Responsive Collection &rarr;
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: Collection View */}
        <TabsContent value="collection" className="mt-4">
          <ResponsiveCollection<SampleItem>
            items={sampleItems}
            title={`${page.label} Records`}
            description="Toggle between Card Grid and List Table view layouts"
            keyExtractor={(item) => item.id}
            searchFilter={(item, query) =>
              item.name.toLowerCase().includes(query.toLowerCase()) ||
              item.subtitle.toLowerCase().includes(query.toLowerCase())
            }
            renderCard={(item) => (
              <Card className="flex flex-col justify-between">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-block h-2 w-2 rounded-full ${
                        item.status === "active"
                          ? "bg-emerald-500"
                          : item.status === "draft"
                          ? "bg-amber-500"
                          : "bg-muted-foreground"
                      }`}
                    />
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      {item.status}
                    </span>
                  </div>
                  <CardTitle className="text-sm font-semibold text-foreground mt-2">
                    {item.name}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {item.subtitle}
                  </CardDescription>
                </CardHeader>
                <CardFooter className="flex items-center justify-between pt-0 text-[11px] text-muted-foreground border-t border-border/50 py-2.5">
                  <span>Updated {item.updatedAt}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleInspect(item)}
                    className="h-7 px-2 text-xs"
                  >
                    <Eye className="mr-1 h-3 w-3" />
                    Inspect
                  </Button>
                </CardFooter>
              </Card>
            )}
            renderListItem={(item) => (
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      item.status === "active"
                        ? "bg-emerald-500"
                        : item.status === "draft"
                        ? "bg-amber-500"
                        : "bg-muted-foreground"
                    }`}
                  />
                  <div className="flex flex-col truncate">
                    <span className="truncate text-xs font-medium text-foreground">
                      {item.name}
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground">
                      {item.subtitle}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="hidden sm:inline-block text-[11px] text-muted-foreground">
                    {item.updatedAt}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleInspect(item)}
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

      {/* Sticky Bottom Action Bar */}
      <BottomActionBar
        isDirty={isDirty}
        statusText={statusMessage}
        onSave={handleSave}
        onPublish={handlePublish}
        onDiscard={handleDiscard}
      />
    </div>
  );
}
