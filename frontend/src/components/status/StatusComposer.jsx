import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, ImagePlus, Loader2, MousePointerClick, PackageX, Pin, PinOff, Trash2 } from "lucide-react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import { toast } from "@/components/ui/Toast";
import { apiError, fileAPI, statusesAPI, stockAPI } from "@/lib/api";
import { sokoAPI } from "@/lib/sokoApi";
import { useAuthStore } from "@/stores/authStore";
import { useUIStore } from "@/stores/uiStore";
import { cn } from "@/lib/utils";
import {
  STATUS_CURRENCIES, STATUS_PERIODS, STATUS_PIN_LIMIT, STATUS_PURPOSES, STATUS_TEXT_MAX,
  currencyForCountry, purposeLabel, statusPrice, timeLeft,
} from "@/config/statuses";

/**
 * POST A STATUS — and look after the ones already out.
 *
 * Two tabs, because a seller does two different things here:
 *
 *   POST   what is today? A note, an offer, a reminder, a pinned price, or one
 *          product. The period is asked for, never assumed: 24 hours, 3 days
 *          or 7 days, and a pin is the only thing that outlives it.
 *   YOURS  what is still out, what it reached, and the three controls a seller
 *          needs on a status: pin it to the page, stamp it out of stock, remove it.
 *
 * Nothing here decides a rule. The server refuses a price in a currency the
 * shop does not trade in, a second product, a fourth pin — and its words are
 * what the seller reads.
 */
export default function StatusComposer({ open, onClose, onPosted, initialTab = "post" }) {
  const vendor = useAuthStore((s) => s.vendor);
  const askConfirm = useUIStore((s) => s.askConfirm);
  const [tab, setTab] = useState(initialTab);
  const [body, setBody] = useState("");
  const [purpose, setPurpose] = useState("offer");
  const [price, setPrice] = useState("");
  const [was, setWas] = useState("");
  const [discount, setDiscount] = useState("");
  const [currency, setCurrency] = useState(() => currencyForCountry(vendor?.country));
  const [product, setProduct] = useState("");
  const [hours, setHours] = useState(24);
  const [pinned, setPinned] = useState(false);
  const [mediaUrl, setMediaUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [products, setProducts] = useState({ shelf: [], soko: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mine, setMine] = useState([]);
  const [loadingMine, setLoadingMine] = useState(false);
  const fileInput = useRef(null);

  const showPrice = purpose !== "note" && purpose !== "reminder";

  const loadMine = useCallback(() => {
    setLoadingMine(true);
    Promise.resolve(statusesAPI.mine())
      .then(({ data }) => setMine(data?.statuses || []))
      .catch(() => setMine([]))
      .finally(() => setLoadingMine(false));
  }, []);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setError("");
    // A status is about at most one product, and only the seller's own.
    Promise.resolve(stockAPI.mine())
      .then(({ data }) => {
        const rows = Array.isArray(data) ? data : data?.items || data?.stock || [];
        setProducts((current) => ({
          ...current,
          shelf: rows.map((item) => ({ id: item.id || item.stock_id, name: item.name })).filter((item) => item.id),
        }));
      })
      .catch(() => { /* No shelf yet: the seller can still post a plain offer. */ });
    Promise.resolve(sokoAPI.mine())
      .then(({ data }) => {
        const rows = data?.items || data?.listings || [];
        setProducts((current) => ({
          ...current,
          soko: rows
            .filter((item) => !["withdrawn", "expired"].includes(item.status))
            .map((item) => ({ id: item.id, name: `${item.title} · ${item.reference}` })),
        }));
      })
      .catch(() => { /* Soko is optional here. */ });
    loadMine();
  }, [open, initialTab, loadMine]);

  const uploadPhoto = async (file) => {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const { data } = await fileAPI.upload(file);
      setMediaUrl(data?.url || "");
    } catch (uploadError) {
      setError(apiError(uploadError, "That picture could not be uploaded."));
    } finally {
      setUploading(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const [kind, id] = product ? product.split(":") : ["", ""];
    try {
      await statusesAPI.post({
        kind: mediaUrl ? "photo" : "text",
        body,
        media_url: mediaUrl || null,
        purpose,
        price_amount: showPrice && price !== "" ? Number(price) : null,
        price_currency: showPrice && price !== "" ? currency : null,
        was_amount: showPrice && was !== "" ? Number(was) : null,
        discount_percent: showPrice && discount !== "" ? Number(discount) : null,
        stock_item_id: kind === "stock" ? id : null,
        listing_id: kind === "soko" ? id : null,
        hours,
        pinned,
      });
      setBody("");
      setPrice("");
      setWas("");
      setDiscount("");
      setProduct("");
      setMediaUrl("");
      setPinned(false);
      toast.success(pinned ? "Posted and pinned to your page." : "Posted. It is in the status row now.");
      onPosted?.();
      setTab("yours");
      loadMine();
    } catch (postError) {
      setError(apiError(postError, "That status could not be posted."));
    } finally {
      setBusy(false);
    }
  };

  const act = async (id, call, done) => {
    try {
      await call();
      done?.();
      loadMine();
      onPosted?.();
    } catch (actionError) {
      toast.error(apiError(actionError, "That could not be changed."));
    }
  };

  const remove = async (status) => {
    const confirmed = await askConfirm({
      title: "Remove this status?",
      message: "It leaves the row and your page. The out-of-stock stamp goes with it.",
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!confirmed) return;
    act(status.id, () => statusesAPI.remove(status.id), () => toast.success("Removed."));
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title="Your status"
      description="A daily broadcast: an offer, a reminder, a pinned price, or one product."
    >
      <div role="tablist" aria-label="Status desk" className="mb-3 flex gap-1 rounded-xl bg-surface-2 p-1">
        {[["post", "Post"], ["yours", "Yours"]].map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            data-testid={`status-tab-${value}`}
            onClick={() => setTab(value)}
            className={cn(
              "flex-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors",
              tab === value ? "bg-surface-0 text-ink-1 shadow-xs" : "text-ink-3 hover:text-ink-1",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "post" ? (
        <form onSubmit={submit} className="space-y-3" data-testid="status-form">
          <Textarea
            label="What is today?"
            required
            rows={3}
            maxLength={STATUS_TEXT_MAX}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Lunch plate, 12.30 — office takeouts welcome"
            hint={`${body.length}/${STATUS_TEXT_MAX}`}
          />

          <Select
            label="What is it for?"
            value={purpose}
            onChange={(event) => setPurpose(event.target.value)}
            options={STATUS_PURPOSES.map((item) => ({ value: item.value, label: item.label }))}
            hint={STATUS_PURPOSES.find((item) => item.value === purpose)?.hint}
          />

          {showPrice && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Input
                label="Price"
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                placeholder="350"
              />
              <Input
                label="Was"
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                value={was}
                onChange={(event) => setWas(event.target.value)}
                placeholder="500"
                hint="For a price drop"
              />
              <Input
                label="Off %"
                type="number"
                min="1"
                max="90"
                inputMode="numeric"
                value={discount}
                onChange={(event) => setDiscount(event.target.value)}
                placeholder="30"
              />
              <Select
                label="Currency"
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
                options={STATUS_CURRENCIES.map((code) => ({ value: code, label: code }))}
                hint="Never converted"
              />
            </div>
          )}

          <Select
            label="About a product?"
            value={product}
            onChange={(event) => setProduct(event.target.value)}
            placeholder="No product — just the status"
            hint={purpose === "merch" ? "A merch status needs one." : "At most one, and only your own."}
          >
            {products.shelf.length > 0 && (
              <optgroup label="Your shelf">
                {products.shelf.map((item) => (
                  <option key={`stock:${item.id}`} value={`stock:${item.id}`}>{item.name}</option>
                ))}
              </optgroup>
            )}
            {products.soko.length > 0 && (
              <optgroup label="Your Soko listings">
                {products.soko.map((item) => (
                  <option key={`soko:${item.id}`} value={`soko:${item.id}`}>{item.name}</option>
                ))}
              </optgroup>
            )}
          </Select>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Select
              label="How long does it run?"
              value={hours}
              onChange={(event) => setHours(Number(event.target.value))}
              options={STATUS_PERIODS.map((period) => ({ value: period.hours, label: period.label }))}
              hint="It ends by itself. Nothing stays forever."
            />
            <div className="flex flex-col justify-end">
              <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-edge-2 px-3 text-xs font-semibold text-ink-2">
                <input
                  type="checkbox"
                  checked={pinned}
                  onChange={(event) => setPinned(event.target.checked)}
                  data-testid="status-pin"
                  className="h-4 w-4 accent-brand-600"
                />
                <Pin size={13} aria-hidden="true" />
                Pin to my page ({STATUS_PIN_LIMIT} at most)
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              aria-label="Add a picture"
              onChange={(event) => uploadPhoto(event.target.files?.[0])}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={uploading ? Loader2 : ImagePlus}
              loading={uploading}
              onClick={() => fileInput.current?.click()}
            >
              {mediaUrl ? "Change picture" : "Add a picture"}
            </Button>
            {mediaUrl && (
              <button
                type="button"
                onClick={() => setMediaUrl("")}
                className="text-2xs font-bold text-ink-3 underline"
              >
                Remove picture
              </button>
            )}
          </div>

          {error && <p role="alert" className="text-2xs font-medium text-red-600 dark:text-red-400">{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
            <Button type="submit" loading={busy} data-testid="status-submit">Post status</Button>
          </div>
        </form>
      ) : (
        <div className="space-y-2" data-testid="status-mine">
          {loadingMine && <p className="text-2xs text-ink-4">Loading your statuses…</p>}
          {!loadingMine && mine.length === 0 && (
            <p className="rounded-xl border border-dashed border-edge-2 px-4 py-6 text-center text-xs text-ink-3">
              Nothing is out. Post today’s offer and it appears in the row for the period you choose.
            </p>
          )}
          {mine.map((status) => (
            <article key={status.id} className="rounded-xl border border-edge-1 bg-surface-0 p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-surface-2 px-2 py-0.5 text-micro font-bold uppercase tracking-wide text-ink-2">
                  {purposeLabel(status.purpose)}
                </span>
                {status.pinned && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-micro font-bold text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                    <Pin size={10} aria-hidden="true" /> Pinned
                  </span>
                )}
                {status.out_of_stock && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-micro font-bold text-white">
                    <PackageX size={10} aria-hidden="true" /> Out of stock
                  </span>
                )}
                <span className="ml-auto text-2xs text-ink-4">
                  {status.live ? timeLeft(status.expires_at) : "Ended — kept by its pin"}
                </span>
              </div>
              {status.body && <p className="mt-2 text-sm font-semibold text-ink-1">{status.body}</p>}
              {status.price_amount != null && (
                <p className="mt-1 text-sm font-black text-brand-700 dark:text-brand-300">{statusPrice(status)}</p>
              )}
              <p className="mt-2 flex items-center gap-3 text-2xs text-ink-3">
                <span className="inline-flex items-center gap-1"><Eye size={12} aria-hidden="true" />{status.view_count} reached</span>
                <span className="inline-flex items-center gap-1"><MousePointerClick size={12} aria-hidden="true" />{status.tap_count} opened</span>
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Button
                  size="xs"
                  variant="secondary"
                  icon={status.pinned ? PinOff : Pin}
                  onClick={() => act(status.id, () => statusesAPI.pin(status.id, !status.pinned))}
                >
                  {status.pinned ? "Unpin" : "Pin to page"}
                </Button>
                <Button
                  size="xs"
                  variant="secondary"
                  icon={PackageX}
                  onClick={() => act(status.id, () => statusesAPI.stock(status.id, status.out_of_stock))}
                >
                  {status.out_of_stock ? "Back in stock" : "Out of stock"}
                </Button>
                <Button
                  size="xs"
                  variant="dangerGhost"
                  icon={Trash2}
                  onClick={() => remove(status)}
                >
                  Remove
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </Modal>
  );
}
