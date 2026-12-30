import * as React from "react";
import { IconCheck, IconCopy } from "@tabler/icons-react";

export type CodeVariant = "inline" | "block";

export type CodeSize = "xs" | "sm" | "md";

const SIZE_CLASSES: Record<CodeSize, string> = {
  xs: "text-(length:--text-xs)",
  sm: "text-(length:--text-sm)",
  md: "text-(length:--text-base)",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface CodeProps extends React.ComponentPropsWithoutRef<"code"> {
  variant?: CodeVariant;
  size?: CodeSize;
  language?: string;
  title?: string;
  copyable?: boolean;
}

export function Code({
  variant = "inline",
  size = "sm",
  language,
  title,
  copyable = false,
  className,
  children,
  ...props
}: CodeProps) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = React.useCallback(() => {
    const text = typeof children === "string" ? children : "";
    if (!text || typeof navigator === "undefined" || !navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      },
      () => undefined,
    );
  }, [children]);

  if (variant === "block") {
    return (
      <div
        data-slot="code-block"
        data-language={language}
        data-size={size}
        className={joinClasses(
          "overflow-hidden rounded-card-sm border-(length:--bk-card-border-width) border-(--bk-border) bg-card text-card-foreground shadow-2xs",
          className,
        )}
      >
        {(title || language || copyable) && (
          <div
            data-slot="code-header"
            className="flex items-center justify-between gap-2 border-b border-(--bk-border) bg-muted/40 px-(--bk-card-plr-compact) py-2"
          >
            <span className="font-eyebrow text-(length:--text-xs) uppercase tracking-wider text-(--bk-muted-foreground)">
              {title ?? language}
            </span>
            {copyable ? (
              <button
                type="button"
                onClick={handleCopy}
                aria-label={copied ? "Copied code" : "Copy code"}
                className="inline-flex cursor-pointer items-center gap-1 rounded-field px-1.5 py-0.5 font-eyebrow text-(length:--text-xs) text-(--bk-muted-foreground) transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1"
              >
                {copied ? (
                  <IconCheck data-slot="icon" aria-hidden="true" className="size-3.5" />
                ) : (
                  <IconCopy data-slot="icon" aria-hidden="true" className="size-3.5" />
                )}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            ) : null}
          </div>
        )}
        <pre className="overflow-x-auto p-(--bk-card-ptb-compact) leading-relaxed">
          <code
            data-slot="code"
            className={joinClasses("font-eyebrow text-foreground", SIZE_CLASSES[size])}
            {...props}
          >
            {children}
          </code>
        </pre>
      </div>
    );
  }

  return (
    <code
      data-slot="code"
      data-variant="inline"
      data-size={size}
      className={joinClasses(
        "rounded-field border-(length:--bk-input-border-width) border-border bg-muted px-1.5 py-0.5 font-eyebrow font-medium text-foreground",
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    >
      {children}
    </code>
  );
}

export interface CodeBlockProps extends Omit<CodeProps, "variant"> {}

export function CodeBlock(props: CodeBlockProps) {
  return <Code variant="block" {...props} />;
}

Code.displayName = "Code";
CodeBlock.displayName = "CodeBlock";
