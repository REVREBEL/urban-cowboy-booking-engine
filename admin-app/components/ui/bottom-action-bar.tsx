"use client";

import * as React from "react";
import { CheckCircle2, AlertCircle, Loader2, ShieldAlert } from "lucide-react";
import { Button } from "./button.tsx";
import { cn } from "../../lib/utils.ts";

export interface BottomActionBarProps {
  isDirty?: boolean;
  statusText?: string;
  isSaving?: boolean;
  isPublishing?: boolean;
  saveDisabled?: boolean;
  publishDisabled?: boolean;
  disabledReason?: string;
  onSave?: () => void;
  onPublish?: () => void;
  onDiscard?: () => void;
  className?: string;
  children?: React.ReactNode;
}

export function BottomActionBar({
  isDirty = false,
  statusText,
  isSaving = false,
  isPublishing = false,
  saveDisabled = false,
  publishDisabled = false,
  disabledReason,
  onSave,
  onPublish,
  onDiscard,
  className,
  children,
}: BottomActionBarProps) {
  return (
    <div
      role="region"
      aria-label="Workflow action bar"
      className={cn(
        "sticky bottom-0 z-40 w-full border-t border-border bg-background/95 backdrop-blur-md px-4 py-3 shadow-lg transition-transform",
        className,
      )}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
        {/* Status Indicator */}
        <div
          className="flex items-center gap-2 text-xs min-w-0"
          aria-live="polite"
          aria-atomic="true"
        >
          {disabledReason ? (
            <div className="flex items-center gap-1.5 text-muted-foreground truncate">
              <ShieldAlert className="h-4 w-4 text-muted-foreground shrink-0" />
              <span className="truncate">{disabledReason}</span>
            </div>
          ) : isDirty ? (
            <>
              <AlertCircle className="h-4 w-4 text-amber-500 shrink-0" />
              <span className="font-medium text-foreground truncate">
                {statusText || "Unsaved draft changes"}
              </span>
            </>
          ) : (
            <>
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
              <span className="text-muted-foreground truncate">
                {statusText || "All published changes saved"}
              </span>
            </>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {children}
          {onDiscard && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onDiscard}
              disabled={!isDirty || isSaving || isPublishing}
            >
              Discard
            </Button>
          )}
          {onSave && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onSave}
              disabled={saveDisabled || isSaving || isPublishing}
              title={saveDisabled ? disabledReason : undefined}
            >
              {isSaving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Save Draft
            </Button>
          )}
          {onPublish && (
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={onPublish}
              disabled={publishDisabled || isSaving || isPublishing}
              title={publishDisabled ? disabledReason : undefined}
            >
              {isPublishing && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Publish
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
