"use client";

import * as React from "react";
import { ChevronsUpDown, Check, Building, Globe } from "lucide-react";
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
import { cn } from "../../lib/utils.ts";

export interface PropertySelectorProps {
  currentPropertyId?: string;
  onPropertyChange?: (property: PropertyScope) => void;
  className?: string;
}

export function PropertySelector({
  currentPropertyId = "all",
  onPropertyChange,
  className,
}: PropertySelectorProps) {
  const [selectedId, setSelectedId] = React.useState<string>(currentPropertyId);

  React.useEffect(() => {
    setSelectedId(currentPropertyId);
  }, [currentPropertyId]);

  const currentProperty =
    PORTFOLIO_PROPERTIES.find((p) => p.id === selectedId) ??
    PORTFOLIO_PROPERTIES[0];

  const handleSelect = (property: PropertyScope) => {
    setSelectedId(property.id);
    onPropertyChange?.(property);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="default"
          role="combobox"
          aria-label="Select property scope"
          className={cn(
            "flex h-9 w-full min-w-[200px] items-center justify-between gap-2 px-3 text-left font-normal text-foreground sm:w-auto",
            className,
          )}
        >
          <div className="flex items-center gap-2 truncate">
            {currentProperty.isPortfolio ? (
              <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
            ) : (
              <Building className="h-4 w-4 shrink-0 text-muted-foreground" />
            )}
            <div className="flex flex-col truncate text-left">
              <span className="truncate text-xs font-semibold leading-tight">
                {currentProperty.shortName}
              </span>
              <span className="truncate text-[10px] text-muted-foreground">
                {currentProperty.location}
              </span>
            </div>
          </div>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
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
