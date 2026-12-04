import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Camera, Check, Copy, Eye, Globe, Share2, Trash2, X } from "lucide-react";
import Avatar from "@/components/ui/Avatar";
import Card, { CardHeader, CardTitle } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import { PageSpinner } from "@/components/ui/Spinner";
import { toast } from "@/components/ui/Toast";
import SocialTrustEditor from "@/components/social/SocialTrustEditor";
import PageMediaEditor from "@/components/page/PageMediaEditor";
import PageHoursEditor from "@/components/page/PageHoursEditor";
import PagePlaceFields from "@/components/page/PagePlaceFields";
import { PageCategoryField, PageTagsField } from "@/components/page/PageCategoryTags";
import { PAGE_STATUSES } from "@/config/businessCategories";
import { fileAPI, businessPagesAPI, apiError } from "@/lib/api";
import { pageAddress, shareLinks } from "@/lib/pageShare";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/authStore";
import { ABOUT_MAX, SECTION_OPTIONS, TAGLINE_MAX } from "./pageEditorRules";
import { formSnapshot, pageFormFromPage, pageFormPayload, validatePageForm } from "./pageFormRules";

// The preview is the public page itself, drawn from the owner's card. It is
// loaded only when somebody asks for it: the editor is used far more often
// than the preview is looked at.
const PageView = lazy(() => import("@/pages/page/PublicPage").then((m) => ({ default: m.PageView })));

const LISTING_NEEDS = ["a niche", "a description of what you do", "a photo"];

const STATUS_SUMMARY = {
  draft: "Only you can see this page. Nobody else can open it, and it is not in the directory.",
  published: "Anyone with the link can open it, and it is offered in the business directory once it has a category, a description and a photograph.",
  unpublished: "Not listed in the directory. The direct link still opens the page.",
};

/**
 * THE BUSINESS PAGE EDITOR — /you/page.
 *
 * The order of the cards is the order of the job: the photographs, what the
 * business is, where it is, how to reach it, when it is open, what it sells —
 * and only then who can see it. A person building a page for the first time
 * works down the screen once; a person coming back to change a tag finds it
 * in the same place.
 *
 * One form, one save: the bar at the bottom saves everything. Photographs and
 * the status save the moment they are chosen, because a cover that waits for
 * a forgotten button is a cover that never appears.
 */
export default function PageEditor() {
  const vendor = useAuthStore((s) => s.vendor);
  const [params] = useSearchParams();
  const wantedPage = params.get("page");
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
  const [statusSaving, setStatusSaving] = useState(false);
  const [newHandle, setNewHandle] = useState("");
  const [handleSaving, setHandleSaving] = useState(false);
  const [logoSaving, setLogoSaving] = useState(false);
  const [previewCard, setPreviewCard] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const logoInputRef = useRef(null);
  const offeringsRequest = useRef(0);
  // What was last saved, so the bar can say honestly whether there is anything
  // to save. A form that never admits to being dirty makes people hunt for a
  // button; one that does makes the next step obvious.
  const [saved, setSaved] = useState(null);

  const adoptPage = useCallback((page) => {
    const loaded = pageFormFromPage(page);
    setActivePage(page);
    setPageId(page.id);
    setForm(loaded);
    setSaved(formSnapshot(loaded));
  }, []);

  const applyPage = useCallback((page) => {
    adoptPage(page);
    try { localStorage.setItem("brief.activeBusinessPage", page.id); } catch { /* private browsing */ }
    const requestId = ++offeringsRequest.current;
    setOfferings([]);
    setOfferingName("");
    setOfferingPrice("");
    businessPagesAPI.offerings(page.id).then(({ data }) => {
      if (requestId === offeringsRequest.current) setOfferings(data.offerings || []);
    }).catch(() => {
      if (requestId === offeringsRequest.current) setOfferings([]);
    });
  }, [adoptPage]);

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
    loadPages(wantedPage).catch((e) => toast.error(apiError(e, "Could not load your business pages.")));
  }, [loadPages, wantedPage]);

  // The dashboard's "Create another page" lands here with the form already open.
  useEffect(() => {
    if (params.get("new")) setCreatingPage(true);
  }, [params]);

  if (!form) return <PageSpinner />;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggle = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.checked }));
  const patch = (fields) => setForm((f) => ({ ...f, ...fields }));

  /** The server's echo is the new truth: the form and the baseline both move to it. */
  const accept = (data) => {
    adoptPage(data);
    setPages((current) => current.map((page) => (page.id === data.id ? data : page)));
  };

  // Called from the form's submit and from the fixed save bar, so the event is
  // optional: one function, one save, whichever button was pressed.
  async function save(e) {
    e?.preventDefault();
    const problem = validatePageForm(form);
    if (problem) return toast.error(problem);
    setSaving(true);
    try {
      const { data } = await businessPagesAPI.update(pageId, pageFormPayload(form));
      accept(data);
      toast.success(form.status === "draft" ? "Draft saved." : form.status === "unpublished" ? "Page saved. It is not listed." : "Page saved. It is live now.");
      return true;
    } catch (err) {
      toast.error(apiError(err, "Could not save your Page."));
      return false;
    } finally {
      setSaving(false);
    }
  }

  /**
   * Save one thing right now, without losing what is typed elsewhere: the
   * whole form goes with the patch, so the server's answer is a complete page
   * and the bar can go back to "All changes saved" honestly.
   */
  async function patchPage(fields) {
    const problem = validatePageForm(form);
    if (problem) { toast.error(problem); throw new Error(problem); }
    const { data } = await businessPagesAPI.update(pageId, { ...pageFormPayload(form), ...fields });
    accept(data);
    return data;
  }

  async function handleLogoUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoSaving(true);
    try {
      const { data: uploaded } = await fileAPI.upload(file);
      const url = uploaded?.url || uploaded?.file_url || "";
      if (!url) throw new Error("Upload did not return an image URL.");
      await patchPage({ logo_url: url });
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
      await patchPage({ logo_url: null });
      toast.success("Logo removed.");
    } catch (err) {
      toast.error(apiError(err, "Could not remove your logo."));
    } finally {
      setLogoSaving(false);
    }
  }

  const handle = activePage?.handle;
  const logoUrl = activePage?.logo_url || "";
  const links = shareLinks({ handle, title: form.display_name || "My page" });

  async function changeStatus(next) {
    if (next === form.status || statusSaving) return;
    const previous = form.status;
    setStatusSaving(true);
    setForm((f) => ({ ...f, status: next }));
    try {
      await patchPage({ status: next });
      toast.success(next === "published" ? "Page published." : next === "draft" ? "Page moved to drafts." : "Page unpublished.");
    } catch (err) {
      setForm((f) => ({ ...f, status: previous }));
      toast.error(apiError(err, "Could not change who can see this page."));
    } finally {
      setStatusSaving(false);
    }
  }

  async function openPreview() {
    setPreviewLoading(true);
    try {
      if (dirty && !(await save())) return;
      const { data } = await businessPagesAPI.myCard(pageId);
      setPreviewCard(data);
    } catch (err) {
      toast.error(apiError(err, "Could not load the preview."));
    } finally {
      setPreviewLoading(false);
    }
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
      const category = newPage.category.trim();
      const { data } = await businessPagesAPI.create({
        name: newPage.name.trim(), handle: newPage.handle.trim(), category: category || null,
        categories: category ? [category] : [],
        description: newPage.description.trim() || null, location: newPage.location.trim() || null,
        // A new page starts private. The owner adds the photographs and the
        // details, looks at the preview, and publishes when it is ready.
        status: "draft",
        preset: "service",
      });
      setPages((current) => [...current, data]);
      applyPage(data);
      setNewPage({ name: "", handle: "", category: "", description: "", location: "" });
      setCreatingPage(false);
      toast.success("Draft page created. Add photographs and details, then publish it.");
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

  if (previewCard) {
    return (
      <Suspense fallback={<PageSpinner />}>
        <PageView card={previewCard} preview onBack={() => setPreviewCard(null)} />
      </Suspense>
    );
  }

  const gaps = Array.isArray(activePage?.population_gaps) ? activePage.population_gaps : [];
  const listed = !!activePage?.listed;

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 pb-28 pt-6">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Your business page</h1>
          <p className="text-sm text-ink-3 mt-1">What customers see when they discover your business. Only you can change it.</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 text-sm">
          <button type="button" onClick={openPreview} disabled={previewLoading} className="inline-flex items-center gap-1 text-brand-700 underline disabled:opacity-50">
            <Eye size={14} aria-hidden="true" />{previewLoading ? "Opening…" : "Preview page"}
          </button>
          <Link to="/you/pages" className="text-xs text-ink-3 underline">All my pages</Link>
        </div>
      </header>

      <section className="flex flex-wrap items-end gap-3 rounded-xl border border-edge-1 bg-surface-0 p-3" aria-label="Manage business pages">
        <label className="min-w-[220px] flex-1 text-xs font-semibold text-ink-2">Your business pages
          <select aria-label="Active business page" value={pageId || ""} onChange={(event) => switchPage(event.target.value)} className="mt-1 block w-full rounded-lg border border-edge-1 bg-surface-0 px-3 py-2 text-sm text-ink-1">
            {pages.map((page) => <option key={page.id} value={page.id}>{page.name}{page.is_primary ? " · primary" : ""}{page.status === "draft" ? " · draft" : page.status === "unpublished" ? " · unpublished" : ""} — /p/{page.handle}</option>)}
          </select>
        </label>
        <Button type="button" onClick={() => setCreatingPage((open) => !open)}>{creatingPage ? "Cancel new page" : "Add business page"}</Button>
        {activePage && !activePage.is_primary && <button type="button" onClick={makePrimary} className="rounded-lg border border-edge-1 px-3 py-2 text-xs font-bold">Make primary</button>}
        {pages.length > 1 && <button type="button" onClick={deletePage} className="inline-flex items-center gap-1 rounded-lg border border-red-300 px-3 py-2 text-xs font-bold text-red-700"><Trash2 size={14}/> Delete page</button>}
      </section>

      {creatingPage && <Card><CardHeader><CardTitle>Create a business page</CardTitle></CardHeader>
        <p className="mb-3 text-xs text-ink-3">A separate public identity, profile, settings and catalogue under your account. It starts as a draft that only you can see.</p>
        <form onSubmit={createPage} className="grid gap-3 sm:grid-cols-2">
          <Input required label="Business or service name" value={newPage.name} onChange={(event) => setNewPageName(event.target.value)} maxLength={200} />
          <Input required label="Public page handle" value={newPage.handle} onChange={(event) => setNewPage((current) => ({ ...current, handle: event.target.value.toLowerCase() }))} maxLength={30} hint="Letters, digits and single hyphens." />
          <div className="sm:col-span-2"><PageCategoryField value={newPage.category} onChange={(value) => setNewPage((current) => ({ ...current, category: value }))} /></div>
          <Input label="Town / area" value={newPage.location} onChange={(event) => setNewPage((current) => ({ ...current, location: event.target.value }))} maxLength={240} />
          <div className="sm:col-span-2"><Textarea label="Description" value={newPage.description} onChange={(event) => setNewPage((current) => ({ ...current, description: event.target.value }))} maxLength={4000} rows={3} /></div>
          <div className="flex gap-2 sm:col-span-2"><Button type="submit" loading={creatingPageSaving} disabled={!newPage.name.trim() || !newPage.handle.trim()}>Create page</Button><Button type="button" variant="secondary" onClick={() => setCreatingPage(false)}>Cancel</Button></div>
        </form>
      </Card>}

      <form onSubmit={save} className="space-y-6">
        {/* ── 1 · the photographs ── */}
        <Card>
          <CardHeader><CardTitle>Photographs</CardTitle></CardHeader>
          <p className="mb-3 text-xs text-ink-3">The directory is looked at before it is read. A page needs at least one photograph before it is listed.</p>
          <div className="mb-5 flex flex-wrap items-center gap-4">
            <Avatar
              name={form.display_name || vendor?.business_name || "Your page"}
              src={logoUrl}
              size="xl"
              className="rounded-2xl"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-xs text-ink-3">
                Profile photo or logo. Shown on the page and beside the name in the directory.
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
          <PageMediaEditor page={activePage || {}} onChange={patchPage} />
        </Card>

        {/* ── 2 · what the business is ── */}
        <Card>
          <CardHeader><CardTitle>About the business</CardTitle></CardHeader>
          <div className="space-y-4">
            <Input required label="Business or service name" maxLength={200} value={form.display_name} onChange={set("display_name")} />
            <Input label="Tagline (optional)" value={form.tagline} onChange={set("tagline")} maxLength={TAGLINE_MAX}
              hint={`${form.tagline.length} / ${TAGLINE_MAX}`} />
            <Textarea label="Description" rows={5} value={form.about} onChange={set("about")} maxLength={ABOUT_MAX}
              hint={`${form.about.length} / ${ABOUT_MAX}. What the business does, in a few sentences.`} />
            <div className="space-y-1.5">
              <h3 className="text-xs font-bold text-ink-1">Category</h3>
              <PageCategoryField value={form.category} onChange={(value) => patch({ category: value, categories: value ? [value] : [] })} />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-xs font-bold text-ink-1">Tags</h3>
              <PageTagsField tags={form.tags} onChange={(tags) => patch({ tags })} />
            </div>
          </div>
        </Card>

        {/* ── 3 · where it is ── */}
        <Card>
          <CardHeader><CardTitle>Where the business is</CardTitle></CardHeader>
          <PagePlaceFields value={form} onChange={patch} />
        </Card>

        {/* ── 4 · how to reach it ── */}
        <Card><CardHeader><CardTitle>Contact &amp; reachability</CardTitle></CardHeader>
          <div className="space-y-3">
            <Input label="Phone number" type="tel" value={form.phone} onChange={set("phone")} hint="Kenyan mobile: 07…, 01… or +254…. Changing it resets phone verification." />
            <Input label="WhatsApp number" type="tel" value={form.whatsapp} onChange={set("whatsapp")} hint="Leave blank to use the phone number above." />
            <Input label="Website" type="url" value={form.website} onChange={set("website")} placeholder="example.co.ke" hint="https:// is added when you leave it out." />
            <label className="flex gap-2 text-sm"><input type="checkbox" checked={form.show_whatsapp} onChange={toggle("show_whatsapp")} /> Show my numbers on my public Page for calls and WhatsApp</label>
          </div>
        </Card>

        {/* ── 5 · when it is open ── */}
        <Card>
          <CardHeader><CardTitle>Opening hours</CardTitle></CardHeader>
          <p className="mb-3 text-xs text-ink-3">Tick a day to open it. “Open now” on the page and in the directory is read from these hours.</p>
          <PageHoursEditor week={form.hours} onChange={(hours) => patch({ hours })} />
        </Card>

        {/* ── 6 · what it sells ── */}
        <Card>
          <CardHeader><CardTitle>Goods and services on this page</CardTitle></CardHeader>
          <p className="mb-3 text-xs text-ink-3">These offers belong to this business page only; switching pages keeps each catalogue separate.</p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium text-ink-2">Type<select aria-label="Offering type" value={offeringKind} onChange={(event) => setOfferingKind(event.target.value)} className="mt-1 block rounded-lg border border-edge-1 bg-surface-0 px-2 py-2 text-sm"><option value="product">Product</option><option value="service">Service</option><option value="rental">Rental</option><option value="event">Event</option></select></label>
            <div className="min-w-[180px] flex-1"><Input label="Name" value={offeringName} onChange={(event) => setOfferingName(event.target.value)} maxLength={200} placeholder="e.g. Custom curtains" /></div>
            <div className="w-32"><Input label="Price (KES)" type="number" min="0" step="0.01" value={offeringPrice} onChange={(event) => setOfferingPrice(event.target.value)} placeholder="Optional" /></div>
            <Button type="button" onClick={addOffering} disabled={!offeringName.trim() || (offeringPrice !== "" && (!Number.isFinite(Number(offeringPrice)) || Number(offeringPrice) < 0))}>Add offering</Button>
          </div>
          <ul className="mt-3 divide-y divide-edge-1">{offerings.map((offering) => <li key={offering.id} className="flex items-center justify-between gap-2 py-2 text-sm"><span><span className="mr-2 rounded bg-surface-2 px-1.5 py-0.5 text-xs uppercase">{offering.kind}</span>{offering.name}{offering.price_kes != null && <span className="ml-2 text-xs text-ink-3">KES {Number(offering.price_kes).toLocaleString()}</span>}</span><span className="flex gap-3"><button type="button" onClick={() => renameOffering(offering)} aria-label={`Edit ${offering.name}`} className="text-xs text-brand-700">Edit</button><button type="button" onClick={() => deleteOffering(offering.id)} aria-label={`Delete ${offering.name}`} className="text-xs text-red-700">Remove</button></span></li>)}</ul>
        </Card>

        <Card><CardHeader><CardTitle>Page preset</CardTitle></CardHeader><p className="text-xs text-ink-3 mb-3">Choose how your existing information is presented. Presets do not create services, stock or events.</p><div role="group" aria-label="Page preset" className="flex flex-wrap gap-2">{[["service","Service Provider"],["shop","Shop / Vendor"],["host","Event / Round Host"]].map(([value,label]) => <button type="button" key={value} aria-pressed={form.preset === value} onClick={() => patch({ preset: value })} className={`rounded-full border px-3 py-2 text-xs font-bold ${form.preset === value ? "bg-brand-700 text-white" : "border-edge-1"}`}>{label}</button>)}</div></Card>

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

        {/* WHO CAN SEE THIS — the consequence first, then the three states a
            page can be in. A switch that only says "discoverable" leaves the
            owner to infer what a stranger will actually see. */}
        <Card data-testid="page-visibility">
          <CardHeader><CardTitle>Who can see your page</CardTitle></CardHeader>
          <p className="text-sm text-ink-2" data-testid="page-status-summary">{STATUS_SUMMARY[form.status] || STATUS_SUMMARY.published}</p>

          <div role="group" aria-label="Page status" className="mt-3 grid gap-2 sm:grid-cols-3">
            {PAGE_STATUSES.map(({ value, label, meaning }) => (
              <button
                key={value}
                type="button"
                aria-pressed={form.status === value}
                disabled={statusSaving}
                data-testid={`page-status-${value}`}
                onClick={() => changeStatus(value)}
                className="rounded-xl border border-edge-2 p-3 text-left transition-colors hover:border-edge-3 aria-pressed:border-brand-600 aria-pressed:bg-brand-50 disabled:opacity-60 dark:aria-pressed:bg-brand-500/15"
              >
                <span className="block text-sm font-bold text-ink-1">{label}</span>
                <span className="mt-1 block text-2xs leading-relaxed text-ink-3">{meaning}</span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-2xs text-ink-4">Choosing a status saves the moment you press it. This one does not wait for the save bar.</p>

          {/* ── THE LISTING RULE, said plainly to the owner ────────────────
              A page is listed only when it names its category, says what it
              does and shows a photograph. Telling the owner exactly what is
              missing is the difference between "nobody finds me" and a
              to-do list. */}
          {activePage && Array.isArray(activePage.population_gaps) && (
            <div
              className="mt-4 rounded-xl border border-edge-1 bg-surface-1 p-3"
              data-testid="page-population"
            >
              {gaps.length === 0 ? (
                <p className="flex items-start gap-1.5 text-2xs leading-relaxed text-ink-2">
                  <Check size={13} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" />
                  <span>
                    <strong className="font-bold text-ink-1">{listed ? "Listed in the business directory." : "Ready to be listed."}</strong>{" "}
                    Your page has a category, a description and a photograph{form.status === "published" ? ", and it is published." : ". Publish it to put it in the directory."}
                  </span>
                </p>
              ) : (
                <>
                  <p className="text-2xs font-bold text-ink-1">
                    Not listed yet — a page needs three things before strangers see it:
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {LISTING_NEEDS.map((item) => {
                      const missing = gaps.includes(item);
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
                    anyone browsing the directory.
                  </p>
                </>
              )}
            </div>
          )}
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
              <button
                type="button"
                onClick={openPreview}
                disabled={previewLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-edge-1 bg-surface-0 px-2.5 py-1.5 text-micro font-bold text-ink-2 hover:border-edge-2 disabled:opacity-50"
              >
                Open page
              </button>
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
            <button
              type="button"
              onClick={openPreview}
              disabled={previewLoading}
              className="hidden shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-micro font-bold text-ink-3 hover:bg-surface-2 hover:text-ink-1 disabled:opacity-50 sm:inline-flex"
            >
              <Eye size={12} aria-hidden="true" /> Preview
            </button>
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
