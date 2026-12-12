"use client";

import * as React from "react";
import { ChevronsUpDown, Check, Building, Globe, Lock } from "lucide-react";
import {
  PORTFOLIO_PROPERTIES,
  type PropertyScope,
} from "../../lib/blueprint-nav.ts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu.tsx";
import { Button } from "./button.tsx";
import { useAdminProperty } from "../../lib/property-context.tsx";
import { cn } from "../../lib/utils.ts";

export interface PropertySelectorProps {
  currentPropertyId?: string;
  onPropertyChange?: (property: PropertyScope) => void;
  disabled?: boolean;
  disabledReason?: string;
  className?: string;
}

export function PropertySelector({
  currentPropertyId,
  onPropertyChange,
  disabled,
  disabledReason,
  className,
}: PropertySelectorProps) {
  const propertyCtx = useAdminProperty();

  const activeId = currentPropertyId ?? propertyCtx.currentPropertyId;
  const isLockedToProperty =
    Boolean(propertyCtx.authorizedPropertyId) &&
    propertyCtx.authorizedPropertyId !== "all";

  const isSwitchingDisabled =
    disabled ?? (!propertyCtx.isSwitchingDelivered || isLockedToProperty);

  const activeDisabledReason =
    disabledReason ||
    (isLockedToProperty
      ? "Property scope locked to authorized property"
      : "Tenant switching locked to authorized property (COW-144)");

  const currentProperty =
    PORTFOLIO_PROPERTIES.find((p) => p.id === activeId) ??
    PORTFOLIO_PROPERTIES[0];

  const handleSelect = (property: PropertyScope) => {
    if (isSwitchingDisabled) return;
    propertyCtx.setPropertyId(property.id);
    onPropertyChange?.(property);
  };

  const triggerButton = (
    <Button
      variant="outline"
      size="default"
      disabled={isSwitchingDisabled}
      aria-label={`Property scope: ${currentProperty.name}`}
      className={cn(
        "flex h-9 w-full min-w-0 max-w-[140px] xs:max-w-[180px] sm:max-w-[220px] shrink items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-3 text-left font-normal text-foreground",
        isSwitchingDisabled && "cursor-not-allowed opacity-80",
        className,
      )}
      title={isSwitchingDisabled ? activeDisabledReason : undefined}
    >
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 truncate">
        {currentProperty.isPortfolio ? (
          <Globe className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 text-muted-foreground" />
        ) : (
          <Building className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 text-muted-foreground" />
        )}
        <div className="flex flex-col truncate text-left min-w-0">
          <span className="truncate text-xs font-semibold leading-tight">
            {currentProperty.shortName}
          </span>
          <span className="truncate text-[10px] text-muted-foreground hidden xs:inline-block">
            {currentProperty.location}
          </span>
        </div>
      </div>
      {isSwitchingDisabled ? (
        <Lock className="ml-1 h-3 w-3 shrink-0 opacity-40" />
      ) : (
        <ChevronsUpDown className="ml-1 h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 opacity-50" />
      )}
    </Button>
  );

  if (isSwitchingDisabled) {
    return triggerButton;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {triggerButton}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-[240px] p-1.5"
      >
        <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
          Property Scope
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {PORTFOLIO_PROPERTIES.map((property) => {
          const isSelected = property.id === currentProperty.id;
          return (
            <DropdownMenuItem
              key={property.id}
              onClick={() => handleSelect(property)}
              className={cn(
                "flex items-center justify-between gap-2 px-2 py-2 text-xs cursor-pointer",
                isSelected && "bg-accent font-medium text-accent-foreground",
              )}
            >
              <div className="flex items-center gap-2 truncate">
                {property.isPortfolio ? (
                  <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
                ) : (
                  <Building className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <div className="flex flex-col truncate">
                  <span className="truncate">{property.name}</span>
                  <span className="text-[10px] text-muted-foreground">
                    {property.location}
                  </span>
                </div>
              </div>
              {isSelected && <Check className="h-4 w-4 shrink-0 text-primary" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
