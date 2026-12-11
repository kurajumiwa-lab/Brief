import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Pencil, Share2, X } from "lucide-react";
import SlideView from "@/components/editions/SlideView";
import { disclosureFor, themeFor } from "@/lib/editions";

/**
 * THE IMMERSIVE VIEWER.
 *
 * One slide at a time, the whole screen, and nothing else: a progress row that
 * says how far in you are, the slide, and a quiet counter. The three ways to
 * move are the three people already have in their thumb — tap the right side
 * to go forward, the left side to go back, or swipe; on a keyboard the arrow
 * keys, and Escape to leave.
 *
 * "Next slide" and "Previous slide" are real buttons, so a screen reader, a
 * keyboard and a test can all reach them. They sit *behind* the slide, and a
 * tap anywhere on the slide is treated as the same gesture: the right two
 * thirds goes forward, the left third goes back. The slide itself stays an
 * ordinary surface — it scrolls when the words are long, its links and players
 * take their own taps, and a drag or a swipe is never mistaken for a tap.
 *
 * `onClose`, `onShare` and `editTo` are optional: the composer renders the same
 * viewer as a preview, with none of the chrome and none of the counters.
 */
export default function EditionViewer({ edition, onClose, onTap, onShare, editTo, className = "" }) {
  const slides = edition.slides || [];
  const count = slides.length;
  const [index, setIndex] = useState(0);
  const theme = themeFor(edition.cover_tone);
  const touch = useRef(null);
  const press = useRef(null);

  const step = useCallback(
    (delta) => setIndex((current) => Math.min(count - 1, Math.max(0, current + delta))),
    [count]
  );

  useEffect(() => {
    if (count === 0) return undefined;
    function onKey(event) {
      // Arrows belong to whatever the person is typing in, if anything.
      const tag = event.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || event.target?.isContentEditable) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        step(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        step(-1);
      } else if (event.key === "Escape" && onClose) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [count, onClose, step]);

  if (count === 0) return null;
  const slide = slides[index];
  const iconButton = `grid h-10 w-10 place-items-center rounded-full transition-colors ${theme.chip}`;

  const onTouchStart = (event) => {
    const point = event.touches[0];
    touch.current = { x: point.clientX, y: point.clientY };
  };
  const onTouchEnd = (event) => {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const point = event.changedTouches[0];
    const dx = point.clientX - start.x;
    const dy = point.clientY - start.y;
    // A swipe is horizontal and deliberate. Anything else is a scroll, a tap
    // or a long press, and must not move the deck.
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
  };

  // A tap on the slide is a tap on the button behind it. Only a clean tap
  // counts: one that did not travel (a drag, a swipe or a text selection), and
  // one that did not land on the slide's own link, player or control.
  const onStageClick = (event) => {
    const start = press.current;
    press.current = null;
    if (event.target.closest("a, button, audio, video, input, select, textarea")) return;
    // A press whose position is known and did not travel. Anything else — a
    // drag, a swipe, a selection, or a press the browser did not measure — is
    // not a tap on the slide.
    if (!start || !Number.isFinite(start.x + start.y)) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) return;
    const box = event.currentTarget.getBoundingClientRect();
    step(event.clientX - box.left < box.width / 3 ? -1 : 1);
  };

  return (
    <div
      className={`relative flex h-full w-full flex-col overflow-hidden touch-pan-y ${theme.stage} ${className}`}
      role="group"
      aria-roledescription="carousel"
      aria-label={edition.title}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <div
        className="z-20 flex gap-1.5 px-3 pt-3"
        role="progressbar"
        aria-label="Slide progress"
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={index + 1}
      >
        {slides.map((_, i) => (
          <span
            key={i}
            className={`h-1 flex-1 rounded-full transition-colors duration-2 ${i <= index ? theme.fill : theme.track}`}
          />
        ))}
      </div>

      <div className="z-20 flex items-center justify-between gap-2 px-3 py-2">
        <p className={`flex min-w-0 items-center gap-2 truncate text-xs font-semibold ${theme.muted}`}>
          <span className="truncate">{edition.publisher?.name}</span>
          <Link
            to="/editions/policies"
            className={`shrink-0 rounded-full px-2 py-0.5 text-2xs font-bold uppercase tracking-[0.1em] ${theme.chip}`}
          >
            {disclosureFor(edition).label}
          </Link>
        </p>
        <div className="flex items-center gap-1">
          {editTo && (
            <Link to={editTo} aria-label="Edit this edition" className={iconButton}>
              <Pencil size={15} aria-hidden="true" />
            </Link>
          )}
          {onShare && (
            <button type="button" onClick={onShare} aria-label="Share this edition" className={iconButton}>
              <Share2 size={15} aria-hidden="true" />
            </button>
          )}
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Close" className={iconButton}>
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div
        className="relative min-h-0 flex-1"
        onPointerDown={(event) => { press.current = { x: event.clientX, y: event.clientY }; }}
        onClick={onStageClick}
      >
        <button
          type="button"
          aria-label="Previous slide"
          onClick={() => step(-1)}
          disabled={index === 0}
          className="absolute inset-y-0 left-0 z-0 w-1/3 disabled:cursor-default"
        />
        <button
          type="button"
          aria-label="Next slide"
          onClick={() => step(1)}
          disabled={index === count - 1}
          className="absolute inset-y-0 right-0 z-0 w-2/3 disabled:cursor-default"
        />
        {/* Keyed by position so a new slide fades in and the audio or video on
            the old one is unmounted — which is what stops it playing. */}
        <div key={index} className="animate-fade-in relative z-10 h-full">
          <SlideView slide={slide} edition={edition} onTap={onTap} />
        </div>
      </div>

      <p aria-live="polite" className={`z-20 pb-3 text-center text-2xs font-semibold ${theme.faint}`}>
        Slide {index + 1} of {count}
      </p>
    </div>
  );
}
