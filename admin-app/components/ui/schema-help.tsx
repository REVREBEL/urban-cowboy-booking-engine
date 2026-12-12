"use client";

import * as React from "react";
import { Info, Database, Layers } from "lucide-react";
import { cn } from "../../lib/utils.ts";
import {
  TooltipProvider,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "./tooltip.tsx";
import {
  getFieldSchema,
  getTableSchema,
  type FieldSchemaInfo,
  type TableSchemaInfo,
} from "../../lib/schema-registry.ts";

export interface SchemaHelpTooltipProps {
  readonly tableName?: string;
  readonly column?: string;
  readonly description?: string;
  readonly label?: string;
  readonly sqlType?: string;
  readonly required?: boolean;
  readonly className?: string;
}

/**
 * Accessible Schema Help Tooltip placed directly beside form field labels.
 *
 * Displays schema-derived field descriptions, SQL data type, and validation constraints.
 * Supports keyboard navigation (focus/tab) and screen readers (aria-label).
 */
export function SchemaHelpTooltip({
  tableName,
  column,
  description,
  label,
  sqlType,
  required,
  className,
}: SchemaHelpTooltipProps) {
  const schema: FieldSchemaInfo | undefined =
    tableName && column ? getFieldSchema(tableName, column) : undefined;

  const resolvedDescription =
    description ??
    schema?.description ??
    (column ? `Configured ${column.replace(/_/g, " ")} field.` : "Field details");

  const resolvedType = sqlType ?? schema?.sqlType;
  const isRequired = required ?? schema?.required;
  const fieldName = label ?? schema?.uiLabel ?? column ?? "field";

  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`Schema help for ${fieldName}`}
            className={cn(
              "inline-flex items-center justify-center rounded-full p-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
              className,
            )}
          >
            <Info className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only">Schema information for {fieldName}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent
          side="top"
          align="start"
          className="max-w-xs space-y-1.5 p-2.5 text-xs font-normal"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-1 font-medium">
            <span className="text-foreground">{fieldName}</span>
            <div className="flex items-center gap-1">
              {resolvedType ? (
                <span className="rounded bg-muted px-1 py-0.2 font-mono text-[10px] text-muted-foreground uppercase">
                  {resolvedType}
                </span>
              ) : null}
              {isRequired ? (
                <span className="rounded bg-destructive/15 px-1 py-0.2 text-[10px] text-destructive">
                  Required
                </span>
              ) : (
                <span className="rounded bg-muted px-1 py-0.2 text-[10px] text-muted-foreground">
                  Optional
                </span>
              )}
            </div>
          </div>
          <p className="text-muted-foreground leading-relaxed">{resolvedDescription}</p>
          {schema?.relationshipTable ? (
            <p className="text-[11px] text-muted-foreground/80">
              References: <span className="font-mono">{schema.relationshipTable}</span>
            </p>
          ) : null}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export interface TableDefinitionHeaderProps {
  readonly tableName: string;
  readonly title?: string;
  readonly description?: string;
  readonly className?: string;
  readonly showDetails?: boolean;
}

/**
 * Table Definition component rendered under page/section headers.
 *
 * Implements COW-145 requirement:
 * "table definitions under headers"
 *
 * Displays the authoritative blueprint table description, schema evidence source,
 * and column definition metadata.
 */
export function TableDefinitionHeader({
  tableName,
  title,
  description,
  className,
  showDetails = true,
}: TableDefinitionHeaderProps) {
  const schema: TableSchemaInfo | undefined = getTableSchema(tableName);

  const displayTitle = title ?? schema?.displayName ?? tableName.replace(/_/g, " ").toUpperCase();
  const displayDescription =
    description ??
    schema?.description ??
    `Authoritative database table definition for ${tableName}.`;

  return (
    <div
      role="region"
      aria-label={`Table definition for ${tableName}`}
      className={cn(
        "rounded-lg border border-border/70 bg-card/60 p-3.5 shadow-2xs backdrop-blur-xs",
        className,
      )}
    >
      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-foreground tracking-tight">
            {displayTitle}
          </h3>
          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
            {tableName}
          </span>
        </div>

        {showDetails && schema ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {schema.isLiveTable !== undefined && (
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 text-[10px] font-medium tracking-wide",
                  schema.isLiveTable
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                )}
              >
                {schema.isLiveTable ? "D1 Live Table" : "Blueprint Specification"}
              </span>
            )}
            <span className="flex items-center gap-1">
              <Layers className="h-3 w-3" aria-hidden="true" />
              {schema.columns.length} columns
            </span>
            <span>•</span>
            <span className="font-mono text-[10px] uppercase text-muted-foreground/90">
              {schema.evidence}
            </span>
          </div>
        ) : null}
      </div>

      <p className="mt-1.5 text-xs text-muted-foreground leading-normal">
        {displayDescription}
      </p>
    </div>
  );
}

export interface FieldHelpTextProps {
  readonly id?: string;
  readonly children: React.ReactNode;
  readonly className?: string;
}

/**
 * Secondary helper text displayed beneath input fields, connected via aria-describedby.
 */
export function FieldHelpText({ id, children, className }: FieldHelpTextProps) {
  return (
    <p id={id} className={cn("text-xs text-muted-foreground", className)}>
      {children}
    </p>
  );
}
