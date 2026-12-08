"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type AdminNavItem = {
  id: string;
  label: string;
  description: string;
  href: string;
};

/** Preview fixture derived from Admin-Portal.md; the production data source is supplied in Stage 5. */
export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  {
    id: "collection",
    label: "The Collection",
    description:
      "Manage your properties, define their spaces and showcase what makes each destination distinctive.",
    href: "/admin/collection",
  },
  {
    id: "stay",
    label: "Stay",
    description:
      "Shape how guests discover, explore and choose their accommodations.",
    href: "/admin/stay",
  },
  {
    id: "commercial",
    label: "Commercial Engine",
    description:
      "Fine-tune how you sell, what you offer and how you turn booking opportunities into revenue.",
    href: "/admin/commercial",
  },
  {
    id: "eat-drink",
    label: "Eat & Drink",
    description:
      "Showcase your outlets, curate menus and give guests a taste of what's waiting for them.",
    href: "/admin/eat-drink",
  },
  {
    id: "content",
    label: "Content Studio",
    description:
      "Curate the words, visuals and design that shape your digital guest experience.",
    href: "/admin/content",
  },
  {
    id: "experiences",
    label: "Experiences",
    description:
      "Give guests more reasons to visit, explore and stay a little longer.",
    href: "/admin/experiences",
  },
  {
    id: "signals",
    label: "Signals",
    description:
      "Decode performance, understand guest behavior and uncover opportunities hiding in the data.",
    href: "/admin/signals",
  },
  {
    id: "controls",
    label: "Controls",
    description:
      "Manage access, configure the engine, track changes and keep connected systems working together.",
    href: "/admin/controls",
  },
];

export function AdminNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Admin sections"
      className="border-b border-(--ap-border-subtle)"
    >
      <ul className="mx-auto flex max-w-6xl flex-wrap gap-1 px-4 py-2">
        {ADMIN_NAV_ITEMS.map((item) => {
          const active = pathname === item.href;
          return (
            <li key={item.id}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`block rounded-ap-pill px-3 py-2 text-sm ${
                  active
                    ? "bg-(--ap-bg-surface-dark) text-(--ap-text-inverse)"
                    : "text-(--ap-text-secondary) hover:bg-(--ap-bg-surface-subtle)"
                }`}
              >
                {item.label}
                <span className="sr-only"> — {item.description}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
