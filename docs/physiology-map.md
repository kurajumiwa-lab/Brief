# Physiology Map — the platform as a living body

*Architecture notes, v1 (2026-12-17). The body is the autonomic layer under the
existing product — it adds no shelves and no new destinations. Every organ is
wired to real subsystems and real rows; when the body has nothing to say, it
says nothing.*

The living body is the most battle-tested systems architecture on earth: it
runs for decades, prioritises ruthlessly, repairs itself, and never treats a
splinter and a heart attack as the same event. This map borrows its *mechanics*,
not its vocabulary for decoration.

## The organs

| Organ | Body function | Product function | Where it lives |
|---|---|---|---|
| **Heart** | circulation, near-first but not near-only | pushes live opportunities (`market_opportunities`) and open work (`business_requests`) to vendors by distance tier — home estate → town → county → afar | `app/modules/body/heart.py` · `GET /api/body/pulse` · the heartbeat line on Home (`PulseStrip`) |
| **Nervous system** | reflexes and senses with different latencies | every notification is classed at birth: **reflex** (money/safety/dispute), **pain** (act today), **touch** (routine contact), **proprioception** (background vitals) — priority in code, not in the reader's patience | `app/modules/body/nervous.py` · `notifications.nerve_class` · the Inbox orders reflex-first and marks the two urgent classes |
| **Hippocampus** | working memory | private notes on any subject (a customer, a request, a listing) — pinned when it matters | `app/modules/body/memory.py` · `notes` · `GET/POST /api/body/notes` |
| **DNA** | the heritable double helix | the review system: both sides may write, but when the customer leaves a great review the vendor's reciprocal strand is **relieved** (one tap to draft, or nothing) — the vendor keeps one loud button instead: raise an alarm about a customer | `app/modules/body/dna.py` · `GET /api/body/dna/review-duty` · `POST /api/body/dna/alarm` |
| **Immune record** | tagging a pathogen | a `dna_alarm` is not a review: append-only, reasoned, never touches a public score; it feeds the trust desk | `dna_alarms` |
| **Lymphatic system** | drain what is stagnant, flag what must be fought | scans publications for underperformance (low reach, thin stories, stale drafts) → **advice** first (specific and fixable), **flagged** after a 7-day correction window (the creator fixes it themselves), **resolved** when done | `app/modules/body/lymph.py` · `GET /api/body/lymph` |

## The nervous priority table

The working code gives priority rather than all equal (`nervous.NERVE_BY_TYPE`,
mirrored client-side in `frontend/src/lib/nerves.js`):

- **reflex** — payment events, disputed trade proofs, deal accept/decline, holds expiring: *drop everything*.
- **pain** — source requests, deal proposals, bookings, enquiries, opportunities near home, claims expiring: *act today*.
- **touch** — invites, follows, reminders, confirmations: routine contact.
- **proprioception** — milestones, governance, benefits, settled movements: the platform humming; no badge.

New notification types default to `touch` — loudness is earned in the table,
the way a reflex arc is. The heart may override per-signal: the *same*
opportunity is `pain` next door and `touch` from afar.

## Principles

1. **Autonomous, not decorative.** Organs run on the scheduler (`body/sweep.py`,
   four heartbeats an hour) and on demand (`POST /api/body/beat`).
2. **Silence is a feature.** No empty counters (the pulse strip renders nothing
   when nothing circulates), no nagging (a beat never repeats a signal).
3. **Asymmetric by design.** Workload follows the body: the customer writes the
   long strand, the vendor is relieved of reciprocation and keeps the alarm.
4. **Advice before punishment.** The lymph advises in specifics ("3 slides and
   2 opens in 48h"), escalates only through a correction window, and the
   creator does the correcting.
5. **No new shelves.** The body lives inside the existing home, inbox and desk
   surfaces — lighter, more intelligent, never louder.

## What grows next

- shelf scanning (`stale_listing`, `quiet_shelf` signals are already in the schema)
- the lymphatic report on the creator's desk surface (UI)
- the DNA review-duty prompt inside the trade completion flow (UI)
- the heart's working-unit map (hire/work vessels beyond `business_requests`)
