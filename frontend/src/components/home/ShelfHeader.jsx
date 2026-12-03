import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";

/**
 * THE ONE SHELF HEADING.
 *
 * The third design review's core ask is that Home stop being a set of competing
 * dashboards and start being a collection of shelves. A shelf is a group of
 * related content under one heading, and the heading has one job: say what the
 * shelf is, and give one way out of it.
 *
 * So there is exactly one shape on Home, and it is this:
 *
 *   EYEBROW          the shelf's purpose, in one or two words ("Within reach")
 *   TITLE            what is on it ("Goods, services and rentals")
 *   SENTENCE         one line, and only when it adds something the title does
 *                    not — "Nearest first. Nothing here is paid placement."
 *   SEE ALL →        the complete shelf, on the right, always the same words
 *
 * What it deliberately does not do:
 *
 *   · it never prints a second explanation under a title that already explains;
 *   · it never uses a different label for the same action — "See all" means
 *     "open the complete shelf" everywhere, and nothing else uses those words;
 *   · it never centres, no matter how wide the row is, because a shelf that
 *     moves its own heading left-to-right down the page reads as a different
 *     kind of section each time.
 *
 * `tone="inverse"` is for the one shelf that sits on a forest surface: the
 * heading inverts, the shape does not.
 */
export default function ShelfHeader({
  id,
  eyebrow,
  title,
  sentence,
  to,
  linkLabel = "See all",
  tone = "default",
  className = "",
}) {
  const inverse = tone === "inverse";
  return (
    <div className={`flex items-end justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        {eyebrow && (
          <p className={`text-micro font-bold uppercase tracking-[0.14em] ${inverse ? "text-gold-300" : "text-ink-4"}`}>
            {eyebrow}
          </p>
        )}
        <h2
          id={id}
          className={`mt-1 text-xl font-extrabold leading-snug tracking-tight sm:text-2xl ${inverse ? "text-white" : "text-ink-1"}`}
        >
          {title}
        </h2>
        {sentence && (
          <p className={`mt-1 max-w-xl text-xs leading-relaxed ${inverse ? "text-white/85" : "text-ink-3"}`}>
            {sentence}
          </p>
        )}
      </div>
      {to && (
        <Link
          to={to}
          className={`inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-1 text-xs font-bold transition-colors ${
            inverse
              ? "text-white hover:text-gold-200"
              : "text-brand-700 hover:text-brand-800 dark:text-brand-300"
          }`}
        >
          {linkLabel}
          <ArrowRight size={13} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
