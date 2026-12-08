import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import SokoNav from "@/components/soko/SokoNav";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import { PageSpinner } from "@/components/ui/Spinner";
import { toast } from "@/components/ui/Toast";
import {
  COUNTRIES, CURRENCY_OF, KIND_OPTIONS, KINDS, PRICE_UNITS, defaultExpiry, engineOf,
} from "@/config/soko";
import { apiError, stockAPI } from "@/lib/api";
import { sokoAPI } from "@/lib/sokoApi";
import { useAuthStore } from "@/stores/authStore";

const MAX_CLEARANCE_DAYS = 30;
const days = (date) => Math.ceil((Date.parse(`${date}T23:59:59Z`) - Date.now()) / 86_400_000);

const blank = (country) => ({
  kind: "offer",
  title: "",
  description: "",
  category: "",
  country,
  price_amount: "",
  price_unit: "per_item",
  quantity_available: "",
  quantity_unit: "",
  min_order_quantity: "1",
  stock_item_id: "",
  town: "",
  county: "",
  estate: "",
  contact_phone: "",
  expires_at: defaultExpiry("advert"),
  publish: true,
});

/**
 * LIST SOMETHING — or edit what is already listed.
 *
 * The form only asks for what the server will accept:
 *
 *   · a kind decides the engine, and the engine decides what is required;
 *   · the country fixes the currency, and a price is never converted;
 *   · a clearance listing made from a stock record takes its price and
 *     quantity from that record, so those two fields are not offered;
 *   · a rate-card listing takes its price from the card;
 *   · every listing has an end date, and clearance has one within 30 days.
 */
export default function NewListingPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const editReference = params.get("edit");
  const vendor = useAuthStore((s) => s.vendor);

  const [form, setForm] = useState(() => blank(vendor?.country || "KE"));
  const [stock, setStock] = useState([]);
  const [loading, setLoading] = useState(Boolean(editReference));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [duplicate, setDuplicate] = useState("");

  const engine = engineOf(form.kind) || "advert";
  const currency = CURRENCY_OF[form.country] || "KES";
  const fromStock = engine === "clearance" && Boolean(form.stock_item_id) && !editReference;
  const isRateCard = form.kind === "rate_card";

  useEffect(() => {
    let live = true;
    stockAPI
      .mine()
      .then(({ data }) => { if (live) setStock(Array.isArray(data) ? data : data?.items || []); })
      .catch(() => { if (live) setStock([]); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!editReference) return;
    let live = true;
    sokoAPI
      .detail(editReference)
      .then(({ data }) => {
        if (!live) return;
        setForm({
          kind: data.kind,
          title: data.title || "",
          description: data.description || "",
          category: data.category || "",
          country: data.country,
          price_amount: data.price_amount ?? "",
          price_unit: data.price_unit || "per_item",
          quantity_available: data.quantity_available ?? "",
          quantity_unit: data.quantity_unit || "",
          min_order_quantity: String(data.min_order_quantity ?? 1),
          stock_item_id: data.stock_item_id || "",
          town: data.town || "",
          county: data.county || "",
          estate: data.estate || "",
          contact_phone: data.contact_phone || "",
          expires_at: (data.expires_at || "").slice(0, 10),
          publish: false,
        });
        setLoading(false);
      })
      .catch((err) => {
        if (!live) return;
        setError(apiError(err, "That listing could not be opened for editing."));
        setLoading(false);
      });
    return () => { live = false; };
  }, [editReference]);

  const set = (field) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setForm((previous) => ({ ...previous, [field]: value }));
    setError("");
    setDuplicate("");
  };

  const changeKind = (event) => {
    const kind = event.target.value;
    setForm((previous) => ({
      ...previous,
      kind,
      stock_item_id: "",
      expires_at: defaultExpiry(engineOf(kind) || "advert"),
    }));
  };

  const stockOptions = useMemo(
    () =>
      stock.map((item) => {
        const price = item.wholesale_price ?? item.unit_price;
        return {
          value: item.id,
          label: `${item.name}${item.sku ? ` (${item.sku})` : ""} — ${item.quantity_available} available${
            price === null || price === undefined ? " — no price set" : ""
          }`,
          disabled: price === null || price === undefined,
        };
      }),
    [stock]
  );

  const check = () => {
    if (form.title.trim().length < 3) return "Give the listing a title of at least three characters.";
    if (!form.expires_at) return "Every listing needs an end date.";
    if (!editReference && engine === "clearance" && days(form.expires_at) > MAX_CLEARANCE_DAYS) {
      return `Clearance runs for at most ${MAX_CLEARANCE_DAYS} days. Pick an earlier date.`;
    }
    if (!editReference && engine === "clearance" && !fromStock) {
      if (form.price_amount === "") return "Clearance needs a price.";
      if (form.quantity_available === "") return "Clearance needs a quantity.";
    }
    return "";
  };

  const submit = async (force = false) => {
    const problem = check();
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (editReference) {
        const body = {
          title: form.title.trim(),
          description: form.description.trim(),
          category: form.category.trim() || null,
          quantity_unit: form.quantity_unit.trim() || null,
          min_order_quantity: Number(form.min_order_quantity) || 1,
          town: form.town.trim() || null,
          county: form.county.trim() || null,
          estate: form.estate.trim() || null,
          contact_phone: form.contact_phone.trim() || null,
          expires_at: `${form.expires_at}T23:59:59`,
        };
        // A rate card's price and unit come from the card, and the server
        // refuses an edit that claims otherwise — so they are not sent.
        if (!isRateCard) body.price_unit = form.price_unit;
        if (!isRateCard && !form.stock_item_id && form.price_amount !== "") body.price_amount = Number(form.price_amount);
        if (!isRateCard && !form.stock_item_id && form.quantity_available !== "") {
          body.quantity_available = Number(form.quantity_available);
        }
        const { data } = await sokoAPI.update(editReference, body);
        toast.success("Saved.");
        navigate(`/l/${data.listing.reference}`);
        return;
      }
      const { data } = await sokoAPI.create({
        kind: form.kind,
        title: form.title.trim(),
        description: form.description.trim(),
        category: form.category.trim() || null,
        country: form.country,
        price_amount: isRateCard || fromStock || form.price_amount === "" ? null : Number(form.price_amount),
        price_unit: form.price_unit,
        quantity_available: isRateCard || fromStock || form.quantity_available === "" ? null : Number(form.quantity_available),
        quantity_unit: form.quantity_unit.trim() || null,
        min_order_quantity: Number(form.min_order_quantity) || 1,
        stock_item_id: fromStock ? form.stock_item_id : null,
        town: form.town.trim() || null,
        county: form.county.trim() || null,
        estate: form.estate.trim() || null,
        contact_phone: form.contact_phone.trim() || null,
        expires_at: `${form.expires_at}T23:59:59`,
        publish: form.publish,
        force,
      });
      toast.success(form.publish ? "Listed." : "Saved as a draft.");
      navigate(`/l/${data.listing.reference}`);
    } catch (err) {
      const message = apiError(err, "The listing could not be saved.");
      if (err?.response?.status === 409 && /force=true/.test(message)) setDuplicate(message);
      else setError(message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <PageSpinner label="Opening the editor…" />;

  const priceLocked = isRateCard || fromStock;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <SokoNav active="new" />
      <header>
        <p className="ds-eyebrow">Soko</p>
        <h1 className="ds-title">{editReference ? `Edit ${editReference}` : "List something"}</h1>
        <p className="ds-meta mt-1">{KINDS[form.kind]?.hint}</p>
      </header>

      <Card className="space-y-4">
        <Select label="What are you listing?" value={form.kind} onChange={changeKind} disabled={Boolean(editReference)}>
          {KIND_OPTIONS.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.options.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </optgroup>
          ))}
        </Select>

        <Input
          label="Title"
          required
          maxLength={200}
          value={form.title}
          onChange={set("title")}
          placeholder="Fresh tilapia, wholesale"
        />
        <Textarea
          label="Description"
          rows={4}
          maxLength={4000}
          value={form.description}
          onChange={set("description")}
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Category" maxLength={80} value={form.category} onChange={set("category")} placeholder="food" />
          <Select
            label="Country"
            value={form.country}
            onChange={set("country")}
            disabled={Boolean(editReference)}
            options={COUNTRIES.map((c) => ({ value: c.code, label: `${c.name} — prices in ${c.currency}` }))}
          />
        </div>

        {engine === "clearance" && !editReference && (
          <Select
            label="From your stock record (optional)"
            value={form.stock_item_id}
            onChange={set("stock_item_id")}
            placeholder="No — I will type the price and quantity"
            options={stockOptions}
          />
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label={`Price in ${currency}`}
            type="number"
            min="0"
            step="0.01"
            value={form.price_amount}
            onChange={set("price_amount")}
            disabled={priceLocked}
            hint={isRateCard ? "Taken from your rate card." : fromStock ? "Taken from the stock record." : ""}
          />
          <Select
            label="Per"
            value={form.price_unit}
            onChange={set("price_unit")}
            disabled={isRateCard}
            options={PRICE_UNITS}
          />
        </div>

        {!isRateCard && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="Quantity available"
              type="number"
              min="0"
              inputMode="numeric"
              value={form.quantity_available}
              onChange={set("quantity_available")}
              disabled={fromStock}
            />
            <Input
              label="Unit"
              maxLength={40}
              value={form.quantity_unit}
              onChange={set("quantity_unit")}
              placeholder="kg, boxes, bags"
              disabled={fromStock}
            />
            <Input
              label="Minimum order"
              type="number"
              min="1"
              inputMode="numeric"
              value={form.min_order_quantity}
              onChange={set("min_order_quantity")}
            />
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <Input label="Town" maxLength={100} value={form.town} onChange={set("town")} />
          <Input label="County" maxLength={100} value={form.county} onChange={set("county")} />
          <Input label="Estate" maxLength={120} value={form.estate} onChange={set("estate")} />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Phone on the listing (optional)" type="tel" maxLength={30} value={form.contact_phone} onChange={set("contact_phone")} />
          <Input
            label="Ends on"
            type="date"
            required
            value={form.expires_at}
            onChange={set("expires_at")}
            hint={engine === "clearance" ? `At most ${MAX_CLEARANCE_DAYS} days from today.` : "A listing that never ends is one nobody can trust."}
          />
        </div>

        {!editReference && (
          <label className="flex items-start gap-2 text-xs text-ink-2">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={form.publish} onChange={set("publish")} />
            <span>Publish now. Leave this off to keep it as a draft only you can see.</span>
          </label>
        )}

        {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        {duplicate && (
          <div role="alert" className="ds-panel space-y-2 p-3">
            <p className="text-xs text-ink-1">{duplicate}</p>
            <Button size="sm" variant="secondary" loading={busy} onClick={() => submit(true)}>
              List it anyway
            </Button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button loading={busy} onClick={() => submit(false)}>
            {editReference ? "Save changes" : form.publish ? "Publish" : "Save as draft"}
          </Button>
          <Button variant="ghost" onClick={() => navigate(-1)}>Cancel</Button>
        </div>
      </Card>
    </div>
  );
}
