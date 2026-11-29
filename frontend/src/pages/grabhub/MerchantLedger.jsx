import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { grabHubAPI } from "@/lib/grabHubApi";
import { endDay, goalName, kes, Pager, ReadState, useRead, useWrite } from "./shared";

function RecordSale({ offer, saved }) {
  const [form, setForm] = useState({
    code: "",
    paid_kes: "",
    order_no: "",
    customer_no: "",
    checked_payment: false,
    first_purchase: false,
  });
  const { busy, error, run } = useWrite();
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }) });
  const check = (k) => ({ checked: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.checked }) });
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const { data } = await grabHubAPI.record(offer.id, {
        ...form,
        code: form.code.trim().toUpperCase(),
        paid_kes: Number(form.paid_kes),
        order_no: Number(form.order_no),
        customer_no: form.customer_no ? Number(form.customer_no) : null,
      });
      saved(
        data.reversed
          ? `Order #${data.order_no} was already reversed. Nothing was added.`
          : `Order #${data.order_no} is recorded once in your ledger.`,
      );
    });
  };
  return (
    <Card as="section" className="space-y-3">
      <h2 className="text-lg font-bold">Record a paid purchase</h2>
      <p className="text-sm text-ink-3">
        Check that the referred buyer received {offer.title} and paid {kes(offer.price_kes)}. Use numbers from
        your own shop book, never phone numbers or M-Pesa messages.
      </p>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            required
            minLength={10}
            maxLength={10}
            label="Buyer’s referral code"
            autoCapitalize="characters"
            autoComplete="off"
            {...bind("code")}
          />
          <Input
            required
            label="Amount paid for this item (KES)"
            type="number"
            min="1"
            max="1000000"
            step="1"
            {...bind("paid_kes")}
          />
          <Input
            required
            label="Shop order number"
            type="number"
            min="1"
            max="9999999"
            step="1"
            hint="One number per paid order across all your offers."
            {...bind("order_no")}
          />
          <Input
            required={offer.goal === "new_customer"}
            label="Shop customer number"
            type="number"
            min="1"
            max="9999999"
            step="1"
            hint={
              offer.goal === "new_customer"
                ? "Required: use the same shop-book number every time this buyer returns."
                : "Optional. Leave blank for an anonymous walk-in sale."
            }
            {...bind("customer_no")}
          />
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input className="mt-1" required type="checkbox" {...check("checked_payment")} />I checked the
          completed payment in my till or cash book. The buyer agreed to use this code and is not the
          referrer.
        </label>
        {offer.goal === "new_customer" && (
          <label className="flex items-start gap-2 text-sm">
            <input className="mt-1" required type="checkbox" {...check("first_purchase")} />I checked my shop
            records: this is the customer’s first paid purchase.
          </label>
        )}
        {error && (
          <p role="alert" className="text-sm">
            {error}
          </p>
        )}
        <Button type="submit" loading={busy}>
          Record paid result
        </Button>
      </form>
    </Card>
  );
}

export default function MerchantLedger({ id }) {
  const [offset, setOffset] = useState(0);
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState("");
  const [reason, setReason] = useState("refund");
  const read = useRead(useCallback(() => grabHubAPI.ledger(id, offset), [id, offset]));
  const { busy, error, run } = useWrite();
  function saved(message) {
    setNote(message);
    setConfirm("");
    setOffset(0);
    read.reload();
  }
  if (!read.data) return <ReadState read={read} />;
  const { offer, totals, partners, records, next_offset: next } = read.data;
  return (
    <div className="space-y-4">
      <header>
        <Link to="/grabhub?tab=mine" className="text-xs underline">
          All my offers
        </Link>
        <p className="eyebrow mt-3">Private merchant ledger · {goalName(offer.goal)}</p>
        <h2 className="text-2xl font-bold break-words">{offer.title}</h2>
        <p className="text-sm text-ink-3">
          {offer.area} · {kes(offer.price_kes)} at checkout · {offer.status} · ends {endDay(offer.expires_at)}{" "}
          EAT
        </p>
      </header>
      {note && (
        <p role="status" className="rounded-xl bg-brand-50 p-3 text-sm dark:bg-brand-500/10">
          {note}
        </p>
      )}
      <Card className="space-y-3">
        <h3 className="font-semibold">Merchant-reported results</h3>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Paid purchases", totals.paid_orders],
            ["First paying customers", totals.new_customers],
            ["Sales value", kes(totals.sales_kes)],
            ["Referral rewards", kes(totals.referral_cost_kes)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-ink-3">{label}</dt>
              <dd className="font-bold">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-ink-3">
          {offer.used} of {offer.places} lifetime places used. First customers are a subset of paid purchases,
          not extra sales. Refunded or corrected orders are excluded. Rewards are calculated, not paid by
          Wasta.
        </p>
        {partners.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold">Rewards by referrer</summary>
            <ul className="mt-2 text-sm">
              {partners.map((p) => (
                <li key={p.handle}>
                  @{p.handle} · {p.orders} paid · {kes(p.reward_kes)}
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>
      {offer.status === "open" && <RecordSale offer={offer} saved={saved} />}
      <Card className="space-y-3">
        <h3 className="font-semibold">Order book</h3>
        {!records.length && (
          <p className="text-sm text-ink-3">No paid result recorded. Publishing and sharing do not count.</p>
        )}
        <ul className="divide-y divide-edge-1">
          {records.map((r) => (
            <li key={r.id} className="py-2 text-sm">
              <p className="font-semibold">
                Order #{r.order_no} · @{r.referrer}
              </p>
              <p className="text-xs text-ink-3">
                {endDay(r.recorded_at)} EAT · {r.reversed ? `Reversed: ${r.reason}` : "Counted"}
              </p>
              {!r.reversed &&
                (confirm !== r.id ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setReason("refund");
                      setConfirm(r.id);
                    }}
                  >
                    Reverse order #{r.order_no}
                  </Button>
                ) : (
                  <div className="mt-2 space-y-2">
                    <Select
                      label="Reason to remove this result"
                      options={[
                        { value: "refund", label: "Customer refunded" },
                        { value: "correction", label: "Recorded in error" },
                      ]}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <p className="text-xs text-ink-3">
                      This removes the sale and reward from your totals; it does not send money back.
                    </p>
                    <Button
                      variant="danger"
                      size="sm"
                      loading={busy}
                      onClick={() =>
                        run(async () => {
                          await grabHubAPI.reverse(id, r.id, reason);
                          saved(`Order #${r.order_no} reversed.`);
                        })
                      }
                    >
                      Confirm reversal
                    </Button>{" "}
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm("")}>
                      Cancel
                    </Button>
                  </div>
                ))}
            </li>
          ))}
        </ul>
        <Pager offset={offset} next={next} setOffset={setOffset} />
      </Card>
      {offer.status !== "closed" && (
        <div>
          {confirm === "close" ? (
            <div className="space-y-2">
              <p className="text-sm">
                Close for everyone? Shared codes stop working, but your order book stays available.
              </p>
              <Button
                size="sm"
                variant="danger"
                loading={busy}
                onClick={() =>
                  run(async () => {
                    await grabHubAPI.close(id);
                    saved("Offer closed.");
                  })
                }
              >
                Confirm closure
              </Button>{" "}
              <Button size="sm" variant="ghost" onClick={() => setConfirm("")}>
                Keep offer
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => setConfirm("close")}>
              Close offer
            </Button>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
