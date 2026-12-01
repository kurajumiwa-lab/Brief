import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowRight, MapPin, MessageCircle, Phone, Store } from "lucide-react";
import PresetContent from "@/components/page/PresetContent";
import PaymentTag from "@/components/page/PaymentTag";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Media from "@/components/ui/Media";
import { PageSpinner } from "@/components/ui/Spinner";
import SocialTrustCard from "@/components/social/SocialTrustCard";
import { professionalAPI, socialTrustAPI, apiError } from "@/lib/api";
import { num } from "@/lib/formatters";
import { offersFor, verifiedOnly } from "./pageRules";

/**
 * A public page is a storefront first: what the business is, what it offers,
 * where it operates and how to contact it. The operator's account handle and
 * trust information are available, but deliberately follow the offer.
 */
export default function PublicPage() {
  const { handle = "" } = useParams();
  const navigate = useNavigate();
  const [card, setCard] = useState(null);
  const [trustCard, setTrustCard] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let live = true;
    setCard(null);
    setTrustCard(null);
    setError(null);
    professionalAPI.page(handle)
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
  }, [handle, navigate]);

  if (error) {
    return <Shell><Card className="text-center"><p className="font-medium">This business page is not available.</p><p className="mt-1 text-sm text-gray-500">{error}</p></Card></Shell>;
  }
  if (!card) return <PageSpinner />;

  const sections = card.sections || {};
  const offers = offersFor(card.services);
  const registrations = verifiedOnly(card.registrations);
  const phone = card.whatsapp_phone && /^\+254[17]\d{8}$/.test(card.whatsapp_phone) ? card.whatsapp_phone : null;
  const whatsapp = phone ? `https://wa.me/${phone.slice(1)}` : null;
  const phoneLabel = card.preset === "service" ? "Book or ask on WhatsApp" : "WhatsApp this business";
  const categories = (card.categories || []).filter(Boolean);
  const gallery = (card.gallery_items || []).filter((item) => item?.image_url).slice(0, 6);

  return (
    <Shell>
      <article className="overflow-hidden rounded-[1.75rem] border border-edge-1 bg-surface-1 shadow-sm">
        {(card.banner_url || card.logo_url) ? (
          <div className="relative h-52 bg-brand-50 sm:h-72">
            <Media
              src={card.banner_url || card.logo_url}
              alt={`${card.name || "Business"} cover`}
              className="h-full w-full object-cover"
              fallback={<div className="flex h-full items-center justify-center text-brand-600"><Store size={40} aria-hidden="true" /></div>}
            />
            {card.banner_url && card.logo_url && (
              <Media src={card.logo_url} alt={`${card.name || "Business"} logo`} className="absolute bottom-4 left-5 h-20 w-20 rounded-2xl border-4 border-white bg-white object-cover shadow-md" />
            )}
          </div>
        ) : (
          <div className="flex h-32 items-center justify-center bg-brand-50 text-brand-700 dark:bg-brand-900/20 dark:text-brand-300">
            <Store size={36} aria-hidden="true" />
          </div>
        )}

        <div className="space-y-5 p-4 sm:p-6">
          <header>
            <div className="flex flex-wrap items-center gap-2">
              {phone && <Badge variant="brand" dot>Reachable</Badge>}
              {categories.map((category) => <Badge key={category} variant="gray">{category}</Badge>)}
              {card.location && <span className="inline-flex items-center gap-1 text-xs text-ink-3"><MapPin size={13} aria-hidden="true" />{card.location}</span>}
            </div>
            <h1 className="mt-2 text-2xl font-black tracking-tight text-ink-1 sm:text-3xl">{card.name || "Business page"}</h1>
            {card.tagline && <p className="mt-1 text-base font-medium text-ink-2">{card.tagline}</p>}
            {(card.description || card.tagline) && <p className="mt-3 whitespace-pre-line text-sm leading-6 text-ink-2">{card.description || card.tagline}</p>}
          </header>

          <PresetContent card={card} />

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
              <div className="flex items-center justify-between rounded-xl bg-surface-2 px-3 py-2 text-sm">
                <span className="text-ink-2">Explore products, services and prices</span>
                <ArrowRight size={16} aria-hidden="true" className="text-brand-700" />
              </div>
            </section>
          )}

          {gallery.length > 0 && (
            <section className="space-y-2 border-t border-edge-1 pt-5">
              <h2 className="font-bold text-ink-1">From the business</h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {gallery.map((item, index) => <figure key={`${item.image_url}-${index}`} className="overflow-hidden rounded-xl bg-surface-2">
                  <Media src={item.image_url} alt={item.caption || `${card.name} gallery photo ${index + 1}`} className="aspect-[4/3] w-full object-cover" fallback={<div className="aspect-[4/3]" />} />
                  {item.caption && <figcaption className="p-2 text-xs text-ink-3">{item.caption}</figcaption>}
                </figure>)}
              </div>
            </section>
          )}

          {sections.hours !== false && (
            <section className="space-y-2 border-t border-edge-1 pt-5">
              <h2 className="font-bold text-ink-1">Location and availability</h2>
              <div className="rounded-xl bg-surface-0 p-3">
                {card.location && <p className="mb-2 inline-flex items-center gap-1 text-sm font-medium text-ink-1"><MapPin size={14} aria-hidden="true" />{card.location}</p>}
                {card.hours?.length ? <ul className="space-y-1 text-sm">{card.hours.map((hours) => <li key={hours.day} className="flex justify-between gap-3"><span className="font-medium text-ink-2">{hours.day}</span><span className="text-ink-3">{hours.windows.join(", ")}</span></li>)}</ul> : <p className="text-sm text-ink-3">Hours are not published. Contact the business to confirm availability.</p>}
              </div>
            </section>
          )}

          <PaymentTag tag={card.payment_tag} />
          {whatsapp && (
            <div className="grid grid-cols-2 gap-2">
              <a href={whatsapp} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand-700 px-3 py-2 text-center text-sm font-bold text-white hover:bg-brand-800">
                <MessageCircle size={17} aria-hidden="true" />{phoneLabel}
              </a>
              <a href={`tel:${phone}`} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-edge-2 bg-surface-1 px-3 py-2 text-sm font-bold text-ink-1 hover:bg-surface-2">
                <Phone size={16} aria-hidden="true" />Call
              </a>
            </div>
          )}

          {sections.credentials !== false && registrations.length > 0 && (
            <section className="space-y-2 border-t border-edge-1 pt-5">
              <h2 className="font-bold text-ink-1">Verified credentials</h2>
              <ul className="space-y-2 rounded-xl bg-surface-0 p-3 text-sm">
                {registrations.map((registration, index) => <li key={`${registration.issuing_body}-${registration.title}-${index}`} className="flex flex-wrap items-center gap-1"><span className="font-medium">{registration.title}</span><span className="text-ink-3">· {registration.issuing_body}</span><Badge variant="brand">Verified</Badge></li>)}
              </ul>
            </section>
          )}

          {trustCard && <section className="border-t border-edge-1 pt-5"><h2 className="mb-2 text-sm font-bold text-ink-2">Operator trust and trading history</h2><SocialTrustCard card={trustCard} /></section>}
          <p className="border-t border-edge-1 pt-4 text-xs text-ink-3">Operated by <span className="font-semibold text-ink-2">@{card.operator_handle || card.handle}</span><span className="ml-2">· {num(card.completed_appointments || 0)} completed booking{card.completed_appointments === 1 ? "" : "s"}</span></p>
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
