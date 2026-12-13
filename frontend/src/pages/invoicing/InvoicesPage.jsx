import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "@/components/ui/Toast";
import { FileText, Plus, Receipt } from "lucide-react";

import { invoicingAPI } from "@/lib/api";

const PIN_HINT = "A KRA PIN is 11 characters: A or P, nine digits, one letter — e.g. P051234567K";

export function ProfileCard({ profile, onSaved }) {
  const [form, setForm] = useState(
    profile || { kra_pin: "", registered_name: "", address: "", phone: "", vat_status: "non_vat" },
  );
  useEffect(() => {
    if (profile) setForm(profile);
  }, [profile]);

  const save = async () => {
    try {
      const res = await invoicingAPI.saveProfile({ ...form, account_map: profile?.account_map || {} });
      toast.success("Tax profile saved.");
      onSaved?.(res.data.profile);
    } catch (err) {
      toast.error(err?.response?.data?.detail || "The tax profile could not be saved.");
    }
  };

  return (
    <section className="page-utility bg-white rounded-2xl border border-black/[.08] p-4" data-testid="tax-profile-card">
      <h2 className="text-base font-semibold text-neutral-900 flex items-center gap-2">
        <Receipt size={16} className="text-[#4A3486]" /> Tax profile
      </h2>
      <p className="text-sm text-neutral-500 mt-1">
        The seller identity every invoice shows: your KRA PIN, the registered business name, and whether you charge VAT.
      </p>
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-sm">
          <span className="text-neutral-600 font-medium">KRA PIN</span>
          <input
            value={form.kra_pin}
            onChange={(e) => setForm({ ...form, kra_pin: e.target.value.toUpperCase() })}
            placeholder="P051234567K"
            maxLength={11}
            className="mt-1 w-full h-10 rounded-xl border border-black/[.12] px-3 text-sm"
            data-testid="profile-pin"
          />
          <span className="text-xs text-neutral-500">{PIN_HINT}</span>
        </label>
        <label className="text-sm">
          <span className="text-neutral-600 font-medium">Registered name</span>
          <input
            value={form.registered_name}
            onChange={(e) => setForm({ ...form, registered_name: e.target.value })}
            placeholder="Acme Pharmacy Ltd"
            className="mt-1 w-full h-10 rounded-xl border border-black/[.12] px-3 text-sm"
            data-testid="profile-name"
          />
        </label>
        <label className="text-sm">
          <span className="text-neutral-600 font-medium">Business address</span>
          <input
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            placeholder="Kenyatta Avenue, Nairobi"
            className="mt-1 w-full h-10 rounded-xl border border-black/[.12] px-3 text-sm"
          />
        </label>
        <label className="text-sm">
          <span className="text-neutral-600 font-medium">Phone</span>
          <input
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            placeholder="+254700000001"
            className="mt-1 w-full h-10 rounded-xl border border-black/[.12] px-3 text-sm"
          />
        </label>
        <label className="text-sm">
          <span className="text-neutral-600 font-medium">VAT status</span>
          <select
            value={form.vat_status}
            onChange={(e) => setForm({ ...form, vat_status: e.target.value })}
            className="mt-1 w-full h-10 rounded-xl border border-black/[.12] px-3 text-sm bg-white"
            data-testid="profile-vat"
          >
            <option value="vat_16">VAT registered (16%)</option>
            <option value="non_vat">Not VAT registered</option>
            <option value="out_of_scope">Sells out-of-scope items only</option>
          </select>
        </label>
      </div>
      <button
        onClick={save}
        className="mt-3 h-10 px-5 rounded-xl bg-[#4A3486] text-white text-sm font-semibold"
        data-testid="profile-save"
      >
        Save tax profile
      </button>
    </section>
  );
}

export default function InvoicesPage() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [loaded, setLoaded] = useState(false);

  const load = async () => {
    try {
      const [p, l] = await Promise.all([invoicingAPI.profile(), invoicingAPI.list()]);
      setProfile(p.data.profile);
      setInvoices(l.data.items || []);
    } catch {
      toast.error("Invoices could not be loaded.");
    } finally {
      setLoaded(true);
    }
  };
  useEffect(() => {
    load();
  }, []);

  return (
    <div className="min-h-dvh bg-[#F8F7FF] pb-24">
      <header className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-black/[.08] px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-neutral-900">Invoices</h1>
            <p className="text-xs text-neutral-500">Buyer-ready invoices with your KRA PIN and serial numbers.</p>
          </div>
          <Link
            to="/invoices/new"
            className="h-10 px-4 rounded-xl bg-[#4A3486] text-white text-sm font-semibold flex items-center gap-1"
            data-testid="new-invoice"
          >
            <Plus size={16} /> New invoice
          </Link>
        </div>
      </header>

      <main className="px-4 pt-4 space-y-4 max-w-3xl mx-auto">
        {!loaded ? (
          <p className="text-sm text-neutral-500">Loading…</p>
        ) : (
          <>
            <ProfileCard profile={profile} onSaved={setProfile} />
            {invoices.length === 0 ? (
              <section className="page-utility bg-white rounded-2xl border border-black/[.08] p-6 text-center">
                <FileText size={22} className="mx-auto text-neutral-300" />
                <p className="text-sm text-neutral-600 mt-2">No invoices yet.</p>
                <p className="text-xs text-neutral-500 mt-1">
                  Invoice an order in one tap, or start a blank invoice for a walk-in buyer.
                </p>
              </section>
            ) : (
              <section className="page-utility bg-white rounded-2xl border border-black/[.08] divide-y divide-black/[.06]">
                {invoices.map((inv) => (
                  <Link
                    key={inv.id}
                    to={`/invoices/${inv.id}`}
                    className="flex items-center justify-between gap-3 px-4 py-3"
                    data-testid={`invoice-row-${inv.id}`}
                  >
                    <div>
                      <p className="text-sm font-semibold text-neutral-900">
                        {inv.number || "Draft"} · {inv.buyer_name}
                      </p>
                      <p className="text-xs text-neutral-500">
                        {inv.status} ·{" "}
                        {inv.issued_at ? new Date(inv.issued_at).toLocaleDateString() : "not issued"}
                      </p>
                    </div>
                    <p className="text-sm font-semibold text-neutral-900 tabular-nums">
                      KES {((inv.totals?.gross_cents || 0) / 100).toLocaleString()}
                    </p>
                  </Link>
                ))}
              </section>
            )}
            <button
              onClick={() => navigate("/invoices/new")}
              className="w-full h-11 rounded-xl border border-[#4A3486]/30 text-[#4A3486] text-sm font-semibold"
            >
              Create an invoice
            </button>
          </>
        )}
      </main>
    </div>
  );
}
