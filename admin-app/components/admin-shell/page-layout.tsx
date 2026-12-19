import type { ReactNode } from "react";
import { cn } from "../../lib/utils.ts";

type Children = { children: ReactNode; className?: string };

export function PageStack({ children, className }: Children) {
  return <div data-slot="page-stack" className={cn("flex min-w-0 flex-col gap-6", className)}>{children}</div>;
}

export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return <header data-slot="page-header" className="flex min-w-0 flex-wrap items-start justify-between gap-4">
    <div className="min-w-0 space-y-1">
      <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
      {description && <p className="max-w-3xl text-sm text-muted-foreground">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </header>;
}

export function CollectionLayout({ children, label }: { children: ReactNode; label: string }) {
  return <section data-slot="collection-layout" aria-label={label} className="min-w-0 space-y-4">{children}</section>;
}

export function CollectionToolbar({ children }: Children) {
  return <div data-slot="collection-toolbar" className="flex min-w-0 flex-wrap items-end gap-3">{children}</div>;
}

export function CollectionGrid({ children, cards }: { children: ReactNode; cards: boolean }) {
  return <div data-slot="collection-grid" className={cards ? "grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5" : "overflow-hidden rounded-xl border border-border divide-y divide-border"}>{children}</div>;
}

export function RecordLayout({ children, split = true, className }: Children & { split?: boolean }) {
  return <div data-slot="record-layout" className={cn("grid min-w-0 grid-cols-1 items-start gap-6", split && "xl:grid-cols-[minmax(0,2fr)_minmax(220px,1fr)]", className)}>{children}</div>;
}

export function RecordContext({ children, label, split = true }: Children & { label: string; split?: boolean }) {
  return <aside data-slot="record-context" aria-label={label} className={split ? "min-w-0 space-y-4" : "grid min-w-0 gap-4 md:grid-cols-3"}>{children}</aside>;
}

export function ConfigurationLayout({ children }: Children) {
  return <div data-slot="configuration-layout" className="grid min-w-0 gap-6">{children}</div>;
}

export function DashboardLayout({ children, className }: Children) {
  return <div data-slot="dashboard-layout" className={cn("grid min-w-0 gap-6", className)}>{children}</div>;
}
