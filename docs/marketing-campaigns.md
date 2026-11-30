# Brand Campaigns

A campaign hires a service provider. It does not create stock, reserve an event vendor, open a payment account or guarantee an audience. Campaigns use the normal member login. On **Home → Quick actions**, **Creator Hub · Edit rate card** opens your service packages and **Brand Campaigns · Hire a creator** opens the campaign board. To write a brief directly, choose **Create → Business publishing → Write a campaign brief**. Both workspaces are also under **Profile → Sales and creator tools**.

For a merchant paying per completed sale or first-time paying customer rather than for content, use [GrabHub](grabhub-kenya-pilot.md). A booking here never increments that pilot’s sales or acquisition totals.

## From a brief to a booking

1. A brand describes the product/service, objective, target audience, location or nationwide scope, creator niches, platforms, deliverables, KES budget and delivery deadline. A brief is visible to signed-in members; do not include private contact or negotiation details.
2. **Find creators for this brief** orders listed creators by fit. Brands can narrow the list by package price, city, niche, platform, language and self-reported audience. Open a public card, then confirm an invitation to a specific creator. The invitation is private; it does not make the brief exclusive. Creators can also apply to open briefs without an invitation.
3. A creator explains their suitability and scope, quotes a positive whole KES amount, and optionally attaches their own published card. A bookable offer states that the brand may confirm those terms. The creator sees their sent offers in the Hub, including changes of status.
4. A brand may ask for a revision, reject the proposal, or confirm the displayed version. A revision request is feedback, not an amendment to an agreement. A creator can withdraw a pending proposal. Successful confirmation closes the campaign, rejects competing pending offers and records the price, scope, deliverables and deadline. A stale or repeated confirmation does not create a second booking.

## API and privacy

Paths below are relative to `/api`, require a normal member session and infer ownership from that session. The only anonymous entry in this workflow is `GET /event-desk/public/rate-cards/{handle}` for a published card.

| Action | Endpoint |
|---|---|
| Save own card, packages and discovery preferences together | `PUT /creators/workspace` |
| Browse creators; optionally rank against an **owned** campaign | `GET /creators?campaign_id=…` |
| Publish / browse briefs | `POST /campaigns`, `GET /campaigns` |
| Read brief, permitted offers and booking | `GET /campaigns/{id}` |
| Direct invitation / my invitations | `POST /campaigns/{id}/invitations`, `GET /campaigns/my-invitations` |
| Apply / track my offers | `POST /campaigns/{id}/offers`, `GET /campaigns/my-offers` |
| Request revision / submit new terms | `POST /campaigns/{id}/offers/{offer}/request-revision`, `PUT /campaigns/{id}/offers/{offer}` |
| Reject / withdraw / confirm | `POST /campaigns/{id}/offers/{offer}/{reject,withdraw,book}` |
| Close without agreement | `POST /campaigns/{id}/close` |

Applicants see **only their own** offer. The booking is returned to the brand and the winning creator, not to losing applicants. Invitations, new or revised proposals, revision requests and confirmations link to the right campaign from the recipient’s Inbox. Notifications contain the campaign title and ID, not prices, private scope or feedback. Message buttons open the existing direct chat; blocking prevents new direct contact.

**Compatibility with `0087`:** the old brief and offer API shapes are still accepted. A legacy offer with no booking consent is **selection only** (`/accept`); it can never be turned into a booking by replaying an old accept action. An old event request is still an organiser’s broadcast, not a campaign or direct invitation.

See the [release checklist](creator-services-release.md) for migrations `0088`–`0090`, account-isolation checks, the production hold, integration credentials and remaining work. ChatGPT reads visible briefs and creator discovery only; it cannot send offers or book a creator. Neither provider integration is needed to use the marketplace.
