import Link from "next/link";
import { cn } from "@/components/ui";

export interface SubNavItem {
  key: string;
  label: string;
  href: string;
  current: boolean;
}

/**
 * Second menu of a page (campaigns, customers): on large screens a column on the left right
 * next to the main menu, on phones a scrollable row of chips above the content.
 */
export function SubNavLayout({
  label,
  items,
  children,
}: {
  label: string;
  items: SubNavItem[];
  children: React.ReactNode;
}) {
  return (
    <div data-flush className="lg:flex lg:items-start lg:gap-8">
      <nav
        aria-label={label}
        className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6 lg:sticky lg:top-8 lg:mx-0 lg:mb-0 lg:w-52 lg:shrink-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:border-r lg:border-line lg:px-0 lg:pr-4 lg:pb-0"
      >
        {items.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.current ? "page" : undefined}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium whitespace-nowrap lg:rounded-lg lg:border-0 lg:px-3 lg:py-2",
              t.current
                ? "border-ink bg-ink text-paper lg:bg-muted lg:text-ink"
                : "border-line bg-surface text-ink-soft hover:text-ink lg:bg-transparent lg:hover:bg-muted",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <div className="max-w-6xl min-w-0 flex-1">{children}</div>
    </div>
  );
}
