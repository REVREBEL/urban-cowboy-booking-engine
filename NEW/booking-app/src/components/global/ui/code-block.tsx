import * as React from "react";
import { IconCheck, IconCopy, IconTerminal2 } from "@tabler/icons-react";
import { Badge, Tabs, TabsList, TabsPanel, TabsTab } from "@components/primitives";

export interface CodeBlockFile {
  id: string;
  filename: string;
  language?: string;
  code: string;
  highlightLines?: number[];
}

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface CodeShowcaseProps extends React.ComponentPropsWithoutRef<"div"> {
  files?: CodeBlockFile[];
  code?: string;
  filename?: string;
  language?: string;
  showLineNumbers?: boolean;
  highlightLines?: number[];
  copyable?: boolean;
}

function CodeLinesView({
  code,
  showLineNumbers,
  highlightLines,
}: {
  code: string;
  showLineNumbers: boolean;
  highlightLines?: number[];
}) {
  const lines = React.useMemo(() => code.replace(/\n$/, "").split("\n"), [code]);
  const highlightSet = React.useMemo(() => new Set(highlightLines ?? []), [highlightLines]);

  return (
    <pre className="overflow-x-auto py-3 font-eyebrow text-(length:--text-sm) leading-relaxed text-foreground">
      <code>
        {lines.map((line, idx) => {
          const lineNum = idx + 1;
          const isHighlighted = highlightSet.has(lineNum);
          return (
            <div
              key={lineNum}
              data-highlighted={isHighlighted ? "true" : undefined}
              className={joinClasses(
                "flex px-4",
                isHighlighted && "bg-primary/10 border-l-2 border-primary pl-3.5",
              )}
            >
              {showLineNumbers ? (
                <span
                  aria-hidden="true"
                  className="mr-4 inline-block w-7 shrink-0 text-right font-number text-(length:--text-xs) text-(--bk-muted-foreground) select-none tabular-nums"
                >
                  {lineNum}
                </span>
              ) : null}
              <span className="min-w-0 flex-1 whitespace-pre">{line || " "}</span>
            </div>
          );
        })}
      </code>
    </pre>
  );
}

export function CodeSnippet({
  files,
  code = "",
  filename,
  language,
  showLineNumbers = true,
  highlightLines,
  copyable = true,
  className,
  ...props
}: CodeShowcaseProps) {
  const resolvedFiles: CodeBlockFile[] = React.useMemo(
    () =>
      files && files.length > 0
        ? files
        : [
            {
              id: "default",
              filename: filename ?? language ?? "snippet",
              language,
              code,
              highlightLines,
            },
          ],
    [files, filename, language, code, highlightLines],
  );

  const [activeId, setActiveId] = React.useState(resolvedFiles[0].id);
  const [copied, setCopied] = React.useState(false);

  const activeFile =
    resolvedFiles.find((f) => f.id === activeId) ?? resolvedFiles[0];

  const handleCopy = React.useCallback(() => {
    if (!activeFile?.code || typeof navigator === "undefined" || !navigator.clipboard) return;
    navigator.clipboard.writeText(activeFile.code).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      },
      () => undefined,
    );
  }, [activeFile]);

  const isMultiFile = resolvedFiles.length > 1;

  return (
    <div
      data-slot="code-block"
      className={joinClasses(
        "overflow-hidden rounded-card border-(length:--bk-card-border-width) border-(--bk-border) bg-card text-card-foreground shadow-2xs",
        className,
      )}
      {...props}
    >
      {isMultiFile ? (
        <Tabs value={activeFile.id} onValueChange={(val) => setActiveId(String(val))} variant="underline">
          <div className="flex items-center justify-between gap-2 border-b border-(--bk-border) bg-muted/40 px-3">
            <TabsList className="border-b-0">
              {resolvedFiles.map((file) => (
                <TabsTab key={file.id} value={file.id} className="font-eyebrow text-(length:--text-xs)">
                  {file.filename}
                </TabsTab>
              ))}
            </TabsList>
            <div className="flex items-center gap-2 py-1.5">
              {activeFile.language ? (
                <Badge size="xs" variant="translucent" color="secondary" rounded={false}>
                  {activeFile.language}
                </Badge>
              ) : null}
              {copyable ? (
                <button
                  type="button"
                  onClick={handleCopy}
                  aria-label={copied ? "Copied code" : "Copy code"}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-field px-2 py-1 font-eyebrow text-(length:--text-xs) text-(--bk-muted-foreground) transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1"
                >
                  {copied ? (
                    <IconCheck aria-hidden="true" className="size-3.5" />
                  ) : (
                    <IconCopy aria-hidden="true" className="size-3.5" />
                  )}
                  <span>{copied ? "Copied" : "Copy"}</span>
                </button>
              ) : null}
            </div>
          </div>
          {resolvedFiles.map((file) => (
            <TabsPanel key={file.id} value={file.id}>
              <CodeLinesView
                code={file.code}
                showLineNumbers={showLineNumbers}
                highlightLines={file.highlightLines}
              />
            </TabsPanel>
          ))}
        </Tabs>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 border-b border-(--bk-border) bg-muted/40 px-4 py-2">
            <div className="flex items-center gap-2">
              <IconTerminal2 aria-hidden="true" className="size-4 text-(--bk-muted-foreground)" />
              <span className="font-eyebrow text-(length:--text-xs) font-medium text-foreground">
                {activeFile.filename}
              </span>
              {activeFile.language && activeFile.filename !== activeFile.language ? (
                <Badge size="xs" variant="translucent" color="secondary" rounded={false}>
                  {activeFile.language}
                </Badge>
              ) : null}
            </div>
            {copyable ? (
              <button
                type="button"
                onClick={handleCopy}
                aria-label={copied ? "Copied code" : "Copy code"}
                className="inline-flex cursor-pointer items-center gap-1 rounded-field px-2 py-1 font-eyebrow text-(length:--text-xs) text-(--bk-muted-foreground) transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1"
              >
                {copied ? (
                  <IconCheck aria-hidden="true" className="size-3.5" />
                ) : (
                  <IconCopy aria-hidden="true" className="size-3.5" />
                )}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            ) : null}
          </div>
          <CodeLinesView
            code={activeFile.code}
            showLineNumbers={showLineNumbers}
            highlightLines={activeFile.highlightLines}
          />
        </>
      )}
    </div>
  );
}

CodeSnippet.displayName = "CodeSnippet";

export const CodeBlock = CodeSnippet;

