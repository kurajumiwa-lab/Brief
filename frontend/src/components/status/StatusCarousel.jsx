import { useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import StatusComposer from "@/components/status/StatusComposer";
import StatusViewer from "@/components/status/StatusViewer";
import { statusesAPI } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { cn, initials } from "@/lib/utils";

/**
 * THE STATUS ROW — what the shops you follow are saying today, then the shops
 * near you.
 *
 * The shape is the one people already know from WhatsApp and Facebook: a row
 * of round shop faces, a ring on the ones with something you have not seen,
 * and a tap that opens them full screen. It sits on Explore after the
 * categories, and on Home just above the Wasta desktop — lifted out of the
 * lower feed on 2027-01-01 — because a lunch price at 12.30 is worth more
 * to a buyer than anything further down the page.
 *
 * A stranger reads it too. With no account there are no follows, so everything
 * is "nearby", and nothing is marked seen — the server decides that, not this
 * component.
 *
 * `scope` is the point the row looks from ({ lat, lng, radius_km }). With no
 * point the server answers with followed shops only.
 */
export default function StatusCarousel({ scope = null, className = "" }) {
  const vendor = useAuthStore((s) => s.vendor);
  const [groups, setGroups] = useState([]);
  const [state, setState] = useState("loading");
  // The viewer is held by the shop's id, not by a position: a refresh of the
  // feed can reorder the row, and a status being read must not jump or close.
  const [openVendorId, setOpenVendorId] = useState(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [reload, setReload] = useState(0);
  // Set only for the read that follows a post of the seller's own: that read
  // must not blank the row. A later change of scope is an ordinary read.
  const quietReload = useRef(false);

  const lat = scope?.lat ?? null;
  const lng = scope?.lng ?? null;
  const radius = scope?.radius_km ?? null;

  useEffect(() => {
    let live = true;
    const quiet = quietReload.current;
    quietReload.current = false;
    if (!quiet) setState("loading");
    // Defensive: a test double or an older bundle may not carry this call.
    const request = statusesAPI?.feed?.({ lat, lng, radius_km: radius });
    if (!request?.then) {
      setGroups([]);
      setState("ready");
      return undefined;
    }
    request
      .then(({ data }) => {
        if (!live) return;
        setGroups(Array.isArray(data?.groups) ? data.groups : []);
        setState("ready");
      })
      .catch(() => {
        if (!live) return;
        if (!quiet) setGroups([]);
        setState("ready");
      });
    return () => { live = false; };
  }, [lat, lng, radius, reload]);

  const markSeen = useCallback((statusId) => {
    setGroups((current) => current.map((group) => {
      if (!group.statuses.some((status) => status.id === statusId)) return group;
      const statuses = group.statuses.map((status) => (
        status.id === statusId ? { ...status, viewed: true } : status
      ));
      return { ...group, statuses, unseen: statuses.some((status) => !status.viewed) };
    }));
  }, []);

  const canPost = Boolean(vendor?.id);
  const openGroup = openVendorId ? groups.find((group) => group.vendor?.id === openVendorId) || null : null;
  // The row itself comes and goes with the data; the composer and the viewer
  // are rendered outside it, so a refresh of the feed can never unmount a
  // half-written status or close the one a seller is reading.
  const showRow = state !== "loading" && (groups.length > 0 || canPost);

  return (
    <>
    {showRow && (
      <section
        aria-label="Shop updates"
        data-testid="status-carousel"
        className={cn("-mx-1 px-1", className)}
      >
        <div className="flex gap-3 overflow-x-auto pb-1">
          {canPost && (
            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              data-testid="status-post"
              className="group flex w-16 shrink-0 flex-col items-center gap-1 text-center"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-dashed border-edge-2 bg-surface-1 text-ink-3 transition-colors group-hover:border-brand-500 group-hover:text-brand-600">
                <Plus size={20} aria-hidden="true" />
              </span>
              <span className="w-full truncate text-micro font-semibold text-ink-3">Your status</span>
            </button>
          )}

          {groups.map((group) => (
            <button
              key={group.vendor.id}
              type="button"
              onClick={() => setOpenVendorId(group.vendor.id)}
              data-testid="status-shop"
              aria-label={`${group.vendor.business_name || group.vendor.handle} — ${
                group.unseen ? "new updates" : "updates seen"
              }`}
              className="group flex w-16 shrink-0 flex-col items-center gap-1 text-center"
            >
              <span
                className={cn(
                  "flex h-14 w-14 items-center justify-center rounded-full p-0.5 transition-transform group-hover:scale-105",
                  group.unseen
                    ? "bg-gradient-to-tr from-brand-600 to-accent-500"
                    : "bg-edge-2",
                )}
              >
                <span className="flex h-full w-full items-center justify-center rounded-full bg-surface-0">
                  <span className="flex h-full w-full items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">
                    {initials(group.vendor.business_name || group.vendor.handle || "?")}
                  </span>
                </span>
              </span>
              <span className="w-full truncate text-micro font-semibold text-ink-2">
                {group.vendor.business_name || group.vendor.handle}
              </span>
              {group.following ? (
                <span className="text-micro font-bold text-brand-700 dark:text-brand-300">Following</span>
              ) : group.distance_km != null ? (
                <span className="text-micro text-ink-4">{group.distance_km} km</span>
              ) : null}
            </button>
          ))}
        </div>
      </section>
    )}

    {openGroup && (
      <StatusViewer
        group={openGroup}
        onClose={() => setOpenVendorId(null)}
        onSeen={markSeen}
      />
    )}

    {composerOpen && (
      <StatusComposer
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        onPosted={() => {
          quietReload.current = true;
          setReload((value) => value + 1);
        }}
      />
    )}
    </>
  );
}
