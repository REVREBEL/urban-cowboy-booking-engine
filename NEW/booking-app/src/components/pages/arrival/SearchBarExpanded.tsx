import React, { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { IconSearch } from "@tabler/icons-react";
import { Button } from "@primitives";
import { cn } from "@lib/utils";
import { DateSearchDropdown } from "./DateSearchDropdown";
import { SearchBarPromoDropdown } from "./SearchBarPromoDropdown";

export type SearchBarExpandedVariant = "circle" | "square";
export type ActiveDropdownSection = "property" | "dates" | "guests" | "promo" | null;

export interface SearchBarExpandedValues {
  property: string;
  checkInDate: string;
  checkOutDate: string;
  guests: number | string;
  promoCode: string;
}

export interface SearchBarExpandedProps {
  variant?: SearchBarExpandedVariant;
  values?: SearchBarExpandedValues;
  initialValues?: Partial<SearchBarExpandedValues>;
  dropdownVisible?: boolean;
  activeSection?: ActiveDropdownSection;
  onSectionClick?: (section: ActiveDropdownSection) => void;
  onSearch?: (values: SearchBarExpandedValues) => Promise<void> | void;
  buttonSlot?: ReactNode;
  showSearchButton?: boolean;
  dropdownSlot?: ReactNode;
  promoTriggerRef?: RefObject<HTMLButtonElement | null>;
  dropdownPlacement?: "above" | "below";
  /** Keep an above-the-bar dropdown within the available viewport without moving its bottom anchor. */
  constrainAboveToViewport?: boolean;
  isLoading?: boolean;
  className?: string;
}

function injectDropdownTriggerRef(
  node: ReactNode,
  triggerRef: RefObject<HTMLElement | null>,
): ReactNode {
  return React.Children.map(node, (child) => {
    if (!React.isValidElement(child)) return child;

    if (child.type === SearchBarPromoDropdown || child.type === DateSearchDropdown) {
      return React.cloneElement(
        child as React.ReactElement<{ triggerRef?: RefObject<HTMLElement | null> }>,
        { triggerRef },
      );
    }

    const element = child as React.ReactElement<{ children?: ReactNode }>;
    if (element.props.children === undefined) return child;

    return React.cloneElement(
      element,
      undefined,
      injectDropdownTriggerRef(element.props.children, triggerRef),
    );
  });
}

function properCase(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(
      /(^|[\s-])([a-z])/g,
      (_match, prefix: string, letter: string) => `${prefix}${letter.toLocaleUpperCase()}`,
    );
}

interface SearchSectionProps {
  label: string;
  value: ReactNode;
  section: Exclude<ActiveDropdownSection, null>;
  activeSection: ActiveDropdownSection;
  onClick: (section: Exclude<ActiveDropdownSection, null>) => void;
}

const SearchSection = React.forwardRef<HTMLButtonElement, SearchSectionProps>(
  ({ label, value, section, activeSection, onClick }, ref) => {
    const active = activeSection === section;
    return (
      <Button
        ref={ref}
        type="button"
        variant="transparent"
        color="dark"
        size="sm"
        fullWidth
        aria-expanded={active}
        onClick={() => onClick(section)}
        className="group relative min-h-16 justify-start! rounded-none! border-0! px-4! py-2! text-left! normal-case! tracking-normal! focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent md:min-h-14.5"
      >
        <span className="flex min-w-0 flex-1 flex-col items-start justify-center">
          <span className="font-label text-xs font-normal uppercase leading-4 tracking-wider text-card-foreground/65">
            {label}
          </span>
          <span className="mt-0.5 block max-w-full truncate font-body text-sm font-normal leading-5 text-card-foreground">
            {value}
          </span>
        </span>
        <span
          aria-hidden="true"
          className={cn(
            "absolute bottom-1.5 left-4 right-4 h-0.5 origin-left bg-accent transition-transform",
            active ? "scale-x-100" : "scale-x-0 group-hover:scale-x-100",
          )}
        />
      </Button>
    );
  },
);

SearchSection.displayName = "SearchSection";

export function SearchBarExpanded({
  variant = "circle",
  values: controlledValues,
  initialValues,
  dropdownVisible = false,
  activeSection: controlledActiveSection,
  onSectionClick,
  onSearch,
  buttonSlot,
  showSearchButton = true,
  dropdownSlot,
  promoTriggerRef: externalPromoTriggerRef,
  dropdownPlacement = "below",
  constrainAboveToViewport = false,
  isLoading = false,
  className,
}: SearchBarExpandedProps) {
  const [internalValues] = useState<SearchBarExpandedValues>({
    property: initialValues?.property ?? "Catskills",
    checkInDate: initialValues?.checkInDate ?? "Add dates",
    checkOutDate: initialValues?.checkOutDate ?? "Add dates",
    guests: initialValues?.guests ?? "2 adults",
    promoCode: initialValues?.promoCode ?? "Add promo",
  });
  const [internalActiveSection, setInternalActiveSection] = useState<ActiveDropdownSection>(null);
  const searchBarRef = useRef<HTMLDivElement>(null);
  const datesTriggerRef = useRef<HTMLButtonElement>(null);
  const internalPromoTriggerRef = useRef<HTMLButtonElement>(null);
  const promoTriggerRef = externalPromoTriggerRef ?? internalPromoTriggerRef;
  const [availableAbove, setAvailableAbove] = useState<number | null>(null);

  const currentValues = controlledValues ?? internalValues;
  const controlledSection = controlledActiveSection !== undefined;
  const currentActiveSection = controlledSection ? controlledActiveSection : internalActiveSection;

  useLayoutEffect(() => {
    if (!constrainAboveToViewport || dropdownPlacement !== "above" || !currentActiveSection) return;
    const update = () => {
      const top = searchBarRef.current?.getBoundingClientRect().top;
      if (top === undefined) return;
      const next = Math.max(160, Math.floor(top - 80));
      setAvailableAbove((previous) => (previous === next ? previous : next));
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [constrainAboveToViewport, dropdownPlacement, currentActiveSection]);

  const rounded = variant === "circle" ? "rounded-card md:rounded-full" : "rounded-field";

  const toggleSection = (section: Exclude<ActiveDropdownSection, null>) => {
    const next = currentActiveSection === section ? null : section;
    if (!controlledSection) setInternalActiveSection(next);
    onSectionClick?.(next);
  };

  const dateValue =
    currentValues.checkInDate === "Add dates" && currentValues.checkOutDate === "Add dates"
      ? "Add dates"
      : `${currentValues.checkInDate} — ${currentValues.checkOutDate}`;

  return (
    <div ref={searchBarRef} className={cn("relative w-full max-w-264.25", className)}>
      <div
        role="search"
        aria-label="Expanded accommodation search bar"
        className={cn(
          "grid w-full grid-cols-1 overflow-hidden border-(length:--bk-button-border-width) border-(--bk-border) bg-card p-2 text-card-foreground shadow-md md:items-center md:overflow-visible md:p-1.5 md:pl-4",
          rounded,
          showSearchButton
            ? "md:grid-cols-[minmax(150px,1fr)_minmax(280px,1.65fr)_minmax(125px,.72fr)_minmax(125px,.72fr)_auto]"
            : "md:grid-cols-[minmax(150px,1fr)_minmax(280px,1.65fr)_minmax(125px,.72fr)_minmax(125px,.72fr)]",
        )}
      >
        <div className="border-b border-(--bk-border)/30 md:border-b-0 md:border-r">
          <SearchSection
            label="Property"
            value={properCase(currentValues.property)}
            section="property"
            activeSection={currentActiveSection}
            onClick={toggleSection}
          />
        </div>
        <div className="border-b border-(--bk-border)/30 md:border-b-0 md:border-r">
          <SearchSection
            ref={datesTriggerRef}
            label="When"
            value={dateValue}
            section="dates"
            activeSection={currentActiveSection}
            onClick={toggleSection}
          />
        </div>
        <div className="border-b border-(--bk-border)/30 md:border-b-0 md:border-r">
          <SearchSection
            label="Guests"
            value={currentValues.guests}
            section="guests"
            activeSection={currentActiveSection}
            onClick={toggleSection}
          />
        </div>
        <div className="border-b border-(--bk-border)/30 md:border-b-0 md:border-r">
          <SearchSection
            ref={promoTriggerRef}
            label="Promo"
            value={currentValues.promoCode || "Add promo"}
            section="promo"
            activeSection={currentActiveSection}
            onClick={toggleSection}
          />
        </div>
        {showSearchButton && (
          <div className="flex justify-end p-1.5 md:pl-3">
            {buttonSlot ?? (
              <Button
                type="button"
                variant="filled"
                color="smoke"
                size="lg"
                rounded={variant === "circle"}
                loading={isLoading}
                aria-label="Search accommodations"
                trailingIcon={<IconSearch className="size-4" />}
                onClick={() => !isLoading && onSearch?.(currentValues)}
              >
                Search
              </Button>
            )}
          </div>
        )}
      </div>

      {(dropdownVisible || dropdownSlot) && dropdownSlot && (
        <div
          className={
            dropdownPlacement === "above"
              ? cn(
                  "absolute bottom-full left-0 right-0 z-50 mb-3",
                  constrainAboveToViewport && "overflow-y-auto overscroll-contain rounded-3xl",
                )
              : "absolute left-0 right-0 top-full z-50 mt-3"
          }
          style={
            constrainAboveToViewport && dropdownPlacement === "above" && availableAbove !== null
              ? { maxHeight: availableAbove }
              : undefined
          }
        >
          {currentActiveSection === "promo" || currentActiveSection === "dates"
            ? injectDropdownTriggerRef(
                dropdownSlot,
                currentActiveSection === "dates" ? datesTriggerRef : promoTriggerRef,
              )
            : dropdownSlot}
        </div>
      )}
    </div>
  );
}
