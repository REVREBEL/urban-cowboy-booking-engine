import * as React from "react";
import { OTPInput, OTPInputContext } from "input-otp";
import { IconMinus } from "@tabler/icons-react";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export type InputOTPProps = React.ComponentProps<typeof OTPInput> & {
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  groupSize?: number;
  containerClassName?: string;
  fieldClassName?: string;
};

export function InputOTP({
  id,
  maxLength,
  label,
  description,
  error,
  groupSize,
  className,
  containerClassName,
  fieldClassName,
  children,
  render,
  "aria-invalid": ariaInvalidProp,
  "aria-describedby": ariaDescribedByProp,
  ...props
}: InputOTPProps) {
  const generatedId = React.useId();
  const otpId = id ?? generatedId;
  const descriptionId = description ? `${otpId}-description` : undefined;
  const errorId = error ? `${otpId}-error` : undefined;
  const isInvalid = Boolean(error) || ariaInvalidProp === true || ariaInvalidProp === "true";

  const describedBy = joinClasses(ariaDescribedByProp, descriptionId, errorId) || undefined;

  const autoSlots = React.useMemo(() => {
    if (children || render) {
      return null;
    }
    const indices = Array.from({ length: maxLength }, (_, i) => i);
    if (!groupSize || groupSize <= 0 || groupSize >= maxLength) {
      return (
        <InputOTPGroup>
          {indices.map((idx) => (
            <InputOTPSlot key={idx} index={idx} />
          ))}
        </InputOTPGroup>
      );
    }
    const chunks: number[][] = [];
    for (let i = 0; i < indices.length; i += groupSize) {
      chunks.push(indices.slice(i, i + groupSize));
    }
    return chunks.map((chunk, chunkIdx) => (
      <React.Fragment key={chunkIdx}>
        {chunkIdx > 0 ? <InputOTPSeparator /> : null}
        <InputOTPGroup>
          {chunk.map((idx) => (
            <InputOTPSlot key={idx} index={idx} />
          ))}
        </InputOTPGroup>
      </React.Fragment>
    ));
  }, [children, groupSize, maxLength, render]);

  const sharedOtpProps = {
    id: otpId,
    maxLength,
    "data-slot": "input-otp",
    "aria-invalid": isInvalid || undefined,
    "aria-describedby": describedBy,
    containerClassName: joinClasses(
      "group/otp flex items-center gap-2 has-[:disabled]:opacity-55",
      containerClassName,
    ),
    className: joinClasses("disabled:cursor-not-allowed", className),
  };

  const otpControl = render ? (
    <OTPInput
      {...sharedOtpProps}
      {...(props as Omit<React.ComponentProps<typeof OTPInput>, "children" | "render" | "maxLength">)}
      render={render}
    />
  ) : (
    <OTPInput
      {...sharedOtpProps}
      {...(props as Omit<React.ComponentProps<typeof OTPInput>, "children" | "render" | "maxLength">)}
    >
      {children ?? autoSlots}
    </OTPInput>
  );

  if (!label && !description && !error) {
    return otpControl;
  }

  return (
    <div
      data-slot="input-otp-field"
      className={joinClasses("flex flex-col gap-(--bk-form-label-gap)", fieldClassName)}
    >
      {label ? (
        <label
          htmlFor={otpId}
          data-slot="label"
          className="font-label text-sm font-medium text-foreground"
        >
          {label}
          {props.required ? (
            <span aria-hidden="true" className="ml-1 text-destructive">
              *
            </span>
          ) : null}
        </label>
      ) : null}
      {otpControl}
      {description ? (
        <p
          id={descriptionId}
          data-slot="description"
          className="font-body text-xs text-(--bk-muted-foreground)"
        >
          {description}
        </p>
      ) : null}
      {error ? (
        <p
          id={errorId}
          role="alert"
          data-slot="error"
          className="font-body text-xs text-destructive"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

export interface InputOTPGroupProps extends React.ComponentProps<"div"> {}

export function InputOTPGroup({ className, ...props }: InputOTPGroupProps) {
  return (
    <div
      data-slot="input-otp-group"
      className={joinClasses("flex items-center", className)}
      {...props}
    />
  );
}

export interface InputOTPSlotProps extends React.ComponentProps<"div"> {
  index: number;
}

export function InputOTPSlot({ index, className, ...props }: InputOTPSlotProps) {
  const inputOTPContext = React.useContext(OTPInputContext);
  const slot = inputOTPContext?.slots[index];
  const char = slot?.char ?? null;
  const placeholderChar = slot?.placeholderChar ?? null;
  const hasFakeCaret = slot?.hasFakeCaret ?? false;
  const isActive = slot?.isActive ?? false;

  return (
    <div
      data-slot="input-otp-slot"
      data-active={isActive ? "" : undefined}
      className={joinClasses(
        "relative flex h-(--bk-control-height) w-10 items-center justify-center border-y-(length:--bk-input-border-width) border-r-(length:--bk-input-border-width) border-input bg-background font-number text-base font-medium text-foreground shadow-2xs transition-[border-color,box-shadow] duration-150 first:rounded-l-input-sm first:border-l-(length:--bk-input-border-width) last:rounded-r-input-sm group-has-[[aria-invalid=true]]/otp:border-destructive data-[active]:z-10 data-[active]:border-ring data-[active]:ring-2 data-[active]:ring-ring/40",
        className,
      )}
      {...props}
    >
      {char ?? (
        placeholderChar ? (
          <span className="text-(--bk-muted-foreground) opacity-50">{placeholderChar}</span>
        ) : null
      )}
      {hasFakeCaret ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div className="h-4 w-px animate-pulse bg-foreground" />
        </div>
      ) : null}
    </div>
  );
}

export interface InputOTPSeparatorProps extends React.ComponentProps<"div"> {}

export function InputOTPSeparator({ className, children, ...props }: InputOTPSeparatorProps) {
  return (
    <div
      role="separator"
      data-slot="input-otp-separator"
      className={joinClasses("flex items-center text-(--bk-muted-foreground)", className)}
      {...props}
    >
      {children ?? <IconMinus aria-hidden="true" className="size-4" />}
    </div>
  );
}

InputOTP.displayName = "InputOTP";
InputOTPGroup.displayName = "InputOTPGroup";
InputOTPSlot.displayName = "InputOTPSlot";
InputOTPSeparator.displayName = "InputOTPSeparator";
