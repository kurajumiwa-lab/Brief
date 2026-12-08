import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FileSignature } from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import { toast } from "@/components/ui/Toast";
import { money } from "@/config/soko";
import { apiError } from "@/lib/api";
import { sokoAPI } from "@/lib/sokoApi";

const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/**
 * OFFER A RATE CARD FOR THIS ADVERT.
 *
 * Only an artist with a live rate-card listing sees the form, because the
 * server takes the offer from nobody else. The fee starts at the card's own
 * price and is stated in the card's currency; it is never converted. Nothing
 * is paid here: a licence records what two people agreed.
 */
export default function LicencePanel({ listing, onChanged }) {
  const [card, setCard] = useState(undefined); // undefined = still looking
  const [start, setStart] = useState(day(1));
  const [end, setEnd] = useState(day(8));
  const [fee, setFee] = useState("");
  const [terms, setTerms] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    sokoAPI
      .mine()
      .then(({ data }) => {
        if (!live) return;
        const mine = (data.items || []).find((row) => row.kind === "rate_card" && row.status === "active");
        setCard(mine || null);
        if (mine?.price_amount !== null && mine?.price_amount !== undefined) setFee(String(mine.price_amount));
      })
      .catch(() => { if (live) setCard(null); });
    return () => { live = false; };
  }, []);

  if (card === undefined) return null;

  if (card === null) {
    return (
      <Card className="space-y-2">
        <h2 className="ds-title">Artists</h2>
        <p className="ds-meta">
          An artist can offer a rate card for this advert.{" "}
          <Link to="/soko/new" className="underline">Publish your rate card</Link> first.
        </p>
      </Card>
    );
  }

  const propose = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await sokoAPI.proposeLicence(listing.reference, {
        rate_card_reference: card.reference,
        duration_start: `${start}T00:00:00`,
        duration_end: `${end}T23:59:59`,
        fee_amount: fee === "" ? null : Number(fee),
        terms: terms.trim(),
      });
      toast.success("Your rate card was offered. The advertiser has to accept it.");
      setTerms("");
      onChanged?.();
    } catch (err) {
      setError(apiError(err, "The offer could not be sent."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="ds-title">Offer your rate card</h2>
        <p className="ds-meta mt-0.5">
          {card.title} · from {money(card.price_amount, card.currency)}. The advertiser accepts or declines; nothing is
          in force until they accept.
        </p>
      </div>
      <form onSubmit={propose} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="From" type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
          <Input label="Until" type="date" required value={end} onChange={(e) => setEnd(e.target.value)} />
        </div>
        <Input
          label={`Fee in ${card.currency}`}
          type="number"
          min="0"
          step="0.01"
          value={fee}
          onChange={(e) => setFee(e.target.value)}
          hint="Leave the card's own price, or name the fee for this advert."
        />
        <Textarea
          label="Terms"
          rows={2}
          maxLength={2000}
          value={terms}
          placeholder="Two 45-minute sets, sound included."
          onChange={(e) => setTerms(e.target.value)}
        />
        {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        <Button type="submit" loading={busy} icon={FileSignature}>Offer my rate card</Button>
      </form>
    </Card>
  );
}
