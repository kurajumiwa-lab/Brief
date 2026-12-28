# Wasta Magazine — Hybrid Editorial Redesign Specification

**Status:** Implemented on this branch; application-database migration and production rollout are separate release steps

**Branch:** `arena/e9120a07-brief`

**Base:** `1219185` (the merged Wasta Magazine release)

**Product direction:** Premium African editorial design with meaningful community interaction

## 1. Creative direction

Build **Wasta Magazine — The African Stories Network** as a recognizable editorial brand inside the Wasta ecosystem, not as a separate application and not as another generic news feed.

The intended balance is:

- **70% editorial elegance:** warm ivory, forest green, refined serif headlines, generous whitespace, strong photography and archive-like reading layouts.
- **20% creative storytelling:** expressive comics, cartoons, satire, illustration, color and visual-first formats.
- **10% experimental interaction:** reading progress, immersive comic reading, thoughtful transitions and saved collections. Motion must remain subordinate to reading.

The main magazine remains elegant and editorial. Comics, satire and other experimental formats become immersive sub-experiences inside the same publication.

### Non-negotiable architecture

1. Wasta Magazine remains a publishing and presentation layer over the existing `editions` rows. Do not create a second article/content table.
2. Preserve existing vendor accounts, authentication, roles, publisher identity, media storage, publishing workflows and published URLs.
3. Preserve the existing Wasta platform navigation and authentication. The magazine owns its internal navigation; do not redesign the frozen `YOUR WASTA DESKTOP` shell as part of this work.
4. Legacy attached Editions records with `department=NULL` remain outside the magazine feed and continue to use their existing Editions routes.
5. Public reading remains public. Author/editor private-read exceptions remain separate from public discovery visibility.
6. Do not fabricate articles, creators, counts, rewards, categories or controls. Every visible destination must have a real route and every action must call a real API or explicitly labelled device-local store.

## 2. Current-state audit

The merged implementation already provides a useful foundation:

| Area | Existing capability to preserve | Redesign implication |
| --- | --- | --- |
| Content model | Shared `Edition` rows with magazine format, department, review, rights, scheduling and series metadata | Extend presentation and taxonomy additively; never copy content into a parallel table. |
| Publishing | Drafts, structured slides, media upload, preview, community/editorial/featured pathways, scheduling and rights confirmation | Retain the working studio and add clearer guidance, feedback and status hierarchy. |
| Editorial review | Author/editor role checks, approval/rejection, featuring, takedown, revisions and reports | Keep server-side authorization and private editorial metadata unchanged. |
| Reader | Public detail reads, safe text rendering, comments, likes, bookmarks, sharing, reports and JSON-LD | Add reading progress, related stories, focus mode and richer navigation without weakening privacy guards. |
| Comics | Series, ordered episodes, panel media, series reordering and creator ownership | Give comics a distinct visual and panel-reading experience rather than forcing the article layout. |
| Writers | Creator profiles, biographies, avatars, listed state, follows, published work and private owner lists | Build a real directory and richer portfolios using existing profile and publication data. |
| Discovery | Feed filters for department, format, query, creator, featured and pagination | Reuse these contracts; add only the search/taxonomy extensions that are actually required. |
| Rewards | Existing digest story submissions can record `reward_points` on acceptance; existing trust/earnings surfaces hold other reward data | Do not conflate magazine likes with rewards or invent a magazine points award. Define any new award as a separate, idempotent backend feature. |

### Current taxonomy constraint

The current canonical magazine departments are:

`stories`, `satire`, `comics`, `cartoons`, `opinion`, `photo_video`.

The requested Business, Culture, African Voices, Technology and Lifestyle destinations do **not** currently exist as backend departments. They must not be rendered as dead links or presented as though existing records automatically belong to them.

## 3. Design system

### 3.1 Magazine tokens

Add magazine-scoped semantic tokens rather than changing the global Wasta brand palette:

| Token | Value | Use |
| --- | --- | --- |
| `magazine.forest` | `#104B3D` | Primary editorial identity, masthead and primary actions |
| `magazine.ivory` | `#F4F0E6` | Main reading and homepage background |
| `magazine.ink` | `#24211F` | Headlines and primary body text |
| `magazine.earth` | `#C77B45` | African earth accent, editorial rules and supporting imagery |
| `magazine.violet` | `#7250DB` | Creative storytelling and selected creative states |
| `magazine.gold` | `#E6B84B` | Highlight gold, editor picks and restrained emphasis |
| `magazine.pink` | `#E9A3B7` | Comic/cartoon accents, never required for body copy |
| `magazine.teal` | `#48B6A3` | Fresh creative accent and progress indicators |
| `magazine.paper` | `#FFFFFF` | Cards, reading surfaces and elevated panels |

Existing magazine color names may remain as compatibility aliases during migration. New components should use semantic names so a future palette change does not require a component rewrite. Do not change global tokens used by marketplace or desktop surfaces.

### 3.2 Typography and layout

- **Display/headlines:** Fraunces, with tight but readable line lengths and strong editorial hierarchy.
- **Body/UI:** Plus Jakarta Sans, with comfortable paragraph spacing and a readable measure.
- **Article reading:** serif display for headlines; sans-serif body for default reading. A focus mode may use a slightly larger reading measure without changing content.
- **Mobile first:** single column, 16px minimum page gutters, 44px minimum touch targets and no horizontal page overflow.
- **Tablet:** two-column editorial grids where content benefits from them.
- **Desktop:** a publication layout with a restrained masthead, asymmetric cover story and multi-column shelves; never merely an enlarged mobile feed.
- **Spacing:** use an 4/8/16/24/32px rhythm and consistent section separators.
- **Motion:** 150–250ms transitions for cards, bookmarks and category changes. Honor `prefers-reduced-motion`; no animation is required to complete an action.

### 3.3 Imagery and empty states

Use real `cover_url`, slide media and creator images. Preserve the existing designed cover-tone fallback when an image is absent. Use lazy loading below the fold, appropriate aspect ratios and meaningful alternative text. Never substitute invented photography or invented publications to fill a shelf.

Every data region needs four honest states:

1. Loading skeleton/spinner with a useful label.
2. Empty state explaining what is real and offering a real next action.
3. Error state with a retry path and no false success message.
4. Success state with visible confirmation and the resulting destination or record.

## 4. Information architecture and routes

Keep all existing public URLs working. Add static magazine routes before the existing `/magazine/:slug` route so they cannot be interpreted as publication slugs.

| Destination | Route | Behavior |
| --- | --- | --- |
| Home | `/magazine` | Premium cover, editorial shelves and real discovery entry points |
| Discover | `/magazine/discover` | Search, category/format filtering and trending content |
| Department | `/magazine/department/:department` | Existing department feed; preserve and enhance |
| Article / episode | `/magazine/:slug` | Existing safe reader; comics may use an immersive panel mode |
| Comic series | `/magazine/comics/:seriesId` | Series cover, creator, episodes and chapter navigation |
| Saved / library | `/magazine/saved` | Saved stories, favorite comics, reading history and collections |
| Writers | `/magazine/writers` | Real creator directory and follow entry points |
| Writer profile | `/magazine/creators/:handle` | Existing profile route with richer portfolio presentation |
| My magazine account | `/magazine/account` | Existing identity, drafts, saved work and links to existing Wasta account/rewards surfaces |
| Publishing studio | `/magazine/publish` | Existing authenticated publishing workflow, enhanced |
| Editorial review | `/magazine/editorial` | Existing role-gated review desk |
| Legacy Editions | `/editions`, `/editions/:slug` | Unchanged; legacy attached records remain here |

### Magazine internal navigation

Use one consistent magazine-owned navigation on Home, Discover, Saved, Writers and My Account:

`Home · Discover · Saved · Writers · My Account`

“Publish” is a prominent action, not a fifth primary destination. The existing global Wasta navigation and account menu remain intact. “Back to Wasta” must lead to the existing platform home, not a fabricated destination.

## 5. Screen specifications

### 5.1 Magazine homepage

**Purpose:** establish the publication’s identity and help a reader find a real story immediately.

**Mobile order**

1. Masthead: `WASTA.` / `THE AFRICAN STORIES NETWORK`, one-sentence editorial promise and a real search action.
2. Internal navigation.
3. Featured cover story with real cover imagery, department, headline, summary, author and reading time.
4. Editor’s picks or latest publications, labelled according to the actual data source.
5. Department grid using only supported departments.
6. Trending stories based on real open/engagement data.
7. Latest publications grid.
8. Comics and cartoons visual shelf.
9. Writer spotlight from real creator profiles.
10. Contributor invitation to `/magazine/publish`.

**Desktop order**

Use an asymmetric cover-story composition with a large lead image and a compact editor’s-pick rail. Follow with department navigation, trending/latest shelves and a writer spotlight. Keep line lengths and whitespace editorial rather than dashboard-like.

**Data rules**

- Use `featured` only when the API actually marks a record featured; otherwise label the shelf “Latest” rather than pretending it is curated.
- Trending uses real `opens` or engagement values and displays no counter when none exists.
- Empty feeds show “The next cover is waiting for a writer” with real Read/Publish actions; never invent a cover story.
- Sponsored/attached Editions promotions never appear as editorial magazine cards.

### 5.2 Editorial discovery

**Purpose:** make discovery a focused editorial experience rather than a long chip rail.

Include:

- A prominent search field with submit and clear actions.
- Department and format filters that update the existing feed without a full page reload.
- Trending and latest shelves with real records.
- Result counts only when the API returns a real total.
- Loading, no-results, error and retry states.
- Deep-linkable filter state where practical, so a reader can share or revisit a view.

Search must cover the fields the API actually supports. If writer-aware search is required, add a real backend search contract rather than filtering a small client-side page and calling it global search.

### 5.3 Article reader

**Purpose:** provide a distraction-free, premium reading experience with meaningful engagement.

**Reading layout**

- Department/format eyebrow and clear satire/opinion disclosure where applicable.
- Large editorial headline and real summary.
- Author profile link, publication date and reading time derived from real title/summary/slide text. Reuse the existing reading-time approach rather than inventing a duration.
- Full-width real cover image with a designed fallback.
- Ordered slides: headings, paragraphs, lists, pull quotes, inline media and existing safe action links.
- Reading progress indicator tied to actual document scroll, with a reduced-motion-safe implementation.
- Author card, follow action, comments, report and related stories from the same real department/feed.

**Actions**

- Like/applaud and bookmark use the existing authenticated endpoints and show immediate, accurate state.
- Share supports native sharing where available, copy-link feedback and a real WhatsApp share URL.
- Reading history is recorded only after a successful read and is labelled as device-local unless a server-backed history API is added.
- Focus mode hides nonessential chrome while keeping Save, Share, progress and a visible Exit focus control.
- Related stories exclude the current slug and use real feed results.

**Privacy and SEO**

Retain the existing JSON-LD and metadata behavior. Never expose draft/review/rights fields publicly. Preserve the author/editor private-read exception and the dormant, suspended, closed and `discoverable=false` visibility rules.

### 5.4 Comics and cartoons

**Purpose:** make illustrated storytelling feel creative and immersive without compromising the main magazine’s editorial identity.

- Series covers use illustrated/media-first cards with real titles, creators and episode counts.
- Series pages provide creator profile links, episode/chapter navigation and reading order.
- Episode reading supports previous/next panel controls, keyboard navigation and an optional full-screen panel view with a visible close action.
- Bookmarks/favorites use the existing publication bookmark endpoint; do not add a separate fake series-favorite control.
- Creator profiles link to the real writer portfolio.
- Cartoon and photo/video formats retain their own visual-first presentation and media requirements.
- Missing media, loading failures and empty series have honest fallbacks; no empty panel is presented as finished artwork.

### 5.5 Writers and contributors

**Directory**

- Real creator cards with avatar/image, name, specialty, publication count and follow state.
- Search only over results the API can actually return, or add a server-side creator query.
- Loading, empty and error states; no invented reputation scores.

**Profile**

- Biography, profile image, contributor specialty, published portfolio and follower count.
- Follow/unfollow through the existing endpoint, with owner/editor editing kept separate.
- Reputation is expressed only through real facts such as publications, followers and listed status. Do not invent a numeric score.
- Owner profile uses `/magazine/mine` for private published work and does not expose drafts as public cards.

**Followed writers in the library**

A followed-writers shelf requires an authenticated endpoint backed by `MagazineCreatorFollow`. Add a real endpoint such as `GET /api/magazine/creators/following`; do not approximate it with the public creator directory.

### 5.6 Reader library and My Account

**Saved and favorite comics**

Use `GET /api/magazine/bookmarks` for real saved records. Split saved articles and favorite comics by the returned format while preserving the same records and routes.

**Reading history**

For the first implementation, use a clearly labelled device-local history keyed to the reader’s account/device. Store only successfully opened publication metadata and links. Provide a clear history action and an honest “on this device” label; do not claim account synchronization.

**Personal collections**

If collections are included in the first release, implement them as device-local collections with real saved publication IDs and explicit storage scope. Do not present them as synced across devices without a backend contract.

**My Account**

Use the existing Wasta identity rather than creating another account. Provide real links to:

- `/magazine/publish` for drafts and publishing work.
- `/magazine/saved` for reading library.
- `/you` for the existing account surface.
- `/you/earnings` and the existing trust/rewards surface for real reward information.

Signed-out users see a sign-in action; signed-in users see only their own data.

### 5.7 Publishing studio and editorial feedback

Retain the existing working editor, drafts, uploads, preview, scheduling and review pathways. Improve the studio with:

- A concise submission-guidelines panel covering originality, attribution, image rights, media requirements, review and scheduling.
- A clear status timeline: draft → submitted/in review → approved/published, or rejected/returned with real feedback.
- Private editorial feedback from the existing `editorial_note` field, visible only to the author and authorized editors.
- A contributor work list using real `mine` records and status labels.
- Preview using the same safe content rules as the public reader.

### 5.8 Engagement and rewards

Reader engagement and contributor rewards are different events:

- Likes, bookmarks, comments and reading history are engagement, not points.
- The existing digest story-submission workflow can record points when an editor accepts a submission.
- This implementation defines a separate, editor-authorized backend transaction for accepted editorial/featured magazine contributions. It reuses the existing 50-point honorarium, keeps one idempotent reward row per `Edition`, and projects only active accepted work into the real Wasta earnings total.
- My Account shows those real reward records and totals. Rejection, withdrawal or removal removes the active projection without deleting the historical ledger row; likes, opens, bookmarks and reading history never award points.

## 6. Taxonomy decision required for the full brief

The full requested category set requires a deliberate backend taxonomy extension. The recommended approach is an **additive department migration**, not a content rewrite:

1. Add real department keys for `business`, `culture`, `african_voices`, `technology` and `lifestyle` while retaining the existing six departments.
2. Allow `format=article` to use an explicitly selected editorial department. Keep the existing fixed department mapping for satire, comics, cartoons, opinion and visual formats.
3. If no department is supplied, preserve the current format-to-department default.
4. Do not automatically reclassify existing records. Existing rows, slugs, authors, slides and `department=NULL` legacy records remain unchanged.
5. Update the database check constraint, Pydantic validation, department metadata, feed filters, publishing studio and frontend vocabulary together.
6. Test upgrade and downgrade behavior explicitly. A downgrade must not silently delete or misclassify newly created category rows; either preserve them with an explicit compatibility mapping or refuse the downgrade with a clear migration error.

If taxonomy changes are not approved, Phase 1 may ship with the existing six real departments. The other requested labels must remain out of the UI until real destinations exist. Search shortcuts using tags are not an acceptable substitute for dedicated department pages.

## 7. API and frontend work map

### Reuse existing contracts

- `GET /api/magazine` — feed, filters and pagination.
- `GET /api/magazine/:slug` — public/private-aware detail.
- `GET /api/magazine/mine` — owner publications and private workflow state.
- `GET /api/magazine/bookmarks` — saved reading library.
- Existing reaction, comment, follow, comic, creator, review and media endpoints.
- Existing `readingMinutes` presentation helper where its input shape matches magazine records.

### Add only where the brief requires it

- Authenticated followed-writers endpoint backed by `MagazineCreatorFollow`.
- Server-side creator/category search if client-side search is insufficient.
- Additive taxonomy migration and validation for the full category set.
- Optional server-backed reading history/collections if account sync is later required; device-local storage is the explicit first-release alternative.
- A separately designed rewards integration if magazine acceptance must award points.

### Reusable frontend components

Create or extend magazine-owned components rather than altering global design primitives:

- `EditorialNav` and an enhanced `MagazineMasthead`.
- `CoverStory`, `EditorialStoryCard`, `DepartmentGrid`, `TrendingList` and `WriterSpotlight`.
- `ReaderProgress`, `ReaderActions`, `RelatedStories` and a safe shared publication renderer.
- `ComicPanelReader` with panel navigation and full-screen state.
- `WriterCard`, `LibraryShelf`, `CollectionShelf` and `StudioStatus`.
- Device-local reading-history/collection helpers with explicit storage labels and tests.

## 8. Phased implementation plan

### Phase 1 — Audit and design foundation

- Confirm the shared Editions architecture and visibility guards.
- Add magazine tokens, typography, spacing and reusable components.
- Build the premium homepage and internal navigation using existing departments and real data.
- Add homepage, navigation and empty/loading/error tests.

### Phase 2 — Discovery and article reading

- Implement Discover, filters and real search behavior.
- Enhance the reader with reading time, progress, focus mode, related stories, sharing and history.
- Preserve all privacy, rights and editorial-review behavior.
- Test reader interactions and route transitions.

### Phase 3 — Comics and creative formats

- Build series/chapter navigation and immersive panel reading.
- Preserve ordered episodes, media validation and creator ownership.
- Test keyboard, full-screen, favorite and mobile reading journeys.

### Phase 4 — Library and writer experiences

- Implement saved articles/favorite comics, reading history and clearly scoped collections.
- Add the writers directory and richer profiles.
- Add the authenticated followed-writers endpoint if followed writers are included.
- Test owner/private profiles and signed-out states.

### Phase 5 — Publishing studio and rewards integration

- Add submission guidance, status timeline and private editorial feedback.
- Reuse the existing uploader, preview and review workflows.
- Resolve the taxonomy migration and any rewards contract before exposing those features.
- Test accepted-contribution behavior only against real backend semantics.

### Phase 6 — Responsive, accessibility, SEO and release validation

- Test 360px, 390px, tablet and desktop layouts.
- Verify keyboard navigation, focus management, contrast, reduced motion and screen-reader labels.
- Verify metadata/JSON-LD, image loading and performance.
- Run focused and full backend/frontend suites, production build, migration checks where applicable and browser E2E on a disposable database.

## 9. Acceptance criteria

1. Every navigation item and action has a real destination or explicitly labelled local behavior; no dead controls.
2. No second article/content table is introduced and legacy Editions behavior remains intact.
3. Public reading, author/editor private reads, dormancy, suspension, closure, `discoverable=false` and `hide_links` rules remain enforced server-side.
4. Rights confirmation, pending permission, media requirements, scheduling and editorial review cannot be bypassed by the redesigned UI.
5. Comics retain ordered panels and creator/series permissions.
6. Saved work, profiles, drafts and account data use real APIs and the correct signed-in identity.
7. No invented articles, creators, engagement counts, reputation scores or rewards appear.
8. Loading, empty, success and error states are present for every asynchronous shelf and form.
9. Mobile, tablet and desktop layouts are usable without horizontal overflow; controls meet touch and keyboard requirements.
10. Backend/frontend tests, production build, migration validation where applicable and browser E2E pass before release.

## 10. Explicit non-goals for this specification

- No separate magazine account system.
- No redesign of the frozen desktop shell or global Wasta navigation.
- No automatic reclassification of existing content.
- No fake category pages, points counters, reputation scores or nonfunctional social controls.
- No rewards award for likes, opens, bookmarks or reading time.
