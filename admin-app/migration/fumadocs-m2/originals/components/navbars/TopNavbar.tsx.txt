import type { ReactNode } from "react";
import { type GridButtonItem, GridButtons } from "./GridButtons";
import { LogoPill } from "./LogoPill";
import { NavButton } from "./NavButton";
import { SearchBar } from "./SearchBar";
import type { TopNavAction, TopNavItem } from "./types";

export type TopNavbarProps = {
  brandLabel?: string;
  brandHref?: string;
  logo?: ReactNode;
  searchPlaceholder?: string;
  searchValue?: string;
  defaultSearchValue?: string;
  onSearchChange?: (value: string) => void;
  onSearch?: (value: string) => void;
  gridItems?: readonly GridButtonItem<string>[];
  gridValue?: string;
  onGridChange?: (value: string) => void;
  navItems?: readonly TopNavItem[];
  activeNav?: string;
  onNavSelect?: (value: string) => void;
  secondaryAction?: TopNavAction;
  primaryAction?: TopNavAction;
  className?: string;
};

function Action({ action }: { action: TopNavAction }) {
  const classes = [
    "ap-button",
    action.variant === "primary"
      ? "ap-button--primary"
      : "ap-button--secondary",
  ].join(" ");
  if (action.href) {
    return (
      <a className={classes} href={action.href} onClick={action.onClick}>
        {action.label}
      </a>
    );
  }
  return (
    <button className={classes} type="button" onClick={action.onClick}>
      {action.label}
    </button>
  );
}

export function TopNavbar({
  brandLabel = "Admin Portal",
  brandHref,
  logo,
  searchPlaceholder = "Search documentation",
  searchValue,
  defaultSearchValue,
  onSearchChange,
  onSearch,
  gridItems = [],
  gridValue,
  onGridChange,
  navItems = [],
  activeNav,
  onNavSelect,
  secondaryAction,
  primaryAction,
  className = "",
}: TopNavbarProps) {
  const classes = ["ap-topnav", className].filter(Boolean).join(" ");
  const currentGridValue = gridValue ?? gridItems[0]?.value ?? "";

  return (
    <header className={classes}>
      <div className="ap-container ap-topnav__inner">
        <div className="ap-topnav__brand">
          <LogoPill label={brandLabel} logo={logo} href={brandHref} />
        </div>
        <div className="ap-topnav__search">
          <SearchBar
            value={searchValue}
            defaultValue={defaultSearchValue}
            onValueChange={onSearchChange}
            onSearch={onSearch}
            placeholder={searchPlaceholder}
          />
        </div>
        <div className="ap-topnav__controls">
          {gridItems.length ? (
            <GridButtons
              items={gridItems}
              value={currentGridValue}
              onChange={(value) => onGridChange?.(value)}
            />
          ) : null}
          {navItems.length ? (
            <div className="ap-topnav__nav">
              {navItems.map((item) => (
                <NavButton
                  key={item.value}
                  label={item.label}
                  icon={item.icon}
                  active={activeNav === item.value}
                  onClick={() => onNavSelect?.(item.value)}
                />
              ))}
            </div>
          ) : null}
        </div>
        {secondaryAction || primaryAction ? (
          <div className="ap-topnav__actions">
            {secondaryAction ? <Action action={secondaryAction} /> : null}
            {primaryAction ? <Action action={primaryAction} /> : null}
          </div>
        ) : null}
      </div>
    </header>
  );
}
