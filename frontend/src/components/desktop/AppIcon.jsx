import { cn } from "@/lib/utils";

/**
 * THE APPLICATION BADGE — one squircle, one gradient, one glyph.
 *
 * Every window, everywhere (home tiles, the rail, the drawer grid, the open
 * window's title bar) draws its identity through this one shape, so the
 * product reads as one desktop. `tint` is the window's Tailwind gradient
 * string from config/windows.js — never a colour invented at a call site.
 */
export default function AppIcon({
  icon: Icon,
  tint = "from-brand-600 to-brand-500",
  size = "md",
  className = "",
  iconSize,
}) {
  const sizes = {
    sm: "h-9 w-9 rounded-xl",
    md: "h-14 w-14",
    lg: "h-[4.5rem] w-[4.5rem]",
  };
  const glyph = {
    sm: 17,
    md: 24,
    lg: 32,
  };
  return (
    <span
      aria-hidden="true"
      className={cn(
        "desk-icon bg-gradient-to-br",
        tint,
        sizes[size] || sizes.md,
        className,
      )}
    >
      <Icon size={iconSize || glyph[size] || glyph.md} strokeWidth={1.9} />
    </span>
  );
}
