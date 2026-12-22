"use client";

import React from "react";
import { Button } from "../../ui/button.tsx";
import { previewDocument, type ThemePermission } from "../../../lib/theme-editor.ts";
import type { ThemePayload } from "../../../../src/shared/theme-api.ts";

export interface ThemePreviewProps {
  readonly payload: ThemePayload;
  readonly name: string;
  readonly mode: "light" | "dark";
  readonly onModeChange: (mode: "light" | "dark") => void;
  readonly permission: ThemePermission;
}

export function ThemePreview({ payload, name, mode, onModeChange, permission }: ThemePreviewProps) {
  const document = React.useMemo(
    () => previewDocument(payload, mode, name),
    [payload, mode, name],
  );

  return (
    <section aria-label="Live theme preview" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Live preview</h3>
          <p className="text-xs text-muted-foreground">
            Rendered in a sandboxed frame from the current editor values. Unsaved changes never reach the public stylesheet.
          </p>
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Preview color mode">
          <Button
            type="button"
            size="sm"
            variant={mode === "light" ? "default" : "outline"}
            aria-pressed={mode === "light"}
            onClick={() => onModeChange("light")}
          >
            Light
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "dark" ? "default" : "outline"}
            aria-pressed={mode === "dark"}
            onClick={() => onModeChange("dark")}
          >
            Dark
          </Button>
        </div>
      </div>
      <iframe
        title={`${name} ${mode} theme preview`}
        srcDoc={document}
        sandbox=""
        className="h-72 w-full rounded-md border border-border bg-background"
        data-permission={permission}
      />
    </section>
  );
}
