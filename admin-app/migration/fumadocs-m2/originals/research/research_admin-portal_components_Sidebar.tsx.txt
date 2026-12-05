import { Menu, MenuExpander, MenuHeader, MenuItem, MenuList } from "./Menu";
import { NavButton } from "./NavButton";
import type { SidebarGroup, SidebarLink, SidebarSection } from "./types";

export type SidebarProps = {
  sections: readonly SidebarSection[];
  quickLinks?: readonly SidebarLink[];
  activeHref?: string;
  onNavigate?: (href: string) => void;
  footerLinks?: readonly SidebarLink[];
  label?: string;
  className?: string;
};

function isGroup(item: SidebarSection["items"][number]): item is SidebarGroup {
  return item.type === "group";
}

export function Sidebar({
  sections,
  quickLinks = [],
  activeHref,
  onNavigate,
  footerLinks = [],
  label = "Sidebar navigation",
  className = "",
}: SidebarProps) {
  const classes = ["ap-sidebar", className].filter(Boolean).join(" ");

  return (
    <aside className={classes} aria-label={label}>
      <div className="ap-sidebar__inner">
        <div className="ap-sidebar__scroll ap-scroll-y">
          <Menu label={label}>
            {quickLinks.length ? (
              <section>
                <MenuHeader>Quick links</MenuHeader>
                <MenuList>
                  {quickLinks.map((link) => (
                    <MenuItem key={link.href}>
                      <NavButton
                        label={link.label}
                        href={link.href}
                        icon={link.icon}
                        active={activeHref === link.href}
                        onClick={() => onNavigate?.(link.href)}
                      />
                    </MenuItem>
                  ))}
                </MenuList>
              </section>
            ) : null}
            {sections.map((section) => (
              <section key={section.title}>
                <MenuHeader>{section.title}</MenuHeader>
                <MenuList>
                  {section.items.map((item) => {
                    if (isGroup(item)) {
                      const containsActive = Boolean(
                        activeHref &&
                          item.items.some((link) => link.href === activeHref),
                      );
                      return (
                        <MenuExpander
                          key={item.label}
                          label={item.label}
                          icon={item.icon}
                          defaultExpanded={containsActive}
                        >
                          <MenuList>
                            {item.items.map((link) => (
                              <MenuItem key={link.href}>
                                <NavButton
                                  label={link.label}
                                  href={link.href}
                                  icon={link.icon}
                                  active={activeHref === link.href}
                                  onClick={() => onNavigate?.(link.href)}
                                />
                              </MenuItem>
                            ))}
                          </MenuList>
                        </MenuExpander>
                      );
                    }
                    return (
                      <MenuItem key={item.href}>
                        <NavButton
                          label={item.label}
                          href={item.href}
                          icon={item.icon}
                          active={activeHref === item.href}
                          onClick={() => onNavigate?.(item.href)}
                        />
                      </MenuItem>
                    );
                  })}
                </MenuList>
              </section>
            ))}
          </Menu>
        </div>
        {footerLinks.length ? (
          <div className="ap-sidebar__footer">
            <MenuList>
              {footerLinks.map((link) => (
                <MenuItem key={link.href}>
                  <NavButton
                    label={link.label}
                    href={link.href}
                    icon={link.icon}
                    active={activeHref === link.href}
                    onClick={() => onNavigate?.(link.href)}
                  />
                </MenuItem>
              ))}
            </MenuList>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
