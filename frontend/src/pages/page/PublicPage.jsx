import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowDown, Globe, MapPin, MessageCircle, MessageSquare, Phone } from "lucide-react";
import BusinessBadges from "@/components/business/BusinessBadges";
import { distanceLabel } from "@/components/business/BusinessCard";
import FollowButton from "@/components/business/FollowButton";
import ShopReviews from "@/components/reviews/ShopReviews";
import ShopStatuses from "@/components/status/ShopStatuses";
import PresetContent from "@/components/page/PresetContent";
import PaymentTag from "@/components/page/PaymentTag";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Media from "@/components/ui/Media";
import { PageSpinner } from "@/components/ui/Spinner";
import { toast } from "@/components/ui/Toast";
import SocialTrustCard from "@/components/social/SocialTrustCard";
import { professionalAPI, socialTrustAPI, presenceAPI, apiError } from "@/lib/api";
import { formatWindow } from "@/lib/businessHours";
import { num } from "@/lib/formatters";
import { categoryIcon } from "@/config/businessCategories";
import { useAuthStore } from "@/stores/authStore";
import { useChatStore } from "@/stores/chatStore";
import { useOutsideStore } from "@/stores/outsideStore";
import { offersFor, verifiedOnly } from "./pageRules";

/**
 * A BUSINESS PAGE — a cover, a face, a name, and the ways to reach it.
 *
 * The order is the order a customer thinks in: what does this look like, who
 * is it, where is it, can I reach them — and only then what they sell. The
 * operator's account and trading history still follow the offer; they are
 * evidence, not the headline.
 *
 * `PageView` is the page itself, drawn from a card. `PublicPage` fetches the
 * card by handle. The owner sees the same view as a preview, from the same
 * card, so a draft is judged by exactly what a stranger will get.
 */

const KENYAN_NUMBER = /^\+254[17]\d{8}$/;
const firstNumber = (...values) => values.find((value) => KENYAN_NUMBER.test(value || "")) || null;

export default function PublicPage() {
  const { handle = "" } = useParams();
  const navigate = useNavigate();
  const vendor = useAuthStore((s) => s.vendor);
  const location = useOutsideStore((s) => s.location);
  const loadLocation = useOutsideStore((s) => s.loadLocation);
  const [card, setCard] = useState(null);
  const [trustCard, setTrustCard] = useState(null);
  const [error, setError] = useState(null);

  // Where the visitor is looking from, so the page can say how far it is.
  // Only asked for when someone is signed in: the page is public, and a
  // signed-out visitor has no saved point to read.
  useEffect(() => {
    if (vendor?.id && !location) loadLocation();
  }, [vendor?.id, location, loadLocation]);

  const lat = location?.lat ?? null;
  const lng = location?.lng ?? null;
  const radiusKm = location?.radius_km ?? null;

  useEffect(() => {
    let live = true;
    setCard(null);
    setTrustCard(null);
    setError(null);
    const params = lat !== null && lng !== null ? { lat, lng, radius_km: radiusKm ?? undefined } : undefined;
    professionalAPI.page(handle, params)
      .then((r) => {
        if (!live) return;
        if (r.data.handle && r.data.handle !== handle.toLowerCase()) {
          navigate(`/page/${r.data.handle}`, { replace: true });
          return;
        }
        setCard(r.data);
        const operatorHandle = r.data.operator_handle || r.data.handle || handle;
        socialTrustAPI
          ?.publicCard?.(operatorHandle)
          ?.then((trust) => { if (live) setTrustCard(trust.data); })
          ?.catch(() => { /* The business page works without optional trust signals. */ });
      })
      .catch((e) => { if (live) setError(apiError(e, "This business page is not available.")); });
    return () => { live = false; };
  }, [handle, navigate, lat, lng, radiusKm]);

  if (error) {
    return <Shell><Card className="text-center"><p className="font-medium">This business page is not available.</p><p className="mt-1 text-sm text-gray-500">{error}</p></Card></Shell>;
  }
  if (!card) return <PageSpinner />;

  // A PENDING PRESENCE (assisted onboarding, docs/assisted-onboarding.md):
  // this exact URL was shared while the business had no account yet. It says
  // what it honestly is, offers the claim, and carries the report door.
  if (typeof card.pending === "boolean" && card.journey) {
    return <PendingPresenceView card={card} />;
  }

  return <PageView card={card} trustCard={trustCard} />;
}

export function PendingPresenceView({ card }) {
  const [reportOpen, setReportOpen] = useState(false);
  const [report, setReport] = useState({ reporter_name: "", reporter_contact: "", reason: "" });
  const [reported, setReported] = useState(false);
  const [reportError, setReportError] = useState(null);
  const [sending, setSending] = useState(false);

  async function sendReport(e) {
    e.preventDefault();
    setSending(true);
    setReportError(null);
    try {
      await presenceAPI.dispute(card.handle, report);
      setReported(true);
    } catch (err) {
      setReportError(apiError(err, "The report could not be sent just now."));
    } finally {
      setSending(false);
    }
  }

  return (
    <Shell>
      <div data-testid="pending-presence">
        {card.cover_url && (
          <Media src={card.cover_url} alt={card.name} className="mb-4 h-40 w-full rounded-xl object-cover" />
        )}
        <p className="text-2xs font-bold uppercase tracking-wide text-ink-4">
          {card.pending ? "A pending business page" : "A claimed business"}
        </p>
        <h1 className="mt-1 text-xl font-bold text-ink-1">{card.name}</h1>
        {(card.area || card.category) && (
          <p className="mt-1 text-xs text-ink-3">{[card.category, card.area].filter(Boolean).join(" · ")}</p>
        )}
        {card.description && <p className="mt-2 text-sm leading-6 text-ink-2">{card.description}</p>}

        {card.disputed && (
          <p className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300" data-testid="presence-disputed">
            Ownership of this business is being reviewed. Claiming is paused while a person
            looks at it — nothing has been deleted.
          </p>
        )}

        {!card.disputed && card.claim_available && (
          <div className="mt-4 rounded-xl bg-brand-700 px-4 py-4 text-white" data-testid="presence-claim-hint">
            <p className="text-sm font-bold">Is this your business?</p>
            <p className="mt-1 text-xs leading-5 text-white/90">
              Someone who knows this shop added it so it could be found. The claim link is
              with them — ask for it, open it, sign in, and this same link becomes your
              real page, free. If you cannot reach them, use &ldquo;This is my
              business&rdquo; below and a person will help you claim it.
            </p>
          </div>
        )}

        {/* The journey, as the facts it is — public, honest, timestamps only. */}
        <ol className="mt-5 space-y-1.5" data-testid="presence-journey">
          {card.journey.steps.map((step) => (
            <li key={step.key} className="flex items-center gap-2 text-xs">
              <span className={step.at
                ? "flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-white"
                : "flex h-5 w-5 items-center justify-center rounded-full border border-edge-2 text-ink-4"}>
                {step.at ? "✓" : "·"}
              </span>
              <span className={step.at ? "font-semibold text-ink-1" : "text-ink-3"}>{step.label}</span>
            </li>
          ))}
        </ol>

        {/* The report door: "this is my business" — recorded, never swallowed. */}
        <div className="mt-6 border-t border-edge-1 pt-4">
          {reported ? (
            <p className="text-xs font-semibold text-ink-2" data-testid="report-recorded">
              Your report is recorded. This page now says ownership is under review.
            </p>
          ) : reportOpen ? (
            <form onSubmit={sendReport} className="space-y-2" data-testid="dispute-form">
              <p className="text-xs font-bold text-ink-1">This is my business</p>
              <input required minLength={2} placeholder="Your name" value={report.reporter_name}
                onChange={(e) => setReport((r) => ({ ...r, reporter_name: e.target.value }))}
                className="w-full rounded-lg border border-edge-1 bg-surface-1 px-3 py-2 text-xs" />
              <input required minLength={4} placeholder="How to reach you (phone)" value={report.reporter_contact}
                onChange={(e) => setReport((r) => ({ ...r, reporter_contact: e.target.value }))}
                className="w-full rounded-lg border border-edge-1 bg-surface-1 px-3 py-2 text-xs" />
              <textarea required minLength={4} rows={2} placeholder="What should we know?" value={report.reason}
                onChange={(e) => setReport((r) => ({ ...r, reason: e.target.value }))}
                className="w-full rounded-lg border border-edge-1 bg-surface-1 px-3 py-2 text-xs" />
              {reportError && <p className="text-2xs font-semibold text-red-600" role="alert">{reportError}</p>}
              <button type="submit" disabled={sending}
                className="rounded-lg bg-surface-2 px-3 py-2 text-xs font-bold text-ink-2">
                {sending ? "Sending…" : "Send the report"}
              </button>
            </form>
          ) : (
            <button type="button" onClick={() => setReportOpen(true)}
              className="text-2xs font-bold text-ink-4 underline underline-offset-2" data-testid="report-door">
              This is my business — report this page
            </button>
          )}
        </div>
      </div>
    </Shell>
  );
}

export function PageView({ card, trustCard = null, preview = false, onBack }) {
  const navigate = useNavigate();
  const here = useLocation();
  const vendor = useAuthStore((s) => s.vendor);
  const openDirect = useChatStore((s) => s.openDirect);
  const [messaging, setMessaging] = useState(false);

  const sections = card.sections || {};
  const offers = offersFor(card.services);
  const registrations = verifiedOnly(card.registrations);
  const callNumber = firstNumber(card.phone, card.whatsapp_phone);
  const whatsappNumber = firstNumber(card.whatsapp, card.whatsapp_phone, card.phone);
  const whatsapp = whatsappNumber ? `https://wa.me/${whatsappNumber.slice(1)}` : null;
  const phoneLabel = card.preset === "service" ? "Book or ask on WhatsApp" : "WhatsApp this business";
  const categories = (card.categories || []).filter(Boolean);
  const gallery = (card.gallery_items || []).filter((item) => item?.image_url).slice(0, 12);
  const tags = (card.tags || []).filter(Boolean);
  const place = card.place || card.location;
  const distance = distanceLabel(card.distance_km, true);
  const cover = card.banner_url || card.cover_url || gallery[0]?.image_url || null;
  const Icon = categoryIcon(card.category || categories[0]);
  const isOwner = !!card.is_owner;
  const hours = Array.isArray(card.hours) ? card.hours : [];

  const message = async () => {
    if (!card.operator_id || messaging) return;
    setMessaging(true);
    try {
      navigate(`/chat?room=${await openDirect(card.operator_id)}`);
    } catch (e) {
      toast.error(apiError(e, "Could not open a conversation. Try WhatsApp instead."));
    } finally {
      setMessaging(false);
    }
  };

  return (
    <Shell>
      {preview && (
        <div
          data-testid="page-preview-banner"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-edge-1 bg-surface-1 px-3 py-2 text-xs text-ink-2"
        >
          <span>
            <strong className="font-bold text-ink-1">Preview.</strong> This is the page as a customer will
            see it{card.status === "draft" ? " once you publish it" : ""}.
          </span>
          {onBack && (
            <button type="button" onClick={onBack} className="font-bold text-brand-700 dark:text-brand-300">
              Back to editing
            </button>
          )}
        </div>
      )}

      <article className="overflow-hidden rounded-[1.75rem] border border-edge-1 bg-surface-1 shadow-sm">
        {/* ── the cover ── */}
        <div className="relative h-56 bg-brand-50 sm:h-80">
          <Media
            src={cover}
            alt={`${card.name || "Business"} cover`}
            className="h-full w-full object-cover"
            fallback={
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-brand-700 via-brand-600 to-accent-700 text-white/90">
                <Icon size={56} aria-hidden="true" />
              </div>
            }
          />
          {card.logo_url && (
            <Media
              src={card.logo_url}
              alt={`${card.name || "Business"} logo`}
              className="absolute bottom-4 left-5 h-20 w-20 rounded-2xl border-4 border-surface-1 bg-surface-1 object-cover shadow-md"
              fallback={null}
            />
          )}
        </div>

        <div className="space-y-5 p-4 sm:p-6">
          <header>
            <BusinessBadges badges={card.badges} followers={card.followers} />

            <div className="mt-2 flex flex-wrap items-center gap-2">
              {categories.map((category) => <Badge key={category} variant="gray">{category}</Badge>)}
              {place && (
                <span className="inline-flex items-center gap-1 text-xs text-ink-3">
                  <MapPin size={13} aria-hidden="true" />{place}
                </span>
              )}
              {distance && <span className="text-xs font-semibold text-ink-2">{distance}</span>}
            </div>

            <h1 className="mt-2 text-2xl font-black tracking-tight text-ink-1 sm:text-3xl">
              {card.name || "Business page"}
            </h1>
            {card.tagline && <p className="mt-1 text-base font-medium text-ink-2">{card.tagline}</p>}
            {(card.description || card.tagline) && (
              <p className="mt-3 whitespace-pre-line text-sm leading-6 text-ink-2">{card.description || card.tagline}</p>
            )}

            {tags.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Tags">
                {tags.map((tag) => (
                  <li key={tag} className="rounded-full bg-surface-2 px-2.5 py-0.5 text-micro font-semibold text-ink-3">
                    {tag}
                  </li>
                ))}
              </ul>
            )}

            {/* ── the ways to reach them ── */}
            <div className="mt-4 flex flex-wrap gap-2">
              {!isOwner && <FollowButton operatorId={card.operator_id} followers={card.followers} />}
              {whatsapp && (
                <a
                  href={whatsapp}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-700 px-3 py-2 text-center text-sm font-bold text-white hover:bg-brand-800"
                >
                  <MessageCircle size={17} aria-hidden="true" />{phoneLabel}
                </a>
              )}
              {callNumber && (
                <a
                  href={`tel:${callNumber}`}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-edge-2 bg-surface-1 px-3 py-2 text-sm font-bold text-ink-1 hover:bg-surface-2"
                >
                  <Phone size={16} aria-hidden="true" />Call
                </a>
              )}
              {!isOwner && card.operator_id && (
                vendor?.id ? (
                  <button
                    type="button"
                    onClick={message}
                    disabled={messaging}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-edge-2 bg-surface-1 px-3 py-2 text-sm font-bold text-ink-1 hover:bg-surface-2 disabled:opacity-60"
                  >
                    <MessageSquare size={16} aria-hidden="true" />Message
                  </button>
                ) : (
                  <Link
                    to="/auth"
                    state={{ from: here.pathname + here.search }}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-edge-2 bg-surface-1 px-3 py-2 text-sm font-bold text-ink-1 hover:bg-surface-2"
                  >
                    <MessageSquare size={16} aria-hidden="true" />Message
                  </Link>
                )
              )}
              {card.website && (
                <a
                  href={card.website}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-edge-2 bg-surface-1 px-3 py-2 text-sm font-bold text-ink-1 hover:bg-surface-2"
                >
                  <Globe size={16} aria-hidden="true" />Website
                </a>
              )}
              <a
                href="#business-details"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-bold text-brand-700 hover:bg-surface-2 dark:text-brand-300"
              >
                <ArrowDown size={16} aria-hidden="true" />View details
              </a>
            </div>
          </header>

          {/* What the shop is saying today, and what it pinned. A pinned
              status stays after it ends, and an out-of-stock stamp stays with
              it, so a buyer who saw the offer learns why it is gone. */}
          <ShopStatuses handle={card.handle} />

          <div id="business-details" className="space-y-5">
            <PresetContent card={card} />

            {gallery.length > 0 && (
              <section className="space-y-2 border-t border-edge-1 pt-5">
                <h2 className="font-bold text-ink-1">From the business</h2>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {gallery.map((item, index) => (
                    <figure key={`${item.image_url}-${index}`} className="overflow-hidden rounded-xl bg-surface-2">
                      <Media
                        src={item.image_url}
                        alt={item.caption || `${card.name} gallery photo ${index + 1}`}
                        className="aspect-[4/3] w-full object-cover"
                        fallback={<div className="aspect-[4/3]" />}
                      />
                      {item.caption && <figcaption className="p-2 text-xs text-ink-3">{item.caption}</figcaption>}
                    </figure>
                  ))}
                </div>
              </section>
            )}

            {sections.offers !== false && (
              <section aria-labelledby="business-offers-heading" className="space-y-3 border-t border-edge-1 pt-5">
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-brand-700 dark:text-brand-300">What this business offers</p>
                    <h2 id="business-offers-heading" className="mt-1 text-lg font-bold text-ink-1">{card.preset === "shop" ? "Products and offers" : card.preset === "service" ? "Services and bookings" : "Available offerings"}</h2>
                  </div>
                  {offers.length > 0 && <span className="text-xs text-ink-3">{offers.length} listed</span>}
                </div>
                {offers.length === 0 ? (
                  <Card><p className="text-sm text-ink-3">No offerings are published yet. Contact the business to ask what is currently available.</p></Card>
                ) : (
                  <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {offers.map((offer) => (
                      <li key={offer.id} className="rounded-2xl border border-edge-1 bg-surface-0 p-4 transition-colors hover:border-brand-200">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="font-bold text-ink-1">{offer.name}</h3>
                            {offer.domain_label && <p className="mt-0.5 text-xs text-ink-3">{offer.domain_label}</p>}
                            {offer.duration_minutes > 0 && <p className="mt-1 text-xs text-ink-3">{offer.duration_minutes} min</p>}
                          </div>
                          <span className="shrink-0 text-right text-sm font-bold text-brand-700 dark:text-brand-300">{offerPrice(offer)}</span>
                        </div>
                        {offer.modes?.length > 1 && <p className="mt-2 text-xs text-ink-3">{offer.modes.map((mode) => `${mode.label}: ${mode.price}`).join(" · ")}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            <ShopReviews handle={card.handle} shopId={card.operator_id} />

            {sections.hours !== false && (
              <section className="space-y-2 border-t border-edge-1 pt-5">
                <div className="flex items-center gap-2">
                  <h2 className="font-bold text-ink-1">Location and availability</h2>
                  {card.open_now === true && <Badge variant="brand" dot>Open now</Badge>}
                  {card.open_now === false && <Badge variant="gray">Closed now</Badge>}
                </div>
                <div className="rounded-xl bg-surface-0 p-3">
                  {place && <p className="mb-2 inline-flex items-center gap-1 text-sm font-medium text-ink-1"><MapPin size={14} aria-hidden="true" />{place}</p>}
                  {hours.length ? (
                    <ul className="space-y-1 text-sm">
                      {hours.map((entry) => (
                        <li key={entry.day} className="flex justify-between gap-3">
                          <span className="font-medium text-ink-2">{entry.day}</span>
                          <span className="text-ink-3">
                            {(Array.isArray(entry.windows) ? entry.windows : [entry.windows])
                              .filter(Boolean).map(formatWindow).join(", ")}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-ink-3">Hours are not published. Contact the business to confirm availability.</p>
                  )}
                </div>
              </section>
            )}

            <PaymentTag tag={card.payment_tag} />

            {sections.credentials !== false && registrations.length > 0 && (
              <section className="space-y-2 border-t border-edge-1 pt-5">
                <h2 className="font-bold text-ink-1">Verified credentials</h2>
                <ul className="space-y-2 rounded-xl bg-surface-0 p-3 text-sm">
                  {registrations.map((registration, index) => (
                    <li key={`${registration.issuing_body}-${registration.title}-${index}`} className="flex flex-wrap items-center gap-1">
                      <span className="font-medium">{registration.title}</span>
                      <span className="text-ink-3">· {registration.issuing_body}</span>
                      <Badge variant="brand">Verified</Badge>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {trustCard && (
              <section className="border-t border-edge-1 pt-5">
                <h2 className="mb-2 text-sm font-bold text-ink-2">Operator trust and trading history</h2>
                <SocialTrustCard card={trustCard} />
              </section>
            )}
          </div>

          <p className="border-t border-edge-1 pt-4 text-xs text-ink-3">
            Operated by <span className="font-semibold text-ink-2">@{card.operator_handle || card.handle}</span>
            <span className="ml-2">· {num(card.completed_appointments || 0)} completed booking{card.completed_appointments === 1 ? "" : "s"}</span>
          </p>
        </div>
      </article>
    </Shell>
  );
}

function offerPrice(offer) {
  return offer.modes?.[0]?.price || "Ask for a price";
}

function Shell({ children }) {
  return <main className="min-h-screen bg-surface-0 px-4 py-6 sm:px-6 sm:py-10"><div className="mx-auto max-w-4xl">{children}</div></main>;
}
