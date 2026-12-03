import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Camera, Check, Copy, Eye, Globe, Share2, Trash2, X } from "lucide-react";
import Avatar from "@/components/ui/Avatar";
import { RegionCard } from "@/components/regions/RegionsGrid";
import Card, { CardHeader, CardTitle } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import { PageSpinner } from "@/components/ui/Spinner";
import { toast } from "@/components/ui/Toast";
import SocialTrustEditor from "@/components/social/SocialTrustEditor";
import { fileAPI, businessPagesAPI, apiError } from "@/lib/api";
import { pageAddress, shareLinks } from "@/lib/pageShare";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/authStore";
import {
  ABOUT_MAX, SECTION_OPTIONS, TAGLINE_MAX, aboutSource, toPayload, validatePage,
} from "./pageEditorRules";

/**
 * The comparable part of the form. Used only to answer "is there anything to
 * save?" — never sent anywhere. Key order is fixed by construction, so two
 * identical forms always produce the same string.
 */
function formSnapshot(form) {
  if (!form) return "";
  return JSON.stringify({
    display_name: form.display_name, phone: form.phone, town: form.town,
    tagline: form.tagline, about: form.about, category: form.category, preset: form.preset,
    discoverable: form.discoverable, show_whatsapp: form.show_whatsapp,
    show_offers: form.show_offers, show_hours: form.show_hours,
    show_credentials: form.show_credentials,
    payment_type: form.payment_type, payment_number: form.payment_number,
    payment_account: form.payment_account,
  });
}

/**
 * PUBLIC PAGE EDITOR — /my-page. The owner edits their own Page: a tagline, About text
 * (blank = the business description), and which sections show. Only the owner can save.
 */
export default function PageEditor() {
  const vendor = useAuthStore((s) => s.vendor);
  const [form, setForm] = useState(null);
  const [pages, setPages] = useState([]);
  const [pageId, setPageId] = useState(null);
  const [activePage, setActivePage] = useState(null);
  const [offerings, setOfferings] = useState([]);
  const [offeringName, setOfferingName] = useState("");
  const [offeringPrice, setOfferingPrice] = useState("");
  const [offeringKind, setOfferingKind] = useState("product");
  const [creatingPage, setCreatingPage] = useState(false);
  const [newPage, setNewPage] = useState({ name: "", handle: "", category: "", description: "", location: "" });
  const [creatingPageSaving, setCreatingPageSaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [visibilitySaving, setVisibilitySaving] = useState(false);
  const [newHandle, setNewHandle] = useState("");
  const [handleSaving, setHandleSaving] = useState(false);
  const [logoUrl, setLogoUrl] = useState(vendor?.logo_url || vendor?.avatar_url || "");
  const [logoSaving, setLogoSaving] = useState(false);
  const logoInputRef = useRef(null);
  const offeringsRequest = useRef(0);
  // What was last saved, so the bar can say honestly whether there is anything
  // to save. A form that never admits to being dirty makes people hunt for a
  // button; one that does makes the next step obvious.
  const [saved, setSaved] = useState(null);

  const applyPage = useCallback((page) => {
    const loaded = { tagline: page.tagline || "", about: page.about || page.description || "", category: page.category || (page.categories || [])[0] || "",
      show_offers: page.show_offers !== false, show_hours: page.show_hours !== false, show_credentials: page.show_credentials !== false,
      display_name: page.display_name || page.name || "", phone: page.phone || "", town: page.town || page.location || "", preset: page.preset || "service", discoverable: page.discoverable !== false, show_whatsapp: !!page.show_whatsapp, payment_type: page.payment_type || "", payment_number: page.payment_number || "", payment_account: page.payment_account || "" };
    setActivePage(page);
    setPageId(page.id);
    setForm(loaded);
    setSaved(formSnapshot(loaded));
    setLogoUrl(page.logo_url || "");
    const requestId = ++offeringsRequest.current;
    setOfferings([]);
    setOfferingName("");
    setOfferingPrice("");
    try { localStorage.setItem("brief.activeBusinessPage", page.id); } catch { /* private browsing */ }
    businessPagesAPI.offerings(page.id).then(({ data }) => {
      if (requestId === offeringsRequest.current) setOfferings(data.offerings || []);
    }).catch(() => {
      if (requestId === offeringsRequest.current) setOfferings([]);
    });
  }, []);

  const loadPages = useCallback(async (preferredId) => {
    const { data } = await businessPagesAPI.list();
    setPages(data.pages || []);
    let storedId = null;
    try { storedId = localStorage.getItem("brief.activeBusinessPage"); } catch { /* private browsing */ }
    const selected = (data.pages || []).find((p) => p.id === preferredId)
      || (data.pages || []).find((p) => p.id === storedId)
      || (data.pages || []).find((p) => p.is_primary) || data.pages?.[0];
    if (selected) applyPage(selected);
  }, [applyPage]);

  useEffect(() => {
    loadPages().catch((e) => toast.error(apiError(e, "Could not load your business pages.")));
  }, [loadPages]);

  if (!form) return <PageSpinner />;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggle = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.checked }));

  // Called from the form's submit and from the fixed save bar, so the event is
  // optional: one function, one save, whichever button was pressed.
  async function save(e) {
    e?.preventDefault();
    const problem = validatePage(form);
    if (problem) return toast.error(problem);
    setSaving(true);
    try {
      const { data } = await businessPagesAPI.update(pageId, { ...toPayload(form), name: form.display_name, category: form.category, categories: form.category ? [form.category] : [], phone: form.phone, town: form.town, preset: form.preset, discoverable: form.discoverable, show_whatsapp: form.show_whatsapp, payment_type: form.payment_type || null, payment_number: form.payment_number || null, payment_account: form.payment_account || null });
      const next = {
        ...form, ...data,
        phone: data.phone || "", town: data.town || "",
        payment_type: data.payment_type || "", payment_number: data.payment_number || "",
        payment_account: data.payment_account || "",
      };
      setForm(next);
      // The bar goes back to "All changes saved" from the form the server echoed,
      // not from what was sent — otherwise a normalised field reads as dirty.
      setSaved(formSnapshot(next));
      setActivePage(data);
      setPages((current) => current.map((page) => page.id === data.id ? data : page));
      toast.success("Page saved. It is live now.");
    } catch (err) {
      toast.error(apiError(err, "Could not save your Page."));
    } finally {
      setSaving(false);
    }
  }

  async function handleLogoUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoSaving(true);
    try {
      const { data: uploaded } = await fileAPI.upload(file);
      const url = uploaded?.url || uploaded?.file_url || "";
      if (!url) throw new Error("Upload did not return an image URL.");
      await businessPagesAPI.update(pageId, { logo_url: url });
      setLogoUrl(url);
      setActivePage((page) => ({ ...page, logo_url: url }));
      toast.success("Business page logo updated.");
    } catch (err) {
      toast.error(apiError(err, "Could not update your logo."));
    } finally {
      setLogoSaving(false);
      if (logoInputRef.current) logoInputRef.current.value = "";
    }
  }

  async function handleLogoRemove() {
    setLogoSaving(true);
    try {
      await businessPagesAPI.update(pageId, { logo_url: null });
      setLogoUrl("");
      setActivePage((page) => ({ ...page, logo_url: null }));
      toast.success("Logo removed.");
    } catch (err) {
      toast.error(apiError(err, "Could not remove your logo."));
    } finally {
      setLogoSaving(false);
    }
  }

  const handle = activePage?.handle;
  const links = shareLinks({ handle, title: form.display_name || "My page" });

  async function changeVisibility(e) {
    const next = e.target.checked;
    setVisibilitySaving(true);
    try {
      const { data } = await businessPagesAPI.update(pageId, { discoverable: next });
      setActivePage(data);
      setPages((current) => current.map((page) => page.id === data.id ? data : page));
      setForm((f) => ({ ...f, discoverable: next }));
      // This toggle saves on its own, so the baseline moves with it — otherwise
      // the save bar would keep saying "unsaved changes" for a change already saved.
      setSaved((prev) => {
        if (prev === null) return prev;
        return formSnapshot({ ...form, discoverable: next });
      });
    }
    catch (err) { toast.error(apiError(err, "Could not update discovery visibility.")); }
    finally { setVisibilitySaving(false); }
  }

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(links.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // The address stays visible and selectable.
    }
  }

  const dirty = saved !== null && formSnapshot(form) !== saved;

  async function switchPage(nextId) {
    if (saving) return;
    if (dirty && !window.confirm("Discard unsaved changes and switch business pages?")) return;
    const selected = pages.find((page) => page.id === nextId);
    if (selected) applyPage(selected);
  }

  async function createPage(event) {
    event?.preventDefault();
    if (dirty && !window.confirm("Discard unsaved changes and create a new business page?")) return;
    if (!newPage.name.trim() || !newPage.handle.trim()) return;
    setCreatingPageSaving(true);
    try {
      const { data } = await businessPagesAPI.create({
        name: newPage.name.trim(), handle: newPage.handle.trim(), category: newPage.category.trim() || null,
        categories: newPage.category.trim() ? [newPage.category.trim()] : [],
        description: newPage.description.trim() || null, location: newPage.location.trim() || null,
        preset: "service",
      });
      setPages((current) => [...current, data]);
      applyPage(data);
      setNewPage({ name: "", handle: "", category: "", description: "", location: "" });
      setCreatingPage(false);
      toast.success("Business page created.");
    } catch (err) { toast.error(apiError(err, "Could not create this business page.")); }
    finally { setCreatingPageSaving(false); }
  }

  function setNewPageName(value) {
    const handle = value.trim().toLowerCase().normalize("NFKD").replace(/[\\u0300-\\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);
    setNewPage((current) => ({ ...current, name: value, handle: current.handle ? current.handle : handle }));
  }

  async function addOffering(event) {
    event.preventDefault();
    if (!offeringName.trim()) return;
    try {
      const { data } = await businessPagesAPI.createOffering(pageId, { kind: offeringKind, name: offeringName.trim(), price_kes: offeringPrice === "" ? null : Number(offeringPrice) });
      setOfferings((current) => [data, ...current]);
      setOfferingName("");
      setOfferingPrice("");
      toast.success("Offering added to this page.");
    } catch (err) { toast.error(apiError(err, "Could not add this offering.")); }
  }

  async function renameOffering(offering) {
    const name = window.prompt("Edit this offering name", offering.name);
    if (!name?.trim()) return;
    const priceText = window.prompt("Set a price in KES, or leave blank for no listed price", offering.price_kes ?? "");
    if (priceText === null) return;
    const price = priceText.trim() === "" ? null : Number(priceText);
    if (price !== null && (!Number.isFinite(price) || price < 0)) return toast.error("Enter a valid non-negative KES price.");
    try {
      const { data } = await businessPagesAPI.updateOffering(pageId, offering.id, { name: name.trim(), price_kes: price });
      setOfferings((current) => current.map((row) => row.id === offering.id ? data : row));
    } catch (err) { toast.error(apiError(err, "Could not update this offering.")); }
  }

  async function deleteOffering(offeringId) {
    try {
      await businessPagesAPI.removeOffering(pageId, offeringId);
      setOfferings((current) => current.filter((row) => row.id !== offeringId));
    } catch (err) { toast.error(apiError(err, "Could not remove this offering.")); }
  }

  async function makePrimary() {
    try {
      const { data } = await businessPagesAPI.setPrimary(pageId);
      setActivePage(data);
      await loadPages(pageId);
      toast.success("Primary business page updated.");
    } catch (err) { toast.error(apiError(err, "Could not change the primary page.")); }
  }

  async function deletePage() {
    if (pages.length <= 1) return toast.error("Keep at least one business page on your account.");
    if (saving) return;
    if (dirty && !window.confirm("Discard unsaved changes and delete this business page?")) return;
    if (!window.confirm(`Delete “${activePage?.name}”? Its page-owned offerings will also be deleted.`)) return;
    try {
      await businessPagesAPI.remove(pageId);
      await loadPages();
      toast.success("Business page deleted.");
    } catch (err) { toast.error(apiError(err, "Could not delete this business page.")); }
  }

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 pb-28 pt-6">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Your business page</h1>
          <p className="text-sm text-ink-3 mt-1">What customers see when they discover your business. Only you can change it.</p>
        </div>
        {handle && <Link to={`/p/${handle}`} className="text-sm text-brand-700 underline whitespace-nowrap">Preview storefront</Link>}
      </header>

      <section className="flex flex-wrap items-end gap-3 rounded-xl border border-edge-1 bg-surface-0 p-3" aria-label="Manage business pages">
        <label className="min-w-[220px] flex-1 text-xs font-semibold text-ink-2">Your business pages
          <select aria-label="Active business page" value={pageId || ""} onChange={(event) => switchPage(event.target.value)} className="mt-1 block w-full rounded-lg border border-edge-1 bg-surface-0 px-3 py-2 text-sm text-ink-1">
            {pages.map((page) => <option key={page.id} value={page.id}>{page.name}{page.is_primary ? " · primary" : ""} — /p/{page.handle}</option>)}
          </select>
        </label>
        <Button type="button" onClick={() => setCreatingPage((open) => !open)}>{creatingPage ? "Cancel new page" : "Add business page"}</Button>
        {activePage && !activePage.is_primary && <button type="button" onClick={makePrimary} className="rounded-lg border border-edge-1 px-3 py-2 text-xs font-bold">Make primary</button>}
        {pages.length > 1 && <button type="button" onClick={deletePage} className="inline-flex items-center gap-1 rounded-lg border border-red-300 px-3 py-2 text-xs font-bold text-red-700"><Trash2 size={14}/> Delete page</button>}
      </section>

      {creatingPage && <Card><CardHeader><CardTitle>Create a business page</CardTitle></CardHeader>
        <p className="mb-3 text-xs text-ink-3">A separate public identity, profile, settings and catalogue under your account.</p>
        <form onSubmit={createPage} className="grid gap-3 sm:grid-cols-2">
          <Input required label="Business or service name" value={newPage.name} onChange={(event) => setNewPageName(event.target.value)} maxLength={200} />
          <Input required label="Public page handle" value={newPage.handle} onChange={(event) => setNewPage((current) => ({ ...current, handle: event.target.value.toLowerCase() }))} maxLength={30} hint="Letters, digits and single hyphens." />
          <Input label="Category" value={newPage.category} onChange={(event) => setNewPage((current) => ({ ...current, category: event.target.value }))} maxLength={100} />
          <Input label="Town / area" value={newPage.location} onChange={(event) => setNewPage((current) => ({ ...current, location: event.target.value }))} maxLength={240} />
          <div className="sm:col-span-2"><Textarea label="Description" value={newPage.description} onChange={(event) => setNewPage((current) => ({ ...current, description: event.target.value }))} maxLength={4000} rows={3} /></div>
          <div className="flex gap-2 sm:col-span-2"><Button type="submit" loading={creatingPageSaving} disabled={!newPage.name.trim() || !newPage.handle.trim()}>Create page</Button><Button type="button" variant="secondary" onClick={() => setCreatingPage(false)}>Cancel</Button></div>
        </form>
      </Card>}

      <Card>
        <CardHeader><CardTitle>Goods and services on this page</CardTitle></CardHeader>
        <p className="mb-3 text-xs text-ink-3">These offers belong to this business page only; switching pages keeps each catalogue separate.</p>
        <form onSubmit={addOffering} className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-medium text-ink-2">Type<select aria-label="Offering type" value={offeringKind} onChange={(event) => setOfferingKind(event.target.value)} className="mt-1 block rounded-lg border border-edge-1 bg-surface-0 px-2 py-2 text-sm"><option value="product">Product</option><option value="service">Service</option><option value="rental">Rental</option><option value="event">Event</option></select></label>
          <div className="min-w-[180px] flex-1"><Input label="Name" value={offeringName} onChange={(event) => setOfferingName(event.target.value)} maxLength={200} placeholder="e.g. Custom curtains" /></div>
          <div className="w-32"><Input label="Price (KES)" type="number" min="0" step="0.01" value={offeringPrice} onChange={(event) => setOfferingPrice(event.target.value)} placeholder="Optional" /></div>
          <Button type="submit" disabled={!offeringName.trim() || (offeringPrice !== "" && (!Number.isFinite(Number(offeringPrice)) || Number(offeringPrice) < 0))}>Add offering</Button>
        </form>
        <ul className="mt-3 divide-y divide-edge-1">{offerings.map((offering) => <li key={offering.id} className="flex items-center justify-between gap-2 py-2 text-sm"><span><span className="mr-2 rounded bg-surface-2 px-1.5 py-0.5 text-xs uppercase">{offering.kind}</span>{offering.name}{offering.price_kes != null && <span className="ml-2 text-xs text-ink-3">KES {Number(offering.price_kes).toLocaleString()}</span>}</span><span className="flex gap-3"><button type="button" onClick={() => renameOffering(offering)} aria-label={`Edit ${offering.name}`} className="text-xs text-brand-700">Edit</button><button type="button" onClick={() => deleteOffering(offering.id)} aria-label={`Delete ${offering.name}`} className="text-xs text-red-700">Remove</button></span></li>)}</ul>
      </Card>

      {handle && (
        <Card>
          <CardHeader><CardTitle>Page address</CardTitle></CardHeader>
          <p className="text-xs text-ink-3">
            Your page has its own address. Share it with a customer, a group or a
            colleague — the links below already carry the page.
          </p>
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-edge-1 bg-surface-0 px-3 py-2">
            <Globe size={14} className="shrink-0 text-brand-600 dark:text-brand-300" aria-hidden="true" />
            <code className="min-w-0 flex-1 truncate text-micro font-semibold text-ink-2">
              {pageAddress(handle)}
            </code>
            <button
              type="button"
              onClick={copyAddress}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-micro font-bold text-ink-3 hover:bg-surface-2 hover:text-ink-1"
            >
              {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="mt-4 space-y-2"><Input label="Change page handle" placeholder="e.g. kisumu-shop" maxLength={30} value={newHandle} onChange={e=>setNewHandle(e.target.value)} hint="Letters, digits and single hyphens. Changes are limited to once every 30 days; old links redirect." /><button type="button" disabled={handleSaving || !newHandle.trim()} className="rounded-lg border border-edge-1 px-3 py-2 text-xs font-bold disabled:opacity-50" onClick={async()=>{setHandleSaving(true); try {const {data} = await businessPagesAPI.update(pageId, {handle:newHandle}); setActivePage(data); setPages((current)=>current.map((page)=>page.id===data.id?data:page)); setNewHandle(""); toast.success("Page address updated");} catch(e) {toast.error(apiError(e,"Could not change your handle."));} finally {setHandleSaving(false);} }}>Update address</button></div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link
              to={`/p/${handle}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-edge-1 bg-surface-0 px-2.5 py-1.5 text-micro font-bold text-ink-2 hover:border-edge-2"
            >
              Open page
            </Link>
            <a
              href={links.whatsapp}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#25D366]/40 bg-[#25D366]/10 px-2.5 py-1.5 text-micro font-bold text-[#128C4A] hover:bg-[#25D366]/15 dark:text-[#5BE39A]"
            >
              <Share2 size={12} aria-hidden="true" /> Share on WhatsApp
            </a>
          </div>
        </Card>
      )}

      <form onSubmit={save} className="space-y-6">
        <Card>
          <CardHeader><CardTitle>Profile photo &amp; logo</CardTitle></CardHeader>
          <div className="flex flex-wrap items-center gap-4">
            <Avatar
              name={form.display_name || vendor?.business_name || "Your page"}
              src={logoUrl}
              size="xl"
              className="rounded-2xl"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-xs text-ink-3">
                Shown on this business page and its public storefront.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleLogoUpload}
                  className="hidden"
                  aria-label="Upload profile photo or logo"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  icon={Camera}
                  loading={logoSaving}
                  onClick={() => logoInputRef.current?.click()}
                >
                  {logoUrl ? "Change logo" : "Upload logo"}
                </Button>
                {logoUrl && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    icon={Trash2}
                    disabled={logoSaving}
                    onClick={handleLogoRemove}
                  >
                    Remove
                  </Button>
                )}
              </div>
            </div>
          </div>
        </Card>

        <Card><CardHeader><CardTitle>Contact &amp; reachability</CardTitle></CardHeader>
          <div className="space-y-3"><Input required label="Business or service name" maxLength={200} value={form.display_name} onChange={set("display_name")} />
          <Input label="Business category" maxLength={100} value={form.category} onChange={set("category")} placeholder="e.g. Tailoring" />
          <Input label="WhatsApp / phone number" type="tel" value={form.phone} onChange={set("phone")} hint="Kenyan mobile: 07…, 01… or +254…. Changing it resets phone verification." />
          <Input label="Primary town / corridor" maxLength={240} value={form.town} onChange={set("town")} hint="Shown publicly. Use a town or corridor, not a private address." />
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={form.show_whatsapp} onChange={toggle("show_whatsapp")} /> Show my number on my public Page for WhatsApp contact</label></div>
        </Card>
        <Card><CardHeader><CardTitle>Page preset</CardTitle></CardHeader><p className="text-xs text-ink-3 mb-3">Choose how your existing information is presented. Presets do not create services, stock or events.</p><div role="group" aria-label="Page preset" className="flex flex-wrap gap-2">{[["service","Service Provider"],["shop","Shop / Vendor"],["host","Event / Round Host"]].map(([value,label]) => <button type="button" key={value} aria-pressed={form.preset === value} onClick={() => setForm(f => ({...f,preset:value}))} className={`rounded-full border px-3 py-2 text-xs font-bold ${form.preset === value ? "bg-brand-700 text-white" : "border-edge-1"}`}>{label}</button>)}</div></Card>
        <Card>
          <CardHeader><CardTitle>How customers pay you</CardTitle></CardHeader>
          <p className="text-xs text-ink-3">
            Optional. Publish your own Till or Paybill on the Page for shops and
            services. An event asks for its own payment method when you publish it,
            because each event has its own price. The money goes straight to you;
            Wasta never collects or holds it, so a client should still check
            the recipient before paying.
          </p>
          <label className="block text-sm mt-3">
            M-Pesa method
            <select className="w-full rounded border border-edge-1 p-2" value={form.payment_type} onChange={set("payment_type")}>
              <option value="">Do not publish</option>
              <option value="till">Till</option>
              <option value="paybill">Paybill</option>
            </select>
          </label>
          {form.payment_type && (
            <div className="mt-3 space-y-3">
              <Input label="Till / Paybill number" inputMode="numeric" value={form.payment_number} onChange={set("payment_number")} />
              {form.payment_type === "paybill" && <Input label="Account reference (optional)" value={form.payment_account} onChange={set("payment_account")} />}
            </div>
          )}
        </Card>
        {/* WHO CAN SEE THIS — answered in words before it is answered in a
            toggle. "Discovery preview" showed the mechanism and left the person
            to infer the consequence; this says the consequence first, then
            offers the switch, then shows the card it produces. */}
        <Card data-testid="page-visibility">
          <CardHeader><CardTitle>Who can see your page</CardTitle></CardHeader>
          <ul className="space-y-2 text-sm text-ink-2">
            <li className="flex gap-2">
              <Check size={15} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" />
              <span>
                <strong className="font-semibold text-ink-1">Anyone with the link</strong> — the page goes
                live as soon as you save it, at{" "}
                <span className="font-mono text-xs text-ink-1">{handle ? `/p/${handle}` : "your address"}</span>.
                This never turns off.
              </span>
            </li>
            <li className="flex gap-2">
              {form.discoverable
                ? <Check size={15} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" />
                : <X size={15} className="mt-0.5 shrink-0 text-ink-4" aria-hidden="true" />}
              <span>
                {form.discoverable ? (
                  <>
                    <strong className="font-semibold text-ink-1">People browsing a niche in Explore</strong> can find
                    this page inside its own niche — not in a list of every account on Wasta.
                    This is switched <strong>on</strong>.
                  </>
                ) : (
                  <>
                    <strong className="font-semibold text-ink-1">Not discoverable in Explore.</strong> People cannot find
                    this page by browsing — only the direct link works. This is switched <strong>off</strong>.
                  </>
                )}
              </span>
            </li>
            <li className="flex gap-2">
              <Check size={15} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" />
              <span>
                You can switch discovery off at any time. The page stays up; it just stops being
                findable by browsing.
              </span>
            </li>
          </ul>

          {/* ── THE NICHE RULE, said plainly to the owner ────────────────
              A page is listed only when it names its niche, says what it does
              and shows a photograph. Telling the owner exactly what is missing
              is the difference between "nobody finds me" and a to-do list. */}
          {activePage && Array.isArray(activePage.population_gaps) && (
            <div
              className="mt-4 rounded-xl border border-edge-1 bg-surface-1 p-3"
              data-testid="page-population"
            >
              {activePage.population_gaps.length === 0 ? (
                <p className="flex items-start gap-1.5 text-2xs leading-relaxed text-ink-2">
                  <Check size={13} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" />
                  <span>
                    <strong className="font-bold text-ink-1">Listed in {activePage.niche}.</strong>{" "}
                    Your page has a niche, a description and a photograph, so people browsing that niche can find it.
                  </span>
                </p>
              ) : (
                <>
                  <p className="text-2xs font-bold text-ink-1">
                    Not listed yet — a page needs three things before strangers see it:
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {["a niche", "a description of what you do", "a photo"].map((item) => {
                      const missing = activePage.population_gaps.includes(item);
                      return (
                        <li key={item} className="flex items-start gap-1.5 text-2xs leading-relaxed">
                          {missing
                            ? <X size={12} className="mt-0.5 shrink-0 text-accent-700 dark:text-accent-400" aria-hidden="true" />
                            : <Check size={12} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" />}
                          <span className={missing ? "font-semibold text-ink-1" : "text-ink-4"}>
                            {item}{missing ? " — missing" : " — done"}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mt-1.5 text-2xs leading-relaxed text-ink-3">
                    Until then the page still works at its own link. It is simply not offered to
                    anyone in a niche directory.
                  </p>
                </>
              )}
            </div>
          )}

          <label className="mt-4 flex items-start gap-2 rounded-xl bg-surface-2 p-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={form.discoverable}
              disabled={visibilitySaving}
              onChange={changeVisibility}
              data-testid="page-discoverable"
            />
            <span>
              Let people discover this business page in Explore
              <span className="mt-0.5 block text-2xs text-ink-3">
                Saves the moment you tick it. This one does not wait for the save bar.
              </span>
            </span>
          </label>

          <div className="mt-4 flex items-end gap-3">
            <div className="w-40 shrink-0" aria-hidden="true">
              <p className="mb-1.5 text-2xs font-bold uppercase tracking-wide text-ink-4">Business card in Explore</p>
              <RegionCard item={{ kind: "person", id: vendor?.id || "preview", to: handle ? `/p/${handle}` : "#", title: form.display_name || "Your name", category: form.category, location: form.town, owner: { ...vendor, name: form.display_name, handle } }} />
            </div>
            <Link className="text-xs font-semibold text-brand-700 hover:underline" to="/regions?kind=person">
              Browse business pages →
            </Link>
          </div>
          <p className="mt-3 text-micro text-ink-4">
            The card is a preview of your shape, not a search result. Live results depend on the filters a
            person chose and never include your own listings.
          </p>
        </Card>
        <Card>
          <CardHeader><CardTitle>Headline</CardTitle></CardHeader>
          <Input label="Tagline (optional)" value={form.tagline} onChange={set("tagline")} maxLength={TAGLINE_MAX}
            hint={`${form.tagline.length} / ${TAGLINE_MAX}`} />
        </Card>

        <Card>
          <CardHeader><CardTitle>About</CardTitle></CardHeader>
          <Textarea label="About (optional)" rows={5} value={form.about} onChange={set("about")} maxLength={ABOUT_MAX}
            hint={`${form.about.length} / ${ABOUT_MAX}. Leave blank to show ${aboutSource(form, activePage?.description)}.`} />
        </Card>

        <Card>
          <CardHeader><CardTitle>Sections</CardTitle></CardHeader>
          <div className="space-y-3">
            {SECTION_OPTIONS.map((o) => (
              <label key={o.key} className="flex items-start gap-3 cursor-pointer">
                <input type="checkbox" className="mt-1" checked={form[o.key]} onChange={toggle(o.key)} />
                <span>
                  <span className="font-medium">{o.label}</span>
                  <span className="block text-xs text-ink-3">{o.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </Card>

        <p className="text-micro text-ink-4">
          Everything on this screen is one page, so there is one save. The bar at the
          bottom is always within reach.
        </p>
      </form>

      {/* The save bar. Fixed rather than inline: the form is long, the tab bar
          covers the bottom of a phone, and a primary action you have to scroll
          to find reads as "there is no save". It sits above the tab bar (z-40). */}
      <div
        data-testid="page-save-bar"
        className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+3.5rem)] z-40 px-3 lg:bottom-4"
      >
        <div className="mx-auto flex max-w-2xl items-center gap-2 rounded-2xl border border-edge-1 bg-surface-1/95 p-2 shadow-lg backdrop-blur">
          <span
            className={cn(
              "min-w-0 flex-1 pl-1 text-micro font-semibold",
              dirty ? "text-accent-700 dark:text-accent-300" : "text-ink-4",
            )}
          >
            {dirty ? "Unsaved changes" : saved === null ? "Loading…" : "All changes saved"}
          </span>
          {handle && (
            <Link
              to={`/p/${handle}`}
              className="hidden shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-micro font-bold text-ink-3 hover:bg-surface-2 hover:text-ink-1 sm:inline-flex"
            >
              <Eye size={12} aria-hidden="true" /> Preview
            </Link>
          )}
          <Button
            type="button"
            size="sm"
            onClick={save}
            disabled={saving || !dirty}
            data-testid="page-save"
          >
            {saving ? "Saving…" : dirty ? "Save page" : "Saved"}
          </Button>
        </div>
      </div>

      <div className="mt-6">
        <SocialTrustEditor />
      </div>
    </main>
  );
}
