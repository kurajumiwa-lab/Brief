"""
Seed the digest with real knowledge — the desks' own facts, sourced.

Run:  python -m seed_digest

Everything here is real, checkable knowledge (from KRA eTIMS / Legal Notice
64/2024 and the platform's own guarantees) — not dummy data. The briefs and
Brief Editions go through `ingest()` so Wallace's three-part test is applied
for real; the quizzes are written to the quiz shape directly. Each run is
idempotent per title (existing titles are skipped).
"""

import asyncio

from sqlalchemy import select

from app.database import async_session
from app.modules.digest import service
from app.modules.digest.models import DigestItem

BRIEFS = [
    dict(topic="tax", title="Your KRA PIN is exactly 11 characters",
         text="A letter, nine digits, and a final capital letter — the format is A or P, nine "
              "digits, then a letter, like A123456789B. Every eTIMS invoice you send names it, "
              "and from 1 January 2026 KRA validates it at filing. Check yours before the next "
              "invoice goes out.",
         source_name="KRA eTIMS · Legal Notice 64/2024",
         source_url="https://www.kra.go.ke"),
    dict(topic="tax", title="Three tax rates, one code per invoice line",
         text="The eTIMS tax-rate codes are 16% standard, 8% special, and 0% zero-rated, plus "
              "exempt and out-of-scope. Each invoice line carries exactly one code — mixing rates "
              "on a line is how reconciliations break. Set your price list to the right code once, "
              "and invoicing stays clean all year.",
         source_name="KRA eTIMS · tax rate codes",
         source_url="https://www.kra.go.ke"),
    dict(topic="tax", title="The control number comes back from KRA",
         text="Serial numbers and unique invoice IDs are yours to mint, in series A, C and D. "
              "The control number and QR code come BACK from KRA after you transmit. Never invent "
              "one: a fabricated control number is a reconciliation failure waiting to surface at "
              "filing. Transmit, then wait for the reply.",
         source_name="KRA eTIMS · s.23A transmission model",
         source_url="https://www.kra.go.ke"),
    dict(topic="tax", title="Since 1 January 2026, KRA validates at filing",
         text="KRA validates your returns against eTIMS data when you file. Invoice today the way "
              "you will wish you had at filing: accurate PINs, correct rate codes, real serials. "
              "The five minutes at the counter are cheaper than the amendment later.",
         source_name="KRA eTIMS · Finance Act timetable",
         source_url="https://www.kra.go.ke"),
    dict(topic="tax", title="When eTIMS is down, the clock starts",
         text="If your invoicing system fails during an outage, notify KRA within 24 hours and keep "
              "evidence of the outage itself. The notification is the compliance; the evidence is "
              "the defence. A screenshot with a timestamp costs nothing and settles everything.",
         source_name="KRA eTIMS · outage duty",
         source_url="https://www.kra.go.ke"),
    dict(topic="tax", title="Not everything needs an eTIMS invoice",
         text="Emoluments, imports, investment allowances, airline tickets, interest under final "
              "tax, and non-resident services sit outside the eTIMS invoicing duty. Know the "
              "exclusion list before you over-invoice — and when in doubt, ask your tax agent "
              "rather than guess at the counter.",
         source_name="KRA eTIMS · exclusions",
         source_url="https://www.kra.go.ke"),
    dict(topic="trust", title="The platform holds no money for you and lends you none",
         text="Payment runs directly between the two of you; the platform's job is the record, the "
              "signals and the proof. Anyone claiming to hold funds on your behalf is running a "
              "scam — report them the same hour. Keep every payment message until the trade proof "
              "is confirmed.",
         source_name="Wasta Trade Protection",
         source_url=None),
    dict(topic="money", title="A receipt is proof — if you scan it at the counter",
         text="A receipt-backed trade proof turns a paper receipt into a trust record: the buyer "
              "scans, the shop confirms, and the trade counts toward both track records. Ask for "
              "the scan at the point of sale — after you have walked out is too late. Two confirmed "
              "proofs beat ten promises.",
         source_name="Wasta Trade Proofs",
         source_url=None),
]

QUIZZES = [
    dict(topic="tax", title="Business Power: how long is a KRA PIN?",
         question="How many characters is a KRA PIN?",
         options=["9", "10", "11", "12"], answer_index=2,
         explanation="A letter, nine digits, and a capital letter — 11 characters in the shape "
                     "A123456789B. It appears on every invoice you send."),
    dict(topic="tax", title="Business Power: the standard VAT rate",
         question="What is the standard VAT rate code on an eTIMS invoice line?",
         options=["8%", "10%", "16%", "20%"], answer_index=2,
         explanation="16% is the standard rate code. 8% is the special rate; zero-rated, exempt "
                     "and out-of-scope each carry their own code."),
    dict(topic="tax", title="Business Power: who issues the control number?",
         question="Who issues the invoice control number?",
         options=["Your POS generates it", "You decide it", "KRA, after you transmit", "The buyer supplies it"],
         answer_index=2,
         explanation="Serials and unique IDs are yours; the control number and QR code come back "
                     "from KRA post-transmission. Never fabricate one."),
    dict(topic="tax", title="Business Power: eTIMS goes down mid-day",
         question="Your invoicing system fails during an eTIMS outage. What is your first duty?",
         options=["Wait for it to fix itself", "Notify KRA within 24 hours",
                  "Delete the failed invoices", "Stop trading for a week"],
         answer_index=1,
         explanation="Notify KRA within 24 hours and keep evidence of the outage. The "
                     "notification is the compliance; the evidence is the defence."),
]

EDITIONS = [
    dict(topic="tax", title="The eTIMS essentials, condensed",
         text=(
             "Every business in Kenya that invoices now speaks eTIMS, and the vocabulary is small "
             "enough to hold in your head. This is the whole of it, condensed from the KRA brief "
             "the desks keep. "
             "First, identity. Your seller PIN is eleven characters — a letter, nine digits, a "
             "capital letter — and the buyer's PIN rides the invoice whenever they are registered. "
             "Second, the paper. A valid invoice names a serial and a unique ID (both yours, in "
             "series A for sales, C for credit notes, D for debits), a date with a time, item "
             "codes, quantities, units, prices, and one tax-rate code per line: 16% standard, 8% "
             "special, 0% zero-rated, exempt, or out-of-scope. "
             "Third, the return path. You transmit; KRA answers with a control number and a QR "
             "code. Those two come back — inventing them is the classic reconciliation failure. "
             "Fourth, the deadline. Since 1 January 2026, KRA validates returns against eTIMS "
             "data at filing, so the invoice you write today is the return you defend tomorrow. "
             "Fifth, the edges. Some flows sit outside the duty entirely — emoluments, imports, "
             "investment allowances, airline tickets, interest under final tax, non-resident "
             "services — and when the system itself fails, one duty is absolute: notify KRA "
             "within 24 hours and keep the evidence. "
             "Eleven characters, one code per line, transmit and wait, file as you invoiced, "
             "notify within a day. Everything else is accounting."
         ),
         source_name="KRA eTIMS · condensed from the desks' KRA brief",
         source_url="https://www.kra.go.ke"),
    dict(topic="growth", title="What a business network is for, condensed",
         text=(
             "A network is not a following. The difference decides whether your network pays you. "
             "A following is an audience that watches; a network is a set of people who trade with "
             "you, send work to you, and tell you the truth early. Three tests separate them. "
             "One: does contact turn into exchange? A network produces orders, quotes, referrals — "
             "measurable movement — not just views. Two: does information travel faster inside it? "
             "The trader who hears about a price shift or a scam on Tuesday instead of Friday has "
             "a network; the rest have contacts. Three: does it survive your absence? If everything "
             "stops when you stop posting, you have an audience. "
             "The professional side is where this pays: businesses buy on trust, and trust is "
             "built in small, repeated, recorded exchanges — a quote answered same day, a receipt "
             "confirmed, a great review returned without being asked. This platform's job is to "
             "make those exchanges visible, local, and cheap to repeat. Start where you trade: "
             "the shops near you, the suppliers who delivered, the customers who paid on time. "
             "Twelve real trading relationships beat twelve thousand followers, every quarter."
         ),
         source_name="The Brief desks · network economics",
         source_url=None),
]


async def main() -> None:
    async with async_session() as db:
        existing = {(i.kind, i.title) for i in (await db.execute(select(DigestItem))).scalars()}
        made = 0

        for b in BRIEFS:
            if ("brief", b["title"]) in existing:
                continue
            await service.ingest(db, source_name=b["source_name"], source_text=b["text"],
                                 source_url=b.get("source_url"), kind="brief", topic=b["topic"],
                                 title=b["title"], publish=True)
            made += 1

        for q in QUIZZES:
            if ("quiz", q["title"]) in existing:
                continue
            db.add(DigestItem(
                kind="quiz", topic=q["topic"], status="published", title=q["title"],
                body=q["explanation"], question=q["question"], options=q["options"],
                answer_index=q["answer_index"], explanation=q["explanation"],
                source_name="The Brief desks · Business Power",
            ))
            made += 1

        for e in EDITIONS:
            if ("brief_edition", e["title"]) in existing:
                continue
            await service.ingest(db, source_name=e["source_name"], source_text=e["text"],
                                 source_url=e.get("source_url"), kind="brief_edition",
                                 topic=e["topic"], title=e["title"], publish=True)
            made += 1

        # hand the queue to the autonomic rhythm: date today's brief and question
        promoted = await service.rotate_daily(db)
        await db.commit()
        print(f"seed_digest: {made} items created, {len(existing)} existing left alone; "
              f"rotated today: {promoted}")


if __name__ == "__main__":
    asyncio.run(main())
