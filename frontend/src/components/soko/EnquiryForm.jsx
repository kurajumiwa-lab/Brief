import { useState } from "react";
import { Send } from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import { toast } from "@/components/ui/Toast";
import { apiError } from "@/lib/api";
import { sokoAPI } from "@/lib/sokoApi";

/**
 * ASK ABOUT A LISTING.
 *
 * A contact detail is optional, and it is stored only when the person says
 * they consent. The rule is enforced on the server too — this form refuses
 * early so the person is told why before anything is sent, instead of losing
 * the message they wrote.
 */
export default function EnquiryForm({ listing, code = "", onSent }) {
  const [message, setMessage] = useState("");
  const [quantity, setQuantity] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const hasContact = Boolean(phone.trim() || email.trim());

  const submit = async (event) => {
    event.preventDefault();
    if (!message.trim()) {
      setError("Write a message first.");
      return;
    }
    if (hasContact && !consent) {
      setError("Tick the box to send your contact details, or leave them out.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { data } = await sokoAPI.enquire(listing.reference, {
        message: message.trim(),
        quantity_requested: quantity ? Number(quantity) : null,
        contact_phone: phone.trim() || null,
        contact_email: email.trim() || null,
        contact_consent: hasContact && consent,
        code: code || null,
      });
      setMessage("");
      setQuantity("");
      setPhone("");
      setEmail("");
      setConsent(false);
      toast.success("Your question was sent.");
      onSent?.(data.enquiry);
    } catch (err) {
      setError(apiError(err, "Your question could not be sent."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="ds-title">Ask about this</h2>
        <p className="ds-meta mt-0.5">The owner answers here. Your contact details are optional.</p>
      </div>
      <form onSubmit={submit} className="space-y-3">
        <Textarea
          label="Your question"
          required
          rows={3}
          maxLength={2000}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="How much for 20 kg, and when can I collect?"
        />
        {listing.quantity_available !== null && listing.quantity_available !== undefined && (
          <Input
            label="How much do you want?"
            type="number"
            min="1"
            inputMode="numeric"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Phone (optional)"
            type="tel"
            maxLength={30}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <Input
            label="Email (optional)"
            type="email"
            maxLength={255}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <label className="flex items-start gap-2 text-xs text-ink-2">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 shrink-0"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          <span>
            The owner may use these contact details to answer me. They are shown to the owner and to nobody else.
          </span>
        </label>
        {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        <Button type="submit" loading={busy} icon={Send}>Send</Button>
      </form>
    </Card>
  );
}
