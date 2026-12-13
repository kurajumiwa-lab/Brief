import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { toast } from "@/components/ui/Toast";
import { Plus, Trash2 } from "lucide-react";

import { invoicingAPI } from "@/lib/api";

export const RATE_LABELS = {
  standard_16: "Standard — 16%",
  special_8: "Special — 8%",
  zero: "Zero rated — 0%",
  exempt: "Exempt",
  out_of_scope: "Out of scope",
};

const RATES_BY_STATUS = {
  vat_16: ["standard_16", "special_8", "zero", "exempt", "out_of_scope"],
  non_vat: ["zero", "exempt", "out_of_scope"],
  out_of_scope: ["out_of_scope"],
};

const emptyLine = (rate) => ({
  description: "",
  quantity: "1",
  unit: "units",
  unit_price: "",
  rate_code: rate,
});

export default function InvoiceComposerPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const movementId = params.get("movement");

  const [profile, setProfile] = useState(null);
  const [buyerName, setBuyerName] = useState("Walk-in customer");
  const [buyerPin, setBuyerPin] = useState("");
  const [buyerContact, setBuyerContact] = useState("");
  const [lines, setLines] = useState([emptyLine("out_of_scope")]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const p = await invoicingAPI.profile();
        setProfile(p.data.profile);
        const rate = p.data.profile?.vat_status === "vat_16" ? "standard_16" : "out_of_scope";
        setLines((prev) => prev.map((l) => ({ ...l, rate_code: l.rate_code === "out_of_scope" ? rate : l.rate_code })));
      } catch {
        /* the profile card below will prompt */
      }
      if (movementId) {
        try {
          const res = await invoicingAPI.prefill(movementId);
          const d = res.data;
          setLines([{
            description: d.description,
            quantity: String(Number(d.quantity)),
            unit: d.unit,
            unit_price: (d.unit_price_cents / 100).toFixed(2),
            rate_code: "out_of_scope",
          }]);
        } catch (err) {
          toast.error(err?.response?.data?.detail || "That order could not be loaded.");
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movementId]);

  const allowedRates = RATES_BY_STATUS[profile?.vat_status] || ["out_of_scope"];

  const totals = useMemo(() => {
    let taxable = 0;
    let tax = 0;
    for (const line of lines) {
      const lineTaxable = Math.round((Number(line.quantity) || 0) * Math.round((Number(line.unit_price) || 0) * 100));
      const pct = line.rate_code === "standard_16" ? 16 : line.rate_code === "special_8" ? 8 : 0;
      taxable += lineTaxable;
      tax += Math.round((lineTaxable * pct) / 100);
    }
    return { taxable, tax, gross: taxable + tax };
  }, [lines]);

  const setLine = (index, patch) =>
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  const save = async (issueNow) => {
    setSaving(true);
    try {
      const payload = {
        kind: "sale",
        buyer_name: buyerName.trim() || "Customer",
        buyer_pin: buyerPin.trim(),
        buyer_contact: buyerContact.trim(),
        source_movement_id: movementId || null,
        lines: lines
          .filter((l) => l.description.trim())
          .map((l) => ({
            description: l.description.trim(),
            quantity: Number(l.quantity) || 1,
            unit: l.unit.trim() || "units",
            unit_price_cents: Math.round((Number(l.unit_price) || 0) * 100),
            rate_code: l.rate_code,
          })),
      };
      const res = await invoicingAPI.create(payload);
      const id = res.data.invoice.id;
      if (issueNow) {
        const issued = await invoicingAPI.issue(id);
        toast.success(`Invoice ${issued.data.invoice.number} issued.`);
      } else {
        toast.success("Draft saved.");
      }
      navigate(`/invoices/${id}`);
    } catch (err) {
      toast.error(err?.response?.data?.detail || "The invoice could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#F8F7FF] pb-32">
      <header className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-black/[.08] px-4 py-3">
        <h1 className="text-lg font-bold text-neutral-900">
          {movementId ? "Invoice this order" : "New invoice"}
        </h1>
        <p className="text-xs text-neutral-500">Every amount is recomputed server-side when you save.</p>
      </header>

      <main className="px-4 pt-4 space-y-4 max-w-3xl mx-auto">
        {!profile && (
          <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3" data-testid="profile-needed">
            Set up your tax profile first — it carries the KRA PIN the invoice must show.{" "}
            <Link to="/invoices" className="underline font-medium">Open tax profile</Link>
          </p>
        )}

        <section className="page-utility bg-white rounded-2xl border border-black/[.08] p-4">
          <h2 className="text-base font-semibold text-neutral-900">Buyer</h2>
          <div className="mt-3 space-y-3">
            <label className="text-sm block">
              <span className="text-neutral-600 font-medium">Buyer name</span>
              <input
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                className="mt-1 w-full h-10 rounded-xl border border-black/[.12] px-3 text-sm"
                data-testid="buyer-name"
              />
            </label>
            <label className="text-sm block">
              <span className="text-neutral-600 font-medium">Buyer KRA PIN (optional)</span>
              <input
                value={buyerPin}
                onChange={(e) => setBuyerPin(e.target.value.toUpperCase())}
                placeholder="A051234567K"
                maxLength={11}
                className="mt-1 w-full h-10 rounded-xl border border-black/[.12] px-3 text-sm"
                data-testid="buyer-pin"
              />
              <span className="text-xs text-neutral-500" data-testid="buyer-pin-hint">
                Add the buyer&apos;s KRA PIN when they ask for a tax invoice — businesses need it to claim expenses.
              </span>
            </label>
            <label className="text-sm block">
              <span className="text-neutral-600 font-medium">Buyer phone or email (optional)</span>
              <input
                value={buyerContact}
                onChange={(e) => setBuyerContact(e.target.value)}
                className="mt-1 w-full h-10 rounded-xl border border-black/[.12] px-3 text-sm"
              />
            </label>
          </div>
        </section>

        <section className="page-utility bg-white rounded-2xl border border-black/[.08] p-4">
          <h2 className="text-base font-semibold text-neutral-900">Lines</h2>
          <div className="mt-3 space-y-4">
            {lines.map((line, index) => (
              <div key={index} className="rounded-xl border border-black/[.08] p-3 space-y-2" data-testid={`line-${index}`}>
                <input
                  value={line.description}
                  onChange={(e) => setLine(index, { description: e.target.value })}
                  placeholder="What was sold"
                  className="w-full h-10 rounded-xl border border-black/[.12] px-3 text-sm"
                  data-testid={`line-desc-${index}`}
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    value={line.quantity}
                    onChange={(e) => setLine(index, { quantity: e.target.value })}
                    placeholder="Qty"
                    inputMode="decimal"
                    className="h-10 rounded-xl border border-black/[.12] px-3 text-sm"
                    data-testid={`line-qty-${index}`}
                  />
                  <input
                    value={line.unit}
                    onChange={(e) => setLine(index, { unit: e.target.value })}
                    placeholder="Unit"
                    className="h-10 rounded-xl border border-black/[.12] px-3 text-sm"
                  />
                  <input
                    value={line.unit_price}
                    onChange={(e) => setLine(index, { unit_price: e.target.value })}
                    placeholder="Price KES"
                    inputMode="decimal"
                    className="h-10 rounded-xl border border-black/[.12] px-3 text-sm"
                    data-testid={`line-price-${index}`}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={line.rate_code}
                    onChange={(e) => setLine(index, { rate_code: e.target.value })}
                    className="flex-1 h-10 rounded-xl border border-black/[.12] px-3 text-sm bg-white"
                    data-testid={`line-rate-${index}`}
                  >
                    {allowedRates.map((code) => (
                      <option key={code} value={code}>
                        {RATE_LABELS[code]}
                      </option>
                    ))}
                  </select>
                  {lines.length > 1 && (
                    <button
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                      className="h-10 w-10 rounded-xl border border-black/[.12] text-neutral-500 flex items-center justify-center"
                      aria-label="Remove line"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
            ))}
            <button
              onClick={() => setLines((prev) => [...prev, emptyLine(allowedRates[0])])}
              className="h-10 px-4 rounded-xl border border-black/[.12] text-sm font-medium text-neutral-700 flex items-center gap-1"
              data-testid="add-line"
            >
              <Plus size={15} /> Add line
            </button>
          </div>
        </section>

        <section className="page-utility bg-white rounded-2xl border border-black/[.08] p-4" data-testid="totals">
          <div className="flex justify-between text-sm text-neutral-600">
            <span>Taxable</span>
            <span className="tabular-nums">KES {(totals.taxable / 100).toLocaleString()}</span>
          </div>
          <div className="flex justify-between text-sm text-neutral-600 mt-1">
            <span>VAT</span>
            <span className="tabular-nums">KES {(totals.tax / 100).toLocaleString()}</span>
          </div>
          <div className="flex justify-between text-base font-semibold text-neutral-900 mt-2">
            <span>Total</span>
            <span className="tabular-nums">KES {(totals.gross / 100).toLocaleString()}</span>
          </div>
        </section>
      </main>

      <div className="fixed bottom-0 inset-x-0 bg-white border-t border-black/[.08] px-4 py-3 flex gap-3">
        <button
          onClick={() => save(false)}
          disabled={saving}
          className="flex-1 h-11 rounded-xl border border-[#4A3486]/30 text-[#4A3486] text-sm font-semibold"
          data-testid="save-draft"
        >
          Save draft
        </button>
        <button
          onClick={() => save(true)}
          disabled={saving}
          className="flex-1 h-11 rounded-xl bg-[#4A3486] text-white text-sm font-semibold"
          data-testid="save-issue"
        >
          Save &amp; issue
        </button>
      </div>
    </div>
  );
}
