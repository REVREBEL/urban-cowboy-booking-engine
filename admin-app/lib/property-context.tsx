"use client";

import * as React from "react";
import {
  PORTFOLIO_PROPERTIES,
  type PropertyScope,
} from "./blueprint-nav.ts";

export interface AdminPropertyContextValue {
  /** Currently selected portfolio property scope */
  readonly currentProperty: PropertyScope;
  /** Property ID string e.g. 'all', 'catskills', 'nashville' */
  readonly currentPropertyId: string;
  /** Update the active property scope */
  readonly setPropertyId: (id: string) => void;
  /** Authorized property scope for the session, or null if portfolio-wide */
  readonly authorizedPropertyId: string | null;
  /**
   * Whether multi-property tenant switching is actively authorized and
   * delivered (delivered under COW-144). If false, switching is locked
   * to the authorized tenant context.
   */
  readonly isSwitchingDelivered: boolean;
}

const AdminPropertyContext = React.createContext<AdminPropertyContextValue | null>(null);

export interface AdminPropertyProviderProps {
  readonly children: React.ReactNode;
  readonly initialPropertyId?: string;
  readonly authorizedPropertyId?: string | null;
  readonly isSwitchingDelivered?: boolean;
  readonly onPropertyChange?: (property: PropertyScope) => void;
}

export function AdminPropertyProvider({
  children,
  initialPropertyId = "all",
  authorizedPropertyId = null,
  isSwitchingDelivered = true,
  onPropertyChange,
}: AdminPropertyProviderProps) {
  const effectiveInitial =
    authorizedPropertyId && authorizedPropertyId !== "all"
      ? authorizedPropertyId
      : initialPropertyId;

  const [currentPropertyId, setCurrentPropertyId] = React.useState<string>(effectiveInitial);

  // Synchronize currentPropertyId if authorizedPropertyId changes while mounted (resolves stale selection)
  React.useEffect(() => {
    if (authorizedPropertyId && authorizedPropertyId !== "all") {
      setCurrentPropertyId(authorizedPropertyId);
    }
  }, [authorizedPropertyId]);

  const currentProperty = React.useMemo(() => {
    return (
      PORTFOLIO_PROPERTIES.find((p) => p.id === currentPropertyId) ??
      PORTFOLIO_PROPERTIES[0]
    );
  }, [currentPropertyId]);

  const setPropertyId = React.useCallback(
    (id: string) => {
      // Enforce authorized property boundary: reject switching outside authorized scope
      if (
        authorizedPropertyId &&
        authorizedPropertyId !== "all" &&
        id !== authorizedPropertyId
      ) {
        return;
      }
      const target =
        PORTFOLIO_PROPERTIES.find((p) => p.id === id) ?? PORTFOLIO_PROPERTIES[0];
      setCurrentPropertyId(target.id);
      onPropertyChange?.(target);
    },
    [authorizedPropertyId, onPropertyChange],
  );

  const value = React.useMemo<AdminPropertyContextValue>(
    () => ({
      currentProperty,
      currentPropertyId,
      setPropertyId,
      authorizedPropertyId,
      isSwitchingDelivered,
    }),
    [currentProperty, currentPropertyId, setPropertyId, authorizedPropertyId, isSwitchingDelivered],
  );

  return (
    <AdminPropertyContext.Provider value={value}>
      {children}
    </AdminPropertyContext.Provider>
  );
}

export function useAdminProperty(): AdminPropertyContextValue {
  const ctx = React.useContext(AdminPropertyContext);
  if (!ctx) {
    // Graceful fallback if rendered outside provider (e.g. standalone test)
    const fallback = PORTFOLIO_PROPERTIES[0];
    return {
      currentProperty: fallback,
      currentPropertyId: fallback.id,
      setPropertyId: () => {},
      authorizedPropertyId: null,
      isSwitchingDelivered: true,
    };
  }
  return ctx;
}
