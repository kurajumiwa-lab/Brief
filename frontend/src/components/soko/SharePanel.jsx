import { useState } from "react";
import { Copy, Share2, XCircle } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import { toast } from "@/components/ui/Toast";
import { CHANNELS, shareTextFor } from "@/config/soko";
import { apiError } from "@/lib/api";
import { sokoAPI } from "@/lib/sokoApi";

const SHARE_STATUS = {
  active: { label: "Working", tone: "brand" },
  unavailable: { label: "Down while the listing is", tone: "amber" },
  withdrawn: { label: "Withdrawn", tone: "gray" },
};

async function copy(text, what) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied.`);
  } catch {
    toast.error("Could not copy. Select the text and copy it by hand.");
  }
}

/**
 * SHARE — a tracked link, and the words to paste with it.
 *
 * The text is the owner's own: the title, the price, how much there is and the
 * place, then the link. Nothing this platform wrote about the listing is
 * added to it, and the owner can read exactly what will be posted before it is.
 *
 * Every share is counted. A link that stops working says so rather than
 * opening a page that no longer exists, and the count never includes a tap on
 * a link that was already down.
 */
export default function SharePanel({ listing, shares = [], onChanged }) {
  const [channel, setChannel] = useState("whatsapp");
  const [materialTitle, setMaterialTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState(null);
  const [error, setError] = useState("");

  const create = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await sokoAPI.share(listing.reference, { channel, material_title: materialTitle.trim() });
      setMade(data);
      setMaterialTitle("");
      onChanged?.();
    } catch (err) {
      setError(apiError(err, "The link could not be made."));
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (code) => {
    try {
      await sokoAPI.withdrawShare(code);
      toast.success("That link no longer works.");
      onChanged?.();
    } catch (err) {
      toast.error(apiError(err, "The link could not be withdrawn."));
    }
  };

  const trackedUrl = made ? `${window.location.origin}${made.share_path}` : "";
  const pasteText = made ? shareTextFor(made, listing, window.location.origin) : "";

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="ds-title">Share</h2>
        <p className="ds-meta mt-0.5">
          One link per place you post it, so you can see which one people actually tap.
        </p>
      </div>

      <form onSubmit={create} className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Where are you posting it?"
          value={channel}
          onChange={(e) => setChannel(e.target.value)}
          options={CHANNELS}
        />
        <Input
          label="Caption title (optional)"
          value={materialTitle}
          maxLength={200}
          placeholder={listing.title}
          onChange={(e) => setMaterialTitle(e.target.value)}
        />
        <div className="sm:col-span-2">
          <Button type="submit" loading={busy} icon={Share2}>Make a link</Button>
        </div>
      </form>
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}

      {made && (
        <div className="ds-panel space-y-2 p-3">
          <p className="text-2xs font-semibold text-ink-2">What to paste</p>
          <Textarea
            label="Share text"
            readOnly
            rows={3}
            value={pasteText}
            onFocus={(e) => e.target.select()}
          />
          <p className="break-all text-2xs text-ink-3">
            Tracked link: <span className="font-mono">{trackedUrl}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" icon={Copy} onClick={() => copy(pasteText, "Text")}>
              Copy text
            </Button>
            <Button size="sm" variant="secondary" icon={Copy} onClick={() => copy(trackedUrl, "Link")}>
              Copy link
            </Button>
            <Button
              size="sm"
              as="a"
              href={`https://wa.me/?text=${encodeURIComponent(pasteText)}`}
              target="_blank"
              rel="noreferrer"
            >
              Open WhatsApp
            </Button>
          </div>
        </div>
      )}

      {shares.length > 0 && (
        <ul className="divide-y divide-edge-1">
          {shares.map((share) => {
            const state = SHARE_STATUS[share.status] || SHARE_STATUS.active;
            return (
              <li key={share.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-ink-1">{share.material_title}</span>
                  <span className="ds-meta">
                    {CHANNELS.find((c) => c.value === share.channel)?.label ?? share.channel} · {share.tracked_visits}{" "}
                    visit{share.tracked_visits === 1 ? "" : "s"} · /s/{share.code}
                  </span>
                </span>
                <Badge variant={state.tone}>{state.label}</Badge>
                {share.status !== "withdrawn" && (
                  <Button size="xs" variant="dangerGhost" icon={XCircle} onClick={() => withdraw(share.code)}>
                    Withdraw
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
