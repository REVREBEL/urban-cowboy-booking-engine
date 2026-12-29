"use client";

import Link from "next/link";
import { BLUEPRINT_GROUPS, type BlueprintPage } from "../../lib/blueprint-nav.ts";
import { useRateCardsFlag } from "../../lib/use-engine-options.ts";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "../ui/card.tsx";

/**
 * COW-146 review fix: landing cards and their page counts follow the same
 * Configurable Rate Cards flag as the sidebar and delivered-panel count.
 */
export function BlueprintGroupsGrid() {
  const { rateCardsEnabled } = useRateCardsFlag();
  const hidden = (page: BlueprintPage) =>
    !rateCardsEnabled && page.featureFlag === "configurable-rate-cards";

  return (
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
          const pages = group.pages.filter((page) => !hidden(page));
          const subgroups = (group.subgroups ?? [])
            .map((subgroup) => ({
              ...subgroup,
              pages: subgroup.pages.filter((page) => !hidden(page)),
            }))
            .filter((subgroup) => subgroup.pages.length > 0);
          const pageCount =
            pages.length + subgroups.reduce((sum, subgroup) => sum + subgroup.pages.length, 0);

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
                  {pages.slice(0, 3).map((page) => (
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
                  {subgroups.map((subgroup) => (
                    <li key={subgroup.title} className="text-muted-foreground/75 font-medium">
                      ↳ {subgroup.title} ({subgroup.pages.length})
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
