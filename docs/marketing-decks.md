# Marketing decks on Home

**Home → Marketing decks** sits just below Quick actions. Swipe the covers, drag with a mouse, or use the desktop arrows. With a keyboard, focus the rail and use ←/→ to scroll, or Tab to a cover and press Enter. **Articles**, **Specs** and **Features** filter this shelf only.

A cover opens a bottom sheet on phones and a dialog on larger screens. Swipe the slide, use its Previous/Next buttons, or press ←/→. The slide text and speaker notes are also typeset below the preview. **Download PowerPoint** saves the editable `.pptx`; Escape or Close returns to the shelf. Browsing the shelf does not download the presentations.

## Add a personal deck

1. Choose **Add deck** and select an unencrypted `.pptx` (1–60 slides, up to 20 MB).
2. Check the title and choose a topic. Wasta reads the slide text and speaker notes in presentation order; this is not a full Office renderer.
3. For diagrams, photos, or exact slide layouts, export **all slides** as PNG or JPEG in PowerPoint. Under **Match the slide layout**, select those images together (30 MB total). Name them in slide order, e.g. `Slide1.png`, `Slide2.png`, `Slide10.png`. Without images the reader uses a text preview. Animations, video and linked content are not played.
4. Select **Add to shelf**. The copy appears first. Reopen it to download the **unchanged original** or choose **Remove from this device**. Removal does not change the source file.

Personal decks use account-scoped IndexedDB on this browser. They survive a reload, but are **not uploaded, synced, or published to other members**. Clearing site data removes them. Keep the master file elsewhere. If local storage is blocked the bundled editions still work.

## Add an edition for everyone

The shared editions are release assets, **publicly downloadable by URL**, not private attachments. Only include approved content and images you can redistribute. The six starting editions are original examples, two per topic; the product specifications and referral terms are illustrative, not listings. The fabric and technician photographs are from the app’s [credited photo library](../frontend/public/photos/kenya/CREDITS.md).

1. Edit the `.pptx` in PowerPoint (or another compatible editor). Use real slide text and native speaker notes. Export a wide preview of each slide, then compress to WebP, retaining the whole slide.
2. Add `deck.pptx` and the ordered `slide-1.webp`, `slide-2.webp`, … under `frontend/public/marketing-decks/<unique-slug>/`.
3. Append an entry to [`frontend/src/content/marketingDecks.json`](../frontend/src/content/marketingDecks.json), following the existing entries. Set `id` to the folder slug, `category` to `article`, `spec`, or `feature`, and provide the title, summary and ordered slides (`image`, `title`, `text`, `note`). The first slide is the cover. Keep the accessible text and notes in sync with the actual presentation.
4. From `frontend/`, run `npx vitest run src/test/marketingDeckFiles.test.js src/test/marketingDeckShelf.test.jsx` and `npm run build`. Ship through the normal frontend release. No schema migration, media host or third-party Office viewer is required.
