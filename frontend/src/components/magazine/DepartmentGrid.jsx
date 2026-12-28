import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { MAGAZINE_DEPARTMENTS } from "@/lib/magazine";

/** Only canonical departments with real backend routes are rendered. */
export default function DepartmentGrid({ items = [] }) {
  return (
    <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="department-grid">
      {MAGAZINE_DEPARTMENTS.map((department) => {
        const count = items.filter((item) => item.department === department.key).length;
        return (
          <Link
            key={department.key}
            to={`/magazine/department/${department.key}`}
            className={`group flex min-h-36 flex-col justify-between rounded-2xl p-4 transition-transform duration-200 hover:-translate-y-0.5 ${department.key === "culture" ? "bg-magazine-earth text-magazine-charcoal" : department.className}`}
          >
            <span className="flex items-start justify-between gap-2 font-display text-xl font-semibold leading-tight">
              {department.shortName}<ArrowUpRight size={15} className="shrink-0 opacity-60" aria-hidden="true" />
            </span>
            <span className={`text-2xs leading-snug ${department.key === "culture" ? "text-magazine-charcoal" : "text-current"}`}>
              {count > 0 ? "Published in this desk" : department.tagline}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
