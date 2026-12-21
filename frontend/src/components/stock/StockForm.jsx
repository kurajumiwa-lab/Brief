import { useEffect, useState } from "react";
import { Image, ClipboardList, Check } from "lucide-react";
import PhotoUploader from "@/components/media/PhotoUploader";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Button from "@/components/ui/Button";
import { toast } from "@/components/ui/Toast";
import { STOCK_UNITS } from "@/config/constants";
import { PAYMENT_METHODS } from "@/config/paymentMethods";
import { useStockStore } from "@/stores/stockStore";
import { apiError } from "@/lib/api";
import { numOrNull, splitList } from "@/lib/utils";
import { cn } from "@/lib/utils";

// ─────────────────────────────────────────────────────────────────────────────
// STOCK FORM — the honest ways stock gets on the shelf.
//
// Create mode offers three doors, simplest first:
//   * PHOTO + NOTE — a picture of the item, its name, the price, the count.
//     The photo is uploaded through /api/files/upload and rides on the row.
//   * TEMPLATE — the common items of a shop type, as NAMES ONLY. You price
//     the ones you actually stock; blank lines are skipped, never filled
//     with a number the app would have to invent.
//   * FULL FORM — every field the row allows (SKU, tiers, quality, tags).
// Edit mode shows the full form only — a row already exists to edit.
// ─────────────────────────────────────────────────────────────────────────────

const TEMPLATES = [
  { id: "general", label: "General store", items: ["500ml cooking oil", "1kg sugar", "500g red tea", "2kg maize flour", "500ml dish soap", "2kg washing soap", "1L milk", "1kg salt", "100g matches", "1 roll tissue"] },
  { id: "food", label: "Food & beverages", items: ["1L milk", "500g maize flour", "1kg rice", "1L cooking oil", "500g green lentils", "1kg sugar", "1L tomato sauce", "500g beans", "100g red tea", "500g githeri mix"] },
  { id: "household", label: "Household & cleaning", items: ["500ml dish soap", "2kg washing soap", "1L floor cleaner", "1 roll tissue", "100g matches", "1L disinfectant", "500ml surface cleaner", "1 pack sponges", "1 roll garbage bags", "1L air freshener"] },
];

const MODES = [
  { id: "photo", label: "Photo + note", icon: Image },
  { id: "template", label: "Template", icon: ClipboardList },
];

// ── Photo + note ─────────────────────────────────────────────────────────────
function PhotoNoteForm({ onDone }) {
  const { add } = useStockStore();
  const [photos, setPhotos] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState({ name: "", price: "", quantity: "", unit: "units" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    if (saving || uploading) return;
    const price = Number(form.price);
    if (!form.name.trim()) return setError("Give the item a name");
    if (!Number.isFinite(price) || price <= 0) return setError("The price must be a number above zero");
    // Photos are a must on the shelf: a buyer scrolling a feed decides from the
    // picture before reading a single word of the listing. Saving without one
    // used to succeed silently and leave a card that looked broken.
    if (!photos.length) return setError("Add a photo — buyers decide from the picture, not the title");
    setSaving(true);
    setError("");
    try {
      const qty = form.quantity === "" ? 1 : Number(form.quantity || 0);
      const saved = await add({
        name: form.name.trim(),
        quantity_in_stock: qty,
        unit_of_measure: form.unit,
        unit_price: price,
        visible_to_network: true,
        images: photos,
      });
      toast.success(`${saved.name} is on the shelf`);
      onDone?.(saved);
    } catch (err) {
      setError(apiError(err, "Couldn't add the item"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <PhotoUploader value={photos} onChange={setPhotos} onBusyChange={setUploading} inputLabel="Choose photos for this listing" max={12} label="Product photos" hint="Add up to 12 photos. The first is the cover; buyers can view all photos on the listing." />

      <Input label="Item name" required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Sukuma wiki" />
      <div className="grid grid-cols-3 gap-3">
        <Input label="Price (KES)" type="number" min="0" step="any" required value={form.price} onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} placeholder="unit price" prefix="KES" />
        <Input label="Quantity" type="number" min="0" step="any" value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} placeholder="0" />
        <Select label="Unit" value={form.unit} onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))} options={STOCK_UNITS.map((u) => ({ value: u, label: u }))} />
      </div>

      {error && <p className="text-xs text-red-600 dark:text-red-400 font-medium" role="alert">{error}</p>}
      <Button type="submit" loading={saving || uploading} disabled={saving || uploading} fullWidth>
        Add to my stock
      </Button>
      <p className="text-2xs text-ink-4 text-center">Saved as a live line — the network can source it the moment it lands.</p>
    </form>
  );
}

// ── Template ─────────────────────────────────────────────────────────────────
function TemplateForm({ onDone }) {
  const { add } = useStockStore();
  const [tplId, setTplId] = useState(null);
  const [rows, setRows] = useState({}); // name → { qty, price }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tpl = TEMPLATES.find((t) => t.id === tplId) || null;

  const pricedCount = tpl
    ? tpl.items.filter((n) => {
        const r = rows[n] || {};
        const p = Number(r.price);
        return r.price !== undefined && r.price !== "" && Number.isFinite(p) && p > 0;
      }).length
    : 0;

  const submit = async () => {
    if (!tpl) return;
    const priced = tpl.items.filter((n) => Number(rows[n]?.price) > 0);
    if (priced.length === 0) return setError("Price at least one item — blank lines are skipped, never filled in");
    setBusy(true);
    setError("");
    let added = 0;
    const failures = [];
    for (const name of priced) {
      const r = rows[name];
      try {
        await add({
          name,
          quantity_in_stock: Number(r.qty || 0),
          unit_of_measure: "units",
          unit_price: Number(r.price),
        });
        added += 1;
      } catch (err) {
        failures.push(`${name}: ${apiError(err, "refused")}`);
      }
    }
    setBusy(false);
    if (added > 0) toast.success(`${added} item${added === 1 ? "" : "s"} added to your shelf`);
    if (failures.length > 0) setError(failures.join(" · "));
    if (added > 0) onDone?.();
  };

  if (!tpl) {
    return (
      <div className="space-y-2">
        {TEMPLATES.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => { setTplId(t.id); setRows({}); setError(""); }}
            className="w-full text-left glass glass-hover rounded-2xl p-3.5 transition-colors"
          >
            <p className="text-sm font-semibold text-ink-1">{t.label}</p>
            <p className="text-2xs text-ink-4 mt-0.5">{t.items.length} common items · you price the ones you have</p>
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-ink-1">{tpl.label}</p>
        <button type="button" onClick={() => setTplId(null)} className="text-2xs font-semibold text-ink-4 underline hover:text-ink-2">
          Change
        </button>
      </div>
      <div className="rounded-2xl bg-surface-1 divide-y divide-edge-1 max-h-72 overflow-y-auto">
        {tpl.items.map((name) => (
          <div key={name} className="flex items-center gap-2 px-3 py-2">
            <p className="flex-1 text-xs text-ink-2 truncate">{name}</p>
            <input
              value={rows[name]?.qty ?? ""}
              onChange={(e) => setRows((r) => ({ ...r, [name]: { ...r[name], qty: e.target.value } }))}
              type="number" min="0" inputMode="numeric" placeholder="qty"
              className="w-14 px-2 py-1.5 rounded-lg bg-surface-0 text-xs text-right tabular-nums text-ink-1 placeholder:text-ink-4 focus:outline-none focus:ring-1 focus:ring-brand-500/50"
              aria-label={`${name} quantity`}
            />
            <input
              value={rows[name]?.price ?? ""}
              onChange={(e) => setRows((r) => ({ ...r, [name]: { ...r[name], price: e.target.value } }))}
              type="number" min="0" inputMode="decimal" placeholder="KES"
              className="w-20 px-2 py-1.5 rounded-lg bg-surface-0 text-xs text-right tabular-nums text-ink-1 placeholder:text-ink-4 focus:outline-none focus:ring-1 focus:ring-brand-500/50"
              aria-label={`${name} price`}
            />
          </div>
        ))}
      </div>
      {error && <p className="text-xs text-red-600 dark:text-red-400 font-medium" role="alert">{error}</p>}
      <Button onClick={submit} loading={busy} disabled={pricedCount === 0} icon={Check} fullWidth>
        Add {pricedCount} priced item{pricedCount === 1 ? "" : "s"}
      </Button>
      <p className="text-2xs text-ink-4 text-center">Names only — prices are yours to state. Blank lines are skipped.</p>
    </div>
  );
}

// ── Full form (the original row editor) ──────────────────────────────────────
const blank = {
  name: "",
  sku: "",
  category: "",
  quantity_in_stock: "",
  unit_of_measure: "units",
  cost_price: "",
  wholesale_price: "",
  unit_price: "",
  min_order_quantity: "1",
  visible_to_network: true,
  tags: "",
  warranty_days: "",
  returns_days: "",
  delivery_note: "",
  payment_methods: [],
  is_bundle: false,
  bundle_contents: "",
  diaspora_gift: false,
};

const fromItem = (item) =>
  item
    ? {
        name: item.name || "",
        sku: item.sku || "",
        category: item.category || "",
        quantity_in_stock: item.quantity_in_stock ?? "",
        unit_of_measure: item.unit_of_measure || "units",
        cost_price: item.cost_price ?? "",
        wholesale_price: item.wholesale_price ?? "",
        unit_price: item.unit_price ?? "",
        min_order_quantity: item.min_order_quantity ?? "1",
        visible_to_network: item.visible_to_network ?? true,
        tags: (item.tags || []).join(", "),
        warranty_days: item.warranty_days ?? "",
        returns_days: item.returns_days ?? "",
        delivery_note: item.delivery_note || "",
        payment_methods: Array.isArray(item.payment_methods) ? [...item.payment_methods] : [],
        is_bundle: item.is_bundle === true,
        bundle_contents: item.bundle_contents || "",
        diaspora_gift: item.diaspora_gift === true,
      }
    : blank;

function FullForm({ item, onDone, onCancel }) {
  const { add, update, categories } = useStockStore();
  const [form, setForm] = useState(() => fromItem(item));
  const [photos, setPhotos] = useState(() => item?.images || []);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  useEffect(() => { setForm(fromItem(item)); setPhotos(item?.images || []); }, [item]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (saving || uploading) return;
    const errs = {};
    if (!form.name.trim()) errs.name = "Give it a name";
    if (form.quantity_in_stock !== "" && Number(form.quantity_in_stock) < 0) errs.quantity_in_stock = "Can't be negative";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    const payload = {
      name: form.name.trim(),
      sku: form.sku.trim() || null,
      category: form.category.trim() || null,
      quantity_in_stock: Number(form.quantity_in_stock || 0),
      unit_of_measure: form.unit_of_measure,
      cost_price: numOrNull(form.cost_price),
      wholesale_price: numOrNull(form.wholesale_price),
      unit_price: numOrNull(form.unit_price),
      min_order_quantity: Number(form.min_order_quantity || 1),
      visible_to_network: !!form.visible_to_network,
      // Terms are seller-declared promises at the point of sale. Blank sends
      // an explicit null so a promise can be taken back off the shelf.
      warranty_days: form.warranty_days === "" ? null : Number(form.warranty_days),
      returns_days: form.returns_days === "" ? null : Number(form.returns_days),
      delivery_note: form.delivery_note.trim() || null,
      payment_methods: form.payment_methods.length ? form.payment_methods : null,
      is_bundle: form.is_bundle ? true : null,
      bundle_contents: form.is_bundle ? form.bundle_contents.trim() || null : null,
      diaspora_gift: form.diaspora_gift ? true : null,
      // The gift declaration is findable in the diaspora search by the same
      // tag the form shows the seller — never hidden magic.
      tags: [
        ...splitList(form.tags).filter((t) => t !== "diaspora-gift"),
        ...(form.diaspora_gift ? ["diaspora-gift"] : []),
      ],
      ...(!item || Array.isArray(item.images) || photos.length ? { images: photos } : {}),
    };
    setSaving(true);
    try {
      const saved = item ? await update(item.id, payload) : await add(payload);
      toast.success(item ? "Stock updated" : `${saved.name} is on the shelf`);
      onDone?.(saved);
    } catch (err) {
      toast.error(apiError(err, "Couldn't save stock"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <PhotoUploader value={photos} onChange={setPhotos} onBusyChange={setUploading} max={12} label="Product photos" hint="The first photo is the cover. Buyers can view all photos on your listing." />
      <div className="grid sm:grid-cols-2 gap-3">
        <Input label="Item name" required value={form.name} onChange={set("name")} error={errors.name} placeholder="Sukuma wiki" wrapperClassName="sm:col-span-2" />
        <Input label="SKU" value={form.sku} onChange={set("sku")} placeholder="SUK-1" className="font-mono" />
        <Input label="Category" value={form.category} onChange={set("category")} placeholder="vegetables" list="stock-categories" />
        <datalist id="stock-categories">
          {categories.map((c) => (
            <option key={c.category || c} value={c.category || c} />
          ))}
        </datalist>
        <Input label="Quantity in stock" type="number" min="0" step="any" value={form.quantity_in_stock} onChange={set("quantity_in_stock")} error={errors.quantity_in_stock} />
        <Select label="Unit" value={form.unit_of_measure} onChange={set("unit_of_measure")} options={STOCK_UNITS.map((u) => ({ value: u, label: u }))} />
      </div>

      <div>
        <p className="text-xs font-medium text-ink-3 mb-1.5">Pricing (KES, optional)</p>
        <div className="grid grid-cols-3 gap-3">
          <Input type="number" min="0" step="any" value={form.cost_price} onChange={set("cost_price")} placeholder="cost" prefix="KES" />
          <Input type="number" min="0" step="any" value={form.wholesale_price} onChange={set("wholesale_price")} placeholder="wholesale" prefix="KES" />
          <Input type="number" min="0" step="any" value={form.unit_price} onChange={set("unit_price")} placeholder="unit price" prefix="KES" />
        </div>
        <p className="text-2xs text-ink-4 mt-1">Businesses sourcing from you pay the unit price unless you agree otherwise in a deal.</p>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <Input label="Minimum order" type="number" min="1" step="1" value={form.min_order_quantity} onChange={set("min_order_quantity")} />
        <Input label="Tags" value={form.tags} onChange={set("tags")} placeholder="fresh, farm-gate, organic" hint="Comma separated" />
      </div>

      {/* Terms buyers see at the point of sale (docs/market-read-sharkninja.md).
          Seller-declared: what you promise is what is shown, nothing is added. */}
      <div className="grid sm:grid-cols-2 gap-3">
        <Input
          label="Seller warranty (days)"
          type="number"
          min="0"
          step="1"
          value={form.warranty_days}
          onChange={set("warranty_days")}
          placeholder="365"
          hint="e.g. 365 for one year. Blank = nothing promised."
        />
        <Input
          label="Returns window (days)"
          type="number"
          min="0"
          step="1"
          value={form.returns_days}
          onChange={set("returns_days")}
          placeholder="7"
          hint="e.g. 7. Blank = nothing promised."
        />
        <Input
          label="Delivery terms"
          value={form.delivery_note}
          onChange={set("delivery_note")}
          placeholder="Free delivery in Nairobi over KSh 5,000 · parcel upcountry available"
          hint="Your words, shown as written on the listing. Max 200 characters."
          wrapperClassName="sm:col-span-2"
          maxLength={200}
        />
      </div>

      {/* Payment promises (docs/market-read-sharkninja.md P1): ticked chips
          only — the chip a buyer sees is exactly what you promise here. Money
          always moves directly between you and the buyer. */}
      <div>
        <p className="text-2xs font-semibold text-ink-2 mb-1.5">How you take payment</p>
        <div className="flex flex-wrap gap-2">
          {PAYMENT_METHODS.map(({ value, label }) => {
            const checked = form.payment_methods.includes(value);
            return (
              <label
                key={value}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer ${
                  checked ? "border-brand-500 bg-brand-500/10 text-ink-1" : "border-edge-1 bg-surface-1 text-ink-3"
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  className="accent-brand-500 w-3.5 h-3.5"
                  onChange={() =>
                    setForm((f) => ({
                      ...f,
                      payment_methods: checked
                        ? f.payment_methods.filter((c) => c !== value)
                        : [...f.payment_methods, value],
                    }))
                  }
                />
                {label}
              </label>
            );
          })}
        </div>
        <p className="text-2xs text-ink-4 mt-1">
          Ticked chips are shown on the listing as promises. Pay in 3 is your own plan — money
          still moves directly between you and the buyer.
        </p>
      </div>

      {/* Bundles + gifting (docs/market-read-sharkninja.md P2+P3): declared
          exactly, shown exactly. */}
      <div className="space-y-2.5">
        <label className="flex items-center gap-2.5 rounded-lg border border-edge-1 bg-surface-1 px-3 py-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={form.is_bundle}
            onChange={set("is_bundle")}
            className="accent-brand-500 w-4 h-4"
          />
          <span className="text-sm text-ink-2">This is a bundle (2–3 goods, one price)</span>
        </label>
        {form.is_bundle && (
          <Input
            label="What is in the bundle"
            value={form.bundle_contents}
            onChange={set("bundle_contents")}
            placeholder="1 air fryer + 2 accessories"
            hint="Shown on the listing exactly as written. Max 200 characters."
            maxLength={200}
          />
        )}
        <label className="flex items-center gap-2.5 rounded-lg border border-edge-1 bg-surface-1 px-3 py-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={form.diaspora_gift}
            onChange={set("diaspora_gift")}
            className="accent-brand-500 w-4 h-4"
          />
          <span className="text-sm text-ink-2">
            Diaspora gifts — I deliver gifts within Kenya for buyers abroad
            <span className="block text-2xs text-ink-4">
              Adds the <span className="font-mono">diaspora-gift</span> tag so the gift search finds it.
              Buyers pay you directly.
            </span>
          </span>
        </label>
      </div>

      <label className="flex items-center gap-2.5 rounded-lg border border-edge-1 bg-surface-1 px-3 py-2.5 cursor-pointer">
        <input type="checkbox" checked={form.visible_to_network} onChange={set("visible_to_network")} className="accent-brand-500 w-4 h-4" />
        <span className="text-sm text-ink-2">Visible to the network</span>
        <span className="ml-auto text-2xs text-ink-4">Other businesses can source it</span>
      </label>

      <div className="flex items-center justify-end gap-2 pt-1">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={saving || uploading} disabled={saving || uploading}>
          {item ? "Save changes" : "Add to shelf"}
        </Button>
      </div>
    </form>
  );
}

/** Create (no `item`) or edit (`item`) a stock line. Calls `onDone(item)` on success. */
export default function StockForm({ item, onDone, onCancel }) {
  const [mode, setMode] = useState("photo");
  const isCreate = !item;

  return (
    <div className="space-y-4">
      {isCreate && (
        <div className="flex items-center gap-1 p-1 rounded-xl bg-surface-2 w-fit" role="tablist">
          {MODES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              role="tab"
              aria-selected={mode === id}
              onClick={() => setMode(id)}
              className={cn(
                "px-3.5 h-8 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-all",
                mode === id ? "bg-brand-500/20 text-brand-600 dark:text-brand-400" : "text-ink-4 hover:text-ink-2"
              )}
            >
              <Icon size={13} />
              {label}
            </button>
          ))}
          <button
            role="tab"
            aria-selected={mode === "full"}
            onClick={() => setMode("full")}
            className={cn(
              "px-3.5 h-8 rounded-lg text-xs font-medium transition-all",
              mode === "full" ? "bg-brand-500/20 text-brand-600 dark:text-brand-400" : "text-ink-4 hover:text-ink-2"
            )}
          >
            Full form
          </button>
        </div>
      )}
      {isCreate && mode === "photo" && <PhotoNoteForm onDone={onDone} />}
      {isCreate && mode === "template" && <TemplateForm onDone={onDone} />}
      {(item || mode === "full") && <FullForm item={item} onDone={onDone} onCancel={isCreate ? undefined : onCancel} />}
    </div>
  );
}
