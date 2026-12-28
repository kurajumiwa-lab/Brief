import { NavLink } from "react-router-dom";

const DESTINATIONS = [
  { to: "/magazine", label: "Home", end: true },
  { to: "/magazine/discover", label: "Discover" },
  { to: "/magazine/saved", label: "Saved" },
  { to: "/magazine/writers", label: "Writers" },
  { to: "/magazine/account", label: "My Account" },
];

/** One magazine-owned navigation system, shared by every editorial surface. */
export default function EditorialNav({ light = false }) {
  return (
    <nav
      aria-label="Magazine"
      className={`flex flex-wrap items-center gap-1 ${light ? "text-magazine-cream" : "text-magazine-forest"}`}
      data-testid="editorial-nav"
    >
      {DESTINATIONS.map((destination) => (
        <NavLink
          key={destination.to}
          to={destination.to}
          end={destination.end}
          className={({ isActive }) => `ds-focus min-h-11 rounded-full px-3 py-2 text-2xs font-bold transition-colors ${
            isActive
              ? light ? "bg-magazine-cream text-magazine-dark" : "bg-magazine-forest text-white"
              : light ? "text-magazine-cream/80 hover:bg-white/10 hover:text-white" : "hover:bg-magazine-forest/10"
          }`}
        >
          {destination.label}
        </NavLink>
      ))}
    </nav>
  );
}
