import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

const MEMBER_LINKS = [
  { key: "browse", to: "/soko", label: "Browse" },
  { key: "mine", to: "/soko/mine", label: "My listings" },
  { key: "enquiries", to: "/soko/enquiries", label: "Enquiries" },
  { key: "licences", to: "/soko/licences", label: "Licences" },
  { key: "market", to: "/soko/market", label: "Market read" },
  { key: "new", to: "/soko/new", label: "List something" },
];

const PUBLIC_LINKS = [
  { key: "browse", to: "/soko", label: "Browse" },
  { key: "new", to: "/soko/new", label: "List something" },
];

/**
 * The doors inside Soko.
 *
 * A stranger sees two: the list, and the way to list something (which asks
 * them to sign in on the way). A member sees their own desk as well.
 */
export default function SokoNav({ active = "browse", member = true, className }) {
  const links = member ? MEMBER_LINKS : PUBLIC_LINKS;
  return (
    <nav aria-label="Soko" className={cn("flex flex-wrap gap-1.5", className)}>
      {links.map((link) => {
        const current = link.key === active;
        return (
          <Link
            key={link.key}
            to={link.to}
            aria-current={current ? "page" : undefined}
            className={cn(
              "ds-focus inline-flex min-h-11 items-center rounded-full border px-3.5 text-xs font-semibold transition-colors",
              current
                ? "border-brand-600 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                : "border-edge-2 bg-surface-1 text-ink-2 hover:bg-surface-2"
            )}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
