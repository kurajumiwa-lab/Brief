import { BadgeCheck, Clock, Flame, MapPin } from "lucide-react";
import Badge from "@/components/ui/Badge";
import { cn } from "@/lib/utils";

/**
 * THE FOUR BADGES A BUSINESS PAGE CAN CARRY.
 *
 * Every one of them is the server's answer to a question, never the page's own
 * claim: `verified` is a licence or registration an operator has checked,
 * `popular` is a follower count that travels with the badge, `near_you` is a
 * distance inside the radius the visitor chose, and `open_now` is read from
 * the hours the page published.
 *
 * A page with no hours is not "closed" — it says nothing, so it gets no badge.
 */

const BADGES = {
  verified: {
    label: "Verified",
    Icon: BadgeCheck,
    variant: "brand",
    hint: "A licence or registration an operator has checked.",
  },
  popular: {
    label: "Popular",
    Icon: Flame,
    variant: "amber",
    hint: "Followed by people on Wasta.",
  },
  near_you: {
    label: "Near you",
    Icon: MapPin,
    variant: "blue",
    hint: "Inside the radius you are looking with.",
  },
  open_now: {
    label: "Open now",
    Icon: Clock,
    variant: "brand",
    hint: "Open at this moment, by the hours on the page.",
  },
};

export default function BusinessBadges({ badges = [], followers = 0, className }) {
  const shown = (Array.isArray(badges) ? badges : []).filter((name) => BADGES[name]);
  if (shown.length === 0) return null;
  return (
    <span className={cn("flex flex-wrap gap-1.5", className)} data-testid="business-badges">
      {shown.map((name) => {
        const { label, Icon, variant, hint } = BADGES[name];
        // The word "Popular" on its own is a claim; the number is the evidence.
        const text = name === "popular" && followers > 0 ? `${label} · ${followers}` : label;
        return (
          <Badge
            key={name}
            variant={variant}
            size="sm"
            title={name === "popular" && followers > 0 ? `${followers} followers. ${hint}` : hint}
            data-badge={name}
          >
            <Icon size={12} aria-hidden="true" />
            {text}
          </Badge>
        );
      })}
    </span>
  );
}
