import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import api, { apiError } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";

const social = "/social-connections/tiktok";
const oauthResults = { linked: "TikTok connected. It stays private unless you share it below.", denied: "TikTok permission was not granted.", invalid: "This linking attempt expired or could not be validated.", failed: "The TikTok connection could not be saved.", "disconnect-first": "Disconnect the previous TikTok account before switching." };

export function Connections() {
  const [params] = useSearchParams();
  const [tt, setTT] = useState(null);
  const [gpt, setGPT] = useState(null);
  const [stats, setStats] = useState(false);
  const [message, setMessage] = useState(oauthResults[params.get("tiktok")] || "");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let live = true;
    async function load(path, setter) {
      try { const { data } = await api.get(path); if (live) setter(data); }
      catch { if (live) setter({ unavailable: true }); }
    }
    load(social, setTT); load("/chatgpt/connection", setGPT);
    return () => { live = false; };
  }, [refresh]);
  async function run(fn) {
    setBusy(true); setMessage("");
    try { await fn(); } catch (e) { setMessage(apiError(e, "Could not update the connection")); }
    finally { setBusy(false); setRefresh((x) => x + 1); }
  }
  function authorizeTikTok(requestStats) {
    return run(async () => {
      const { data } = await api.post(`${social}/start`, { stats: requestStats });
      window.location.assign(data.url);
    });
  }
  const account = tt?.account;
  return <Card className="space-y-3"><h2 className="font-bold text-sm">Account connections</h2>
    <div className="space-y-2"><h3 className="font-semibold text-sm">TikTok</h3>
      <p className="text-xs text-ink-3">{!tt ? "Checking connection…" : tt.unavailable ? "Connection status unavailable." : account?.status === "connected" ? `Authorized account${account.display_name ? ` · ${account.display_name}` : ""}` : account ? "Reconnect required" : tt.enabled ? "Not connected" : "Not connected · linking is unavailable on this deployment."}</p>
      {tt?.enabled && account?.status !== "connected" && <>
        {tt.stats_enabled && <label className="flex gap-2 text-xs"><input type="checkbox" checked={stats} onChange={(e) => setStats(e.target.checked)} />Also request supported audience statistics</label>}
        <Button size="sm" disabled={busy} onClick={() => authorizeTikTok(stats)}>{account ? "Reconnect TikTok" : "Connect TikTok"}</Button>
      </>}
      {account && <div className="space-y-2 text-xs">{tt.enabled && account.status === "connected" && <>
        <Button size="xs" variant="secondary" disabled={busy} onClick={() => run(async () => { await api.post(`${social}/sync`); setMessage("TikTok account data refreshed."); })}>{account.stats_authorized ? "Refresh authorized insights" : "Refresh account details"}</Button>
        {tt.stats_enabled && !account.stats_authorized && <Button size="xs" variant="secondary" disabled={busy} onClick={() => authorizeTikTok(true)}>Authorize audience statistics</Button>}
        <label className="flex gap-2"><input type="checkbox" checked={account.shared} disabled={busy} onChange={(e) => run(() => api.put(`${social}/sharing`, { share: e.target.checked }))} />Show my TikTok connection and retrieved insights on my published card</label>
        <Insights insights={account.insights} /></>}
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => run(async () => { const { data } = await api.delete(social); setMessage(data.provider_revoked ? "TikTok disconnected." : "Removed here. Also revoke this app in TikTok settings; provider revocation was not confirmed."); })}>Disconnect TikTok</Button></div>}
    </div>
    <div className="space-y-2 border-t border-edge-1 pt-2"><h3 className="font-semibold text-sm">ChatGPT</h3>
      <p className="text-xs text-ink-3">{!gpt ? "Checking connection…" : gpt.unavailable ? "Connection status unavailable." : gpt.connected ? "Read-only creator marketplace access authorized." : gpt.enabled ? "Start in the ChatGPT connector, then approve read-only access here." : "Not connected · the connector is unavailable on this deployment."}</p>
      {gpt?.connected && <Button size="xs" variant="ghost" disabled={busy} onClick={() => run(() => api.delete("/chatgpt/connection"))}>Disconnect ChatGPT</Button>}</div>
    {message && <p role="status" className="text-xs">{message}</p>}
  </Card>;
}

export function Insights({ insights }) {
  if (!insights?.length) return <p className="text-xs text-ink-3">No platform insights retrieved.</p>;
  return <ul className="space-y-1">{insights.map((i) => <li key={i.metric} className="text-xs"><strong>{i.value.toLocaleString()} {i.metric.replaceAll("_", " ")}</strong> · {i.source} · retrieved {i.retrieved_at.slice(0, 10)}</li>)}</ul>;
}

/** A normal member session and an explicit decision. No OAuth tokens reach the SPA. */
export function ChatGPTConsent() {
  const [params] = useSearchParams();
  const me = useAuthStore((s) => s.vendor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function decide(allow) {
    setBusy(true); setError("");
    try {
      const { data } = await api.post("/chatgpt/consent", { ...Object.fromEntries(params), allow });
      window.location.replace(data.redirect); // only the exact server-registered callback; never a query-string redirect
    } catch (e) { setError(apiError(e, "Invalid or unavailable connection request")); setBusy(false); }
  }
  if (window.top !== window.self) return <p role="alert">Open the authorization page in its own browser tab to review this connection.</p>;
  return <main className="max-w-lg mx-auto"><Card className="space-y-3"><h1 className="text-xl font-bold">Connect your account to ChatGPT?</h1>
    <p>Signed in as <strong>@{me?.vendor_handle}</strong>.</p><p className="text-sm">ChatGPT will be able to identify this account, find listed creators and read open campaign briefs you can see. It cannot send invitations, read chats, submit offers, book services or move money.</p>
    <p className="text-xs text-ink-3">Approval replaces your previous ChatGPT grant. Disconnect at any time in Creator Hub.</p>
    {error && <p role="alert" className="text-sm">{error}</p>}<div className="flex gap-2"><Button disabled={busy} onClick={() => decide(true)}>Allow read-only access</Button><Button variant="secondary" disabled={busy} onClick={() => decide(false)}>Deny</Button></div>
  </Card></main>;
}
