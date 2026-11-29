import { useCallback } from "react";
import { useParams } from "react-router-dom";
import { MapPin, Ticket } from "lucide-react";
import Card from "@/components/ui/Card";
import { BRAND } from "@/config/brand";
import { grabHubAPI } from "@/lib/grabHubApi";
import { endDay, kes, ReadState, useRead } from "./shared";

/** A walk-in can read and use this card without signing up or sending us a phone number. */
export default function CounterCard() {
  const { code } = useParams();
  const read = useRead(useCallback(() => grabHubAPI.publicCard(code), [code]));
  const o = read.data;
  return (
    <main className="mx-auto min-h-dvh max-w-lg space-y-4 px-4 py-8">
      <p className="eyebrow">{BRAND.name} / GrabHub · counter offer</p>
      {!o ? (
        <>
          <h1 className="text-xl font-bold">{read.error ? "Offer unavailable" : "Opening offer"}</h1>
          <ReadState read={read} />
        </>
      ) : (
        <Card className="space-y-4 break-words">
          <div>
            <p className="text-sm font-semibold text-brand-700 dark:text-brand-300">{o.merchant}</p>
            <h1 className="mt-1 text-3xl font-extrabold tracking-tight">{o.title}</h1>
            <p className="mt-2 inline-flex items-center gap-1 text-sm">
              <MapPin aria-hidden="true" size={16} />
              {o.area}
            </p>
          </div>
          <div>
            <p className="eyebrow">Price at the counter</p>
            <p className="text-2xl font-bold">{kes(o.price_kes)}</p>
            <p className="whitespace-pre-line text-sm text-ink-3">{o.instructions}</p>
          </div>
          <div className="rounded-xl border border-dashed border-brand-500 bg-brand-50 p-4 dark:bg-brand-500/10">
            <h2 className="flex items-center gap-2 text-sm font-bold">
              <Ticket size={16} aria-hidden="true" /> Show this code before paying
            </h2>
            <p className="mt-1 break-all font-mono text-2xl font-extrabold tracking-widest">{o.code}</p>
            <p className="mt-2 text-xs text-ink-3">
              For a {o.goal === "new_customer" ? "first paid purchase at this business" : "paid purchase"}. No
              Wasta account needed. The code is not a reservation or a payment request.
            </p>
          </div>
          <p className="text-sm text-ink-3">
            Pay the merchant directly. @{o.referrer} can earn {kes(o.reward_kes)} from the merchant, not from
            you. Wasta does not collect or verify the payment.
          </p>
          <p className="text-xs text-ink-3">
            Using the code lets the shop attribute this order to the referrer. For a first-customer offer, the
            shop also records its customer-book number, not your phone number. Ask to buy without the code if
            you prefer.
          </p>
          <p className="text-xs text-ink-4">
            Ends {endDay(o.expires_at)} EAT, or earlier if the merchant closes the offer or fills its places.
          </p>
        </Card>
      )}
    </main>
  );
}
