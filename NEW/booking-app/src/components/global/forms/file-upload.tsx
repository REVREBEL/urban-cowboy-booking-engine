import * as React from "react";
import { IconAlertCircle, IconFile, IconUpload, IconX } from "@tabler/icons-react";
import { Badge, Button, IconButton, Label, Progress } from "@components/primitives";

export interface FileUploadEntry {
  id: string;
  file: File;
  progress?: number;
  error?: string;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`;
}

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface FileUploadProps extends Omit<React.ComponentPropsWithoutRef<"div">, "onChange"> {
  files?: FileUploadEntry[];
  defaultFiles?: FileUploadEntry[];
  onFilesChange?: (files: FileUploadEntry[]) => void;
  onReject?: (reason: string, file: File) => void;
  accept?: string;
  multiple?: boolean;
  maxFiles?: number;
  maxSizeBytes?: number;
  disabled?: boolean;
  required?: boolean;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  dropzoneText?: React.ReactNode;
  hintText?: React.ReactNode;
}

export function FileUpload({
  id,
  files: filesProp,
  defaultFiles = [],
  onFilesChange,
  onReject,
  accept,
  multiple = true,
  maxFiles,
  maxSizeBytes,
  disabled = false,
  required = false,
  label,
  description,
  error,
  dropzoneText = "Drop files here or browse",
  hintText,
  className,
  ...props
}: FileUploadProps) {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const [internalFiles, setInternalFiles] = React.useState<FileUploadEntry[]>(defaultFiles);
  const [isDragging, setIsDragging] = React.useState(false);
  const [rejectionMessage, setRejectionMessage] = React.useState<string | null>(null);

  const activeFiles = filesProp ?? internalFiles;

  const commitFiles = React.useCallback(
    (next: FileUploadEntry[]) => {
      if (filesProp === undefined) {
        setInternalFiles(next);
      }
      onFilesChange?.(next);
    },
    [filesProp, onFilesChange],
  );

  const handleIncomingFiles = React.useCallback(
    (fileList: FileList | null) => {
      if (!fileList || disabled) return;
      setRejectionMessage(null);

      const incoming = Array.from(fileList);
      const acceptedEntries: FileUploadEntry[] = [];

      for (const file of incoming) {
        if (maxSizeBytes !== undefined && file.size > maxSizeBytes) {
          const msg = `${file.name} exceeds ${formatBytes(maxSizeBytes)} limit.`;
          setRejectionMessage(msg);
          onReject?.(msg, file);
          continue;
        }
        acceptedEntries.push({
          id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
          file,
        });
      }

      const combined = multiple ? [...activeFiles, ...acceptedEntries] : acceptedEntries.slice(0, 1);
      const bounded = maxFiles !== undefined ? combined.slice(0, maxFiles) : combined;
      if (maxFiles !== undefined && combined.length > maxFiles) {
        const msg = `Maximum of ${maxFiles} file${maxFiles === 1 ? "" : "s"} allowed.`;
        setRejectionMessage(msg);
      }
      commitFiles(bounded);
    },
    [activeFiles, commitFiles, disabled, maxFiles, maxSizeBytes, multiple, onReject],
  );

  const removeFile = (entryId: string) => {
    if (disabled) return;
    commitFiles(activeFiles.filter((item) => item.id !== entryId));
  };

  const displayError = error ?? rejectionMessage;

  return (
    <div
      data-slot="file-upload"
      data-disabled={disabled || undefined}
      className={joinClasses("flex w-full flex-col gap-(--bk-form-label-gap)", className)}
      {...props}
    >
      {label ? (
        <Label htmlFor={inputId} required={required} disabled={disabled} error={Boolean(displayError)}>
          {label}
        </Label>
      ) : null}

      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (!disabled && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleIncomingFiles(e.dataTransfer.files);
        }}
        data-dragging={isDragging ? "true" : undefined}
        className={joinClasses(
          "flex flex-col items-center justify-center gap-2.5 rounded-card border-(length:--bk-card-border-width) border-dashed px-(--bk-card-plr) py-(--bk-section-gap) text-center transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
          isDragging
            ? "border-primary bg-primary/5"
            : "border-(--bk-border) bg-card/50 hover:border-primary/60",
          Boolean(displayError) && "border-destructive",
          disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer",
        )}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          className="sr-only"
          onChange={(e) => {
            handleIncomingFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <span className="inline-flex size-10 items-center justify-center rounded-full bg-muted text-(--bk-muted-foreground)">
          <IconUpload aria-hidden="true" className="size-5" />
        </span>
        <div className="flex flex-col gap-1">
          <span className="font-label text-(length:--bk-input-font-size-sm) font-medium text-foreground">
            {dropzoneText}
          </span>
          {hintText ? (
            <span className="font-body text-(length:--text-xs) text-(--bk-muted-foreground)">
              {hintText}
            </span>
          ) : null}
        </div>
        <Button
          type="button"
          size="xs"
          variant="outline"
          color="secondary"
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            inputRef.current?.click();
          }}
        >
          Choose {multiple ? "files" : "file"}
        </Button>
      </div>

      {activeFiles.length > 0 ? (
        <ul data-slot="file-upload-list" className="flex flex-col gap-2">
          {activeFiles.map((entry) => (
            <li
              key={entry.id}
              data-slot="file-upload-item"
              className="flex flex-col gap-1.5 rounded-card-sm border-(length:--bk-input-border-width) border-(--bk-border) bg-card px-3 py-2 shadow-2xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <IconFile aria-hidden="true" className="size-4 shrink-0 text-(--bk-muted-foreground)" />
                  <span className="truncate font-body text-(length:--text-sm) font-medium text-foreground">
                    {entry.file.name}
                  </span>
                  <Badge size="xs" variant="translucent" color="secondary" rounded={false}>
                    <span className="font-number tabular-nums">{formatBytes(entry.file.size)}</span>
                  </Badge>
                </div>
                <IconButton
                  size="xs"
                  variant="transparent"
                  color="primary"
                  ariaLabel={`Remove ${entry.file.name}`}
                  disabled={disabled}
                  onClick={() => removeFile(entry.id)}
                  icon={<IconX className="size-3.5" />}
                />
              </div>
              {entry.progress !== undefined ? (
                <Progress size="sm" value={entry.progress} />
              ) : null}
              {entry.error ? (
                <p className="flex items-center gap-1 font-body text-(length:--text-xs) text-destructive">
                  <IconAlertCircle aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{entry.error}</span>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {description ? (
        <p data-slot="description" className="font-body text-(length:--text-xs) text-(--bk-muted-foreground)">
          {description}
        </p>
      ) : null}
      {displayError ? (
        <p role="alert" data-slot="error" className="font-body text-(length:--text-xs) text-destructive">
          {displayError}
        </p>
      ) : null}
    </div>
  );
}

FileUpload.displayName = "FileUpload";
