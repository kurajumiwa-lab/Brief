import { useCallback, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowUpRight, MapPin, Ticket } from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import { grabHubAPI } from "@/lib/grabHubApi";
import { endDay, goalName, kes, Pager, ReadState, useRead, useWrite } from "./shared";
import MerchantLedger from "./MerchantLedger";
import PublishOffer from "./PublishOffer";

const tabs = { discover: "Find offers", mine: "My offers", shared: "My referrals", publish: "Publish offer" };
const empty = {
  discover: "No open offers here yet. Try another area or publish the first offer.",
  mine: "You haven’t published an offer yet. Start with one product or service and a reward that fits your margin.",
  shared: "No referral codes yet. Find an offer you can bring paying customers to.",
};

function ShareCode({ offer, link }) {
  const [notice, setNotice] = useState("");
  const url = `${window.location.origin}${link.path}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Link copied.");
    } catch {
      setNotice("Select and copy the link above.");
    }
  }
  return (
    <div className="space-y-2 rounded-xl bg-surface-2 p-3">
      <p className="text-sm">
        Your code: <strong className="font-mono tracking-wide">{link.code}</strong>
      </p>
      <a href={url} target="_blank" rel="noreferrer" className="block break-all text-xs underline">
        {url}
      </a>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={copy}>
          Copy link
        </Button>
        <Button
          size="sm"
          as="a"
          href={`https://wa.me/?text=${encodeURIComponent(`${offer.title} · ${kes(offer.price_kes)} at ${offer.merchant}. I may earn a referral reward. ${url}`)}`}
          rel="noreferrer"
          target="_blank"
          iconRight={ArrowUpRight}
        >
          Share on WhatsApp
        </Button>
      </div>
      {notice && (
        <p role="status" className="text-xs">
          {notice}
        </p>
      )}
    </div>
  );
}

function Board({ view }) {
  const [issued, setIssued] = useState({});
  const [area, setArea] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [stop, setStop] = useState("");
  const read = useRead(useCallback(() => grabHubAPI.offers(view, query, offset), [view, query, offset]));
  const { error, busy, run } = useWrite();
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">{tabs[view]}</h2>
      {view === "discover" && (
        <>
          <p className="text-sm text-ink-3">
            Creators and scouts: choose an offer you can recommend. Your code and handle will be public. You
            earn the stated reward from the merchant only on a paid result.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(area.trim());
              setOffset(0);
            }}
            className="flex items-end gap-2"
          >
            <Input
              wrapperClassName="min-w-0 flex-1"
              label="Search town or area"
              placeholder="e.g. Kisumu"
              maxLength={100}
              value={area}
              onChange={(e) => setArea(e.target.value)}
            />
            <Button type="submit" variant="secondary" icon={MapPin}>
              Find
            </Button>
          </form>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      {!read.data ? (
        <ReadState read={read} />
      ) : (
        <>
          {!read.data.items.length && (
            <Card className="text-sm text-ink-3">
              {empty[view]}{" "}
              {view === "mine" && (
                <Link className="font-semibold underline" to="/grabhub?tab=publish">
                  Publish an offer
                </Link>
              )}
            </Card>
          )}
          {read.data.items.map((o) => {
            return (
              <Card key={o.id} className="space-y-2 break-words">
                <p className="eyebrow">
                  {goalName(o.goal)} · {o.status}
                </p>
                <h3 className="text-lg font-bold">{o.title}</h3>
                <p className="text-sm text-ink-3">
                  {o.merchant} · {o.area} · ends {endDay(o.expires_at)} EAT
                </p>
                <p className="text-sm">
                  Buyer pays <strong>{kes(o.price_kes)}</strong> · Referrer earns{" "}
                  <strong>{kes(o.reward_kes)}</strong> per{" "}
                  {o.goal === "new_customer" ? "first paying customer" : "paid sale"}.
                </p>
                {view === "discover" && (
                  <>
                    <p className="whitespace-pre-line text-sm text-ink-3">{o.instructions}</p>
                    {issued[o.id] ? (
                      <ShareCode offer={o} link={issued[o.id]} />
                    ) : (
                      <Button
                        size="sm"
                        loading={busy}
                        icon={Ticket}
                        onClick={() =>
                          run(async () => {
                            const { data } = await grabHubAPI.share(o.id);
                            setIssued((old) => ({ ...old, [o.id]: data }));
                          })
                        }
                      >
                        Get my referral code
                      </Button>
                    )}
                  </>
                )}
                {o.totals && (
                  <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm">
                    {view === "shared" ? "From your code" : "Merchant-reported"}: {o.totals.paid_orders} paid
                    · {kes(o.totals.sales_kes)} sales · {kes(o.totals.referral_cost_kes)} in calculated
                    rewards.
                  </p>
                )}
                {view === "mine" && (
                  <Button as={Link} to={`/grabhub?offer=${o.id}`} size="sm" variant="secondary">
                    Open merchant ledger
                  </Button>
                )}
                {view === "shared" && o.status === "open" && <ShareCode offer={o} link={o.link} />}
                {view === "shared" &&
                  !o.link.retired &&
                  (stop === o.id ? (
                    <div className="space-x-2">
                      <Button
                        loading={busy}
                        size="sm"
                        variant="danger"
                        onClick={() =>
                          run(async () => {
                            await grabHubAPI.retire(o.id);
                            setStop("");
                            read.reload();
                          })
                        }
                      >
                        Permanently stop this code
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setStop("")}>
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => setStop(o.id)}>
                      Stop sharing
                    </Button>
                  ))}
              </Card>
            );
          })}
          <Pager offset={offset} next={read.data.next_offset} setOffset={setOffset} />
        </>
      )}
    </section>
  );
}

export default function GrabHubPage() {
  const [params, setParams] = useSearchParams();
  const view = Object.hasOwn(tabs, params.get("tab")) ? params.get("tab") : "discover";
  const id = params.get("offer");
  return (
    <main className="mx-auto max-w-3xl space-y-5 pb-8">
      <header className="rounded-2xl border border-edge-2 bg-surface-1 p-5">
        <p className="eyebrow text-brand-700 dark:text-brand-300">Wasta · Kenya merchant pilot</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight">GrabHub</h1>
        <p className="mt-2 text-base font-semibold">Reward a sale, not a share.</p>
        <p className="mt-1 max-w-xl text-sm text-ink-3">
          Publish one price. A creator or scout brings a buyer to your counter. Pay the referral reward
          directly only after you record the paid purchase.
        </p>
      </header>
      <nav aria-label="GrabHub workspace" className="flex flex-wrap gap-2">
        {Object.entries(tabs).map(([key, label]) => (
          <Button
            key={key}
            size="sm"
            as={Link}
            aria-current={!id && view === key ? "page" : undefined}
            variant={!id && view === key ? "primary" : "secondary"}
            to={`/grabhub?tab=${key}`}
          >
            {label}
          </Button>
        ))}
      </nav>
      {id ? (
        <MerchantLedger key={id} id={id} />
      ) : view === "publish" ? (
        <PublishOffer onPublished={(offer) => setParams({ offer })} />
      ) : (
        <Board key={view} view={view} />
      )}
    </main>
  );
}
