import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Users, Compass, Sparkles, Link2, SlidersHorizontal, Globe } from "lucide-react";
import Tabs from "@/components/ui/Tabs";
import SearchInput from "@/components/ui/SearchInput";
import Select from "@/components/ui/Select";
import Input from "@/components/ui/Input";
import EmptyState from "@/components/ui/EmptyState";
import Badge from "@/components/ui/Badge";
import { PageSpinner } from "@/components/ui/Spinner";
import VendorCard from "@/components/vendor/VendorCard";
import { useVendorStore } from "@/stores/vendorStore";
import { distanceShort } from "@/lib/distance";
import { eventAPI } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { VENDOR_ROLES } from "@/config/constants";
import { num } from "@/lib/formatters";

/**
 * FOUR TABS, TWO DIFFERENT ACTS.
 *
 * The owner's complaint was that his own behaviour and other people's demands
 * were mixed together until neither was legible. So the page separates them:
 *
 *   MINE        Discover (who exists) · Connections (who I chose) · Suggested
 *   ASKED OF ME Invitations — the things other people want from me, answered
 *               here instead of hiding in an inbox
 *
 * "Public data" is gone as a top-level tab: browsing anonymous records is not a
 * connection, and giving it equal billing with real relationships is how the
 * page became a directory.
 */
const TABS = [
  { value: "discover", label: "Discover", icon: Compass },
  { value: "connections", label: "Connections", icon: Link2 },
  { value: "suggested", label: "Suggested", icon: Sparkles },
  { value: "invitations", label: "Invitations", icon: Globe },
];

export default function Network() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.value === params.get("tab")) ? params.get("tab") : "discover";
  const search = params.get("search") || "";
  const role = params.get("role") || "";
  const location = params.get("location") || "";
  const me = useAuthStore((s) => s.vendor);
  const [invites, setInvites] = useState([]);
  const [inviteBusy, setInviteBusy] = useState("");
  const { network, connections, discovered, discoverWeights, stats, loading, fetchNetwork, fetchConnections, fetchDiscover, fetchDiscoverWeights, fetchStats } = useVendorStore();

  const setParam = (patch) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
  };

  useEffect(() => {
    fetchStats().catch(() => {});
  }, [fetchStats]);

  useEffect(() => {
    if (tab === "discover") fetchNetwork({ search, role, location }).catch(() => {});
    if (tab === "connections") fetchConnections().catch(() => {});
    if (tab === "suggested") {
      fetchDiscover({ limit: 12 }).catch(() => {});
      fetchDiscoverWeights().catch(() => {});
    }
    // What has been ASKED of me, kept apart from what I am browsing.
    if (tab === "invitations") {
      eventAPI.myInvites().then(({ data }) => setInvites(data.invites || [])).catch(() => setInvites([]));
    }
  }, [tab, search, role, location, fetchNetwork, fetchConnections, fetchDiscover, fetchDiscoverWeights]);

  const others = network.filter((v) => v.id !== me?.id);

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-ink-1 tracking-tight">Connections</h2>
          <p className="text-xs text-ink-4">
            Who you trade with, and who you might. What other people ask of you lives in Invitations.
          </p>
        </div>
        {stats && (
          <div className="flex items-center gap-4 text-xs text-ink-4">
            <span>
              <span className="font-mono text-ink-1">{num(stats.vendors)}</span> vendors
            </span>
            <span>
              <span className="font-mono text-ink-1">{num(stats.connections)}</span> connections
            </span>
            {VENDOR_ROLES.slice(0, 3).map((r) => (
              <span key={r.value} className="hidden sm:inline">
                {r.emoji} <span className="font-mono text-ink-2">{stats.by_role?.[r.value] || 0}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      <Tabs tabs={TABS.map((t) => (t.value === "connections" && connections.length ? { ...t, count: connections.length } : t))} value={tab} onChange={(v) => setParam({ tab: v })} />

      {tab === "discover" && (
        <>
          <div className="grid sm:grid-cols-[1fr_10rem_12rem] gap-2">
            <SearchInput value={search} onChange={(v) => setParam({ search: v })} placeholder="Business, handle or category" />
            <Select value={role} onChange={(e) => setParam({ role: e.target.value })} placeholder="Any role" options={VENDOR_ROLES.map((r) => ({ value: r.value, label: `${r.emoji} ${r.label}` }))} />
            <Input value={location} onChange={(e) => setParam({ location: e.target.value })} placeholder="Location" />
          </div>
          {loading && others.length === 0 ? (
            <PageSpinner />
          ) : others.length === 0 ? (
            <EmptyState icon={Users} title="No businesses match" description="Loosen the filters — or invite the businesses you already trade with." />
          ) : (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {others.map((v) => (
                <VendorCard key={v.id} vendor={v} />
              ))}
            </div>
          )}
        </>
      )}

      {tab === "invitations" && (
        <section aria-labelledby="invitations-heading" className="space-y-3" data-testid="invitations-tab">
          <div>
            <h3 id="invitations-heading" className="text-base font-bold text-ink-1">Invitations to you</h3>
            <p className="mt-0.5 text-xs text-ink-3">
              People who chose you from their network. Your exact location is never shared until you
              accept and both of you agree a meeting place.
            </p>
          </div>
          {invites.length === 0 ? (
            <EmptyState
              icon={Link2}
              title="Nothing waiting"
              description="When someone you know hosts a dinner, a game or an event and invites you, it appears here."
            />
          ) : (
            <ul className="space-y-2">
              {invites.map((invite) => (
                <li key={invite.id} className="rounded-xl border border-edge-1 bg-surface-1 p-3" data-testid="invitation-row">
                  <p className="text-sm font-bold text-ink-1">{invite.event.title}</p>
                  <p className="mt-0.5 text-2xs text-ink-4">
                    {invite.reason_label}
                    {invite.event.location ? ` · ${invite.event.location}` : ""}
                    {invite.message ? ` · “${invite.message}”` : ""}
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      disabled={inviteBusy === invite.id}
                      onClick={async () => {
                        setInviteBusy(invite.id);
                        try {
                          await eventAPI.respondInvite(invite.id, true);
                          setInvites((rows) => rows.filter((r) => r.id !== invite.id));
                        } finally { setInviteBusy(""); }
                      }}
                      className="ds-cta ds-focus min-h-9 px-3 text-2xs"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      disabled={inviteBusy === invite.id}
                      onClick={async () => {
                        setInviteBusy(invite.id);
                        try {
                          await eventAPI.respondInvite(invite.id, false);
                          setInvites((rows) => rows.filter((r) => r.id !== invite.id));
                        } finally { setInviteBusy(""); }
                      }}
                      className="ds-cta-secondary ds-focus min-h-9 px-3 text-2xs"
                    >
                      Decline
                    </button>
                    <Link to={invite.event.to} className="ml-auto self-center text-2xs font-bold text-brand-700 hover:underline dark:text-brand-300">
                      View details
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === "connections" &&
        (connections.length === 0 ? (
          <EmptyState icon={Link2} title="No connections yet" description="Connect with businesses from Discover. The pair score between you grows with every completed movement." />
        ) : (
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {connections.map((c) => (
              <VendorCard key={c.vendor_id} vendor={{ ...c, id: c.vendor_id, connected: true, parasitism_index: c.parasitism_score }} compact footer={<p className="text-2xs text-ink-4 font-mono">pair score {Number(c.parasitism_score || 0).toFixed(0)} · {c.connection_type}</p>} />
            ))}
          </div>
        ))}

      {tab === "suggested" &&
        (discovered.length === 0 ? (
          <EmptyState icon={Sparkles} title="Nothing to suggest yet" description="Suggestions come from your profile: what you stock and what you source. Fill it in from your profile page." />
        ) : (
          <>
            {discoverWeights && (
              <div className="flex flex-wrap items-center gap-1.5 text-2xs text-ink-4">
                <Badge variant="outline" size="xs">
                  <SlidersHorizontal size={9} /> scoring
                </Badge>
                {Object.entries(discoverWeights).map(([k, v]) => (
                  <span key={k} className="rounded bg-surface-3 px-1.5 py-0.5 font-mono">
                    {k} {v}
                  </span>
                ))}
              </div>
            )}
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {discovered.map((v) => (
                <VendorCard
                  key={v.vendor_id}
                  vendor={v}
                  compact
                  reasons={v.reasons}
                  footer={
                    <div className="flex items-center justify-between gap-2 text-2xs text-ink-4 font-mono">
                      <span>match {Number(v.score || 0).toFixed(0)}/100</span>
                      {v.distance_km != null && <span>{distanceShort(v.distance_km, v.approximate)}</span>}
                    </div>
                  }
                />
              ))}
            </div>
          </>
        ))}
    </div>
  );
}
