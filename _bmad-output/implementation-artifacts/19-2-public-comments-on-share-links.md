---
baseline_commit: 2406205362cedb7637f08b991e3aae294457cce8
---

# Story 19.2: Public Comments on Share Links

Status: done

<!-- Ultimate context engine analysis completed - comprehensive developer guide created -->

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a visitor with the public share link,
I want to read the public comments on an entry,
so that I see the conversation even without an account.

**FRs covered:** FR47 (share-link half; the authenticated half shipped in 19.1). **NFR:** "Comment text is stored and rendered as plain text; no HTML is interpreted." (PRD → Security).
**Origin:** Tommy with John (PM), 2026-12-22. See [sprint-change-proposal-2026-12-22.md](../planning-artifacts/sprint-change-proposal-2026-12-22.md), decision 3 ("public comments are visible to everyone who can see the entry, including anonymous visitors via the share link").
**Epic:** 19, Reader Comments and Self-Registration. Part of Release 1 (19.1–19.4). Self-registration (19.5) does **not** exist yet, so the join prompt offers sign-in only.

## Acceptance Criteria

1. **Read-only public comments.** **Given** I open `/trips/share/[token]/entries/[entryId]` with a valid link, **then** below the location section and above the previous/next navigation I see a "Comments" section with the entry's **public** comments (and public replies under them) in time order, each with the author's display name (or `comments.authorFallback` for the env creator) and date and time. Private comments, and replies under a private comment, never appear. Without any public comment the section shows `comments.empty`. There is no comment form on the share page.
2. **Invitation to join (not signed in).** **Given** I am not signed in, **then** instead of a form the section shows "Sign in to comment." with a "Sign in" link to `/sign-in?callbackUrl=<this share entry page>`. (When 19.5 ships it becomes "Sign in or create an account to comment" with a "Create account" link; do not build that now.)
3. **Signed-in visitors.** **Given** I am signed in and can view the trip (owner, administrator or invited), **then** instead of the sign-in prompt I see a link "Open in TravelBlogs to comment" to `/entries/[entryId]`. **Given** I am signed in but cannot view the trip (or my account is inactive), **then** I see neither prompt nor link (19.5 AC 4 adds "Join this trip" here). The comment list itself is the same public-only list for everyone on the share page, including the owner, so the share page always shows what the public sees.
4. **Share API.** `GET /api/trips/share/[token]/entries/[entryId]/comments` returns `{ data: { comments: CommentDto[] }, error: null }` with status 200 and `Cache-Control: no-store`. Unknown, revoked or regenerated token, unknown entry, or an entry of another trip → `404 NOT_FOUND` ("Share link not found.") with no comments. No session is needed or read.
5. **No author email leaks.** Payloads carry the author's id and display name only (the 19.1 `commentSelect`/`serializeComment`), never an email address.
6. **Link revoked while open.** The section is inside the existing `SharedTripGuard`; when the guard detects a revoked link, the comments disappear with the rest of the page (no extra work, but do not render the section outside the guard).
7. **Bilingual.** Every new UI string exists in English and German in the existing `comments` block of `src/utils/i18n.ts`; German addresses the reader with "du".

**Out of scope (later stories, do not build now):**
- Writing, replying to or deleting comments on the share page (never: the share page stays read-only; 19.3 adds replies/deletion in the app).
- "Create account" and "Join this trip" (19.5).
- Mails (19.4), admin marker and privacy text (19.6).
- Including comments in the share entry payload, the OG image or the metadata.

## Tasks / Subtasks

- [x] **Task 1: Public-comment helper** (AC: 1, 5) — `src/utils/comments.ts`
  - [x] Add `buildPublicCommentsWhere(entryId): Prisma.CommentWhereInput` → `{ entryId, visibility: "public", OR: [{ parentId: null }, { parent: { visibility: "public" } }] }`. The `parent` condition is defensive: 19.3 makes replies inherit the parent's visibility, but a public reply under a private comment must never leak through the share page even if data is ever inconsistent.
  - [x] Reuse `commentSelect` and `serializeComment` unchanged. Do not add new select fields.
- [x] **Task 2: Share comments route** (AC: 4, 5) — new `src/app/api/trips/share/[token]/entries/[entryId]/comments/route.ts`
  - [x] Mirror `src/app/api/trips/share/[token]/entries/[entryId]/route.ts`: `runtime = "nodejs"`, `dynamic = "force-dynamic"`, `noStore()`, the same `cacheHeaders` (`Cache-Control: no-store`) on **every** response including errors, the same `jsonError`, `params` as `Promise<…> | {…}` and always `await params`.
  - [x] Order: empty token/entryId → 404; `prisma.tripShareLink.findUnique({ where: { token }, select: { tripId: true } })` → 404; `prisma.entry.findUnique({ where: { id: entryId }, select: { id: true, tripId: true, trip: { select: { ownerId: true } } } })` and `entry.tripId !== shareLink.tripId` → 404. All 404s use `"Share link not found."` exactly like the entry route, so the route cannot be used to probe entry ids.
  - [x] `findMany({ where: buildPublicCommentsWhere(entry.id), orderBy: { createdAt: "asc" }, select: commentSelect })`, map with `serializeComment(c, entry.trip.ownerId)`.
  - [x] `catch` → `500 INTERNAL_SERVER_ERROR` "Unable to load comments." with `console.error("Failed to load shared comments", error)`.
  - [x] Do **not** call `getToken`; the response must not depend on who asks.
  - [x] No proxy change: `isProtectedPath` returns false for every `/api/*` path, and the page path `/trips/share/{token}/entries/{entryId}` is already allowlisted (5 segments). Verify, do not edit `src/proxy.ts`.
- [x] **Task 3: Extract the presentational list** (AC: 1) — `src/components/entries/`
  - [x] Move the list rendering out of `entry-comments.tsx` into a new `comment-list.tsx` (`"use client"`, because it uses `useTranslation`): props `{ comments: EntryComment[] }`; renders the `<ul aria-label={t("comments.title")}>` with top-level comments, replies indented (`ml-6 border-l-2 …`), author name / fallback, `formatDateTime`, private badge, and the text in `<p className="whitespace-pre-line break-words …">`. Move the `EntryComment` type there and export it.
  - [x] `EntryComments` uses `<CommentList comments={comments} />`; markup and behavior stay identical, the 19.1 component tests must pass unchanged.
  - [x] Plain text only: React children, never `dangerouslySetInnerHTML`, never linkify (same rule as 19.1).
- [x] **Task 4: `SharedEntryComments` component** (AC: 1–3, 6, 7) — new `src/components/entries/shared-entry-comments.tsx`, `"use client"`
  - [x] Props: `{ token: string; entryId: string; viewer: "anonymous" | "member" | "signedIn" }`.
  - [x] Loads `GET /api/trips/share/${token}/entries/${entryId}/comments` with `cache: "no-store"` on mount (same cancel pattern as `EntryComments`). States: loading (`comments.loading`), error (`comments.loadError`), empty (`comments.empty`), list (`CommentList`).
  - [x] Same section frame as `EntryComments` (`rounded-2xl border border-black/10 bg-white p-6 shadow-sm`, `h2` label style, `aria-labelledby`).
  - [x] Below the list:
    - `anonymous`: `<p>{t("comments.shareSignInPrompt")}</p>` and a `next/link` to `` `/sign-in?callbackUrl=${encodeURIComponent(`/trips/share/${token}/entries/${entryId}`)}` `` labeled `comments.shareSignIn`, styled like the 19.1 submit button. The sign-in page accepts only relative targets (`toRelative`), so the share path round-trips; after sign-in the visitor lands back here and, if they may view the trip, sees the AC 3 link.
    - `member`: `next/link` to `/entries/${entryId}` labeled `comments.shareOpenInApp`.
    - `signedIn`: nothing.
  - [x] The prompt/link is shown even while the list is loading or failed to load (it does not depend on the list).
- [x] **Task 5: Show it on the share entry page** (AC: 1–3, 6)
  - [x] `src/components/entries/entry-reader.tsx`: render `commentsSlot` on both views (`{commentsSlot ?? null}`), and update the prop comment. Nothing else in `EntryReader` changes.
  - [x] `src/app/trips/share/[token]/entries/[entryId]/page.tsx`: determine `viewer` server-side, then pass `commentsSlot={<SharedEntryComments token={token} entryId={entryId} viewer={viewer} />}` to the existing `EntryReader` (inside `SharedTripGuard`, as today).
    - `const session = await getServerSession(authOptions)` (import `authOptions` from `src/utils/auth-options`, as `src/app/trips/page.tsx` does). No `session?.user?.id` → `"anonymous"`.
    - Otherwise `"member"` when `await ensureActiveAccount(userId)` **and** (`trip.ownerId === userId` **or** `await hasTripAccess(data.tripId, userId)`), with `trip` from `prisma.trip.findUnique({ where: { id: data.tripId }, select: { ownerId: true } })`; else `"signedIn"`. This is the same decision `/api/entries/[id]/comments` makes (19.1 review: decide from the database, not the JWT role). Put it in a small helper, e.g. `getShareViewerState(tripId, userId)` in `src/utils/comments.ts`, so it is testable.
    - Wrap the session/access lookup in `try/catch`; on error use `"signedIn"` (no prompt) and keep rendering the page. The share page must never fail because of the comment section.
  - [x] The page is already `force-dynamic` + `noStore()`; reading the session makes it per-user, which is fine for a dynamic page. Do not add any caching.
  - [x] Read `node_modules/next/dist/docs/` for App Router changes before touching the page (AGENTS.md).
- [x] **Task 6: i18n** (AC: 7) — `comments` block, both `en` and `de`
  - [x] `shareSignInPrompt`: "Sign in to comment." / "Melde dich an, um zu kommentieren."
  - [x] `shareSignIn`: "Sign in" / "Anmelden"
  - [x] `shareOpenInApp`: "Open in TravelBlogs to comment" / "In TravelBlogs öffnen und kommentieren"
  - [x] The i18n test from 19.1 (`tests/utils/i18n.test.ts`) asserts the `comments` key set in both languages: extend its expected key list.
- [x] **Task 7: Tests** (AC: all) — central `tests/` only
  - [x] `tests/api/trips/share-entry-comments.test.ts`, own DB `file:./prisma/test-share-entry-comments.db`, set up like `tests/api/trips/share-trip-entry.test.ts` (`prisma migrate deploy`, `PrismaBetterSqlite3`, dynamic route import). `beforeEach`: delete `comment`, then the existing order (`entryMedia`, `entry`, `tripShareLink`, `trip`), then `user`.
    - Public comment, private comment, public reply under the public comment, and a public reply under the private comment (insert directly with `parentId`): only the public comment and its reply are returned, in time order.
    - Raw JSON contains no `email` (`expect(JSON.stringify(body)).not.toContain("email")`); env-creator author → `name: null`.
    - Unknown token, deleted share link (revoke), old token after regenerating (update the row's token), unknown entry, entry of another trip → 404 `NOT_FOUND`, `data: null`.
    - `Cache-Control` is `no-store` on 200 and 404.
    - No `getToken` mock is needed; assert the result is identical with no cookies at all.
  - [x] `tests/components/entries/shared-entry-comments.test.tsx` (jsdom, `LocaleProvider`, fetch stub like `tests/components/entries/entry-comments.test.tsx`): list of public comments with fallback name; `<b>x</b>` rendered literally; empty state; load error; `anonymous` shows prompt and the sign-in link with the encoded share callbackUrl; `member` shows the link to `/entries/<id>` and no prompt; `signedIn` shows neither; no `<form>`/`<textarea>` in any case.
  - [x] `tests/components/entries/entry-comments.test.tsx` stays green unchanged (proves the `CommentList` extraction).
  - [x] `tests/components/entry-reader.test.tsx`: change "never renders the comments slot on the shared view" to "renders the comments slot on the shared view".
  - [x] `tests/components/shared-entry-page.test.tsx`: the page now calls `getServerSession` and Prisma. Mock `next-auth` (`getServerSession` → `null` by default), `../../src/utils/auth-options`, and the access helper; mock `SharedEntryComments` to a stub that prints its props. Add: anonymous → `viewer="anonymous"`; session with access → `"member"`; session without access → `"signedIn"`; session lookup throws → page still renders with `"signedIn"`.
  - [x] Unit test for `getShareViewerState` (or cover it in the API-style DB test): owner, administrator, invited viewer, inactive account, uninvited user, unknown user id.
  - [x] Run from `travelblogs/`: `TZ=Europe/Berlin npm test`, `npm run lint`, `npx tsc --noEmit`, `npm run build` (the build must list `ƒ /api/trips/share/[token]/entries/[entryId]/comments`).

### Review Findings

- [x] [Review][Patch] Defensive public filter checks only the direct parent: a public reply under a public reply under a private comment would pass and reach the public JSON (only reachable with inconsistent data; 19.1 refuses `parentId`, 19.3 enforces one level). Require the parent to be a public top-level comment [travelblogs/src/utils/comments.ts:215]
- [x] [Review][Patch] The "answers the same with or without cookies" test proves nothing: a cookie header on the Request does not reach `getToken`/`getServerSession`. Mock both and assert they are never called [travelblogs/tests/api/trips/share-entry-comments.test.ts:214]
- [x] [Review][Patch] Page test "still renders the page when the session lookup fails" asserts a heading "Comments" that is the stubbed entry title, not the comment section; rename the stub title and assert on the section stub [travelblogs/tests/components/shared-entry-page.test.tsx]
- [x] [Review][Patch] Task 5 asks to read `node_modules/next/dist/docs/` before touching the page; this was not done (the change uses no new Next API, but the task is marked done) — read the relevant App Router guide and confirm [travelblogs/src/app/trips/share/[token]/entries/[entryId]/page.tsx]
- [x] [Review][Defer] Trip-view access rule (active + owner-with-account or `hasTripAccess`) exists twice: in `authorize` of `/api/entries/[id]/comments` and in `getShareViewerState`; extract one shared helper so they cannot drift [travelblogs/src/utils/comments.ts:236] — deferred, pre-existing (19.1 route); natural to do in 19.3, which touches both

## Dev Notes

### What exists and is reused (read these first)

| File | Today | This story |
|---|---|---|
| `src/app/api/trips/share/[token]/entries/[entryId]/route.ts` | Public share entry API: token → link → entry of that trip, else 404 "Share link not found."; `Cache-Control: no-store` on every response | Copy its guard and headers into the sibling `comments/route.ts`; do not change it |
| `src/app/trips/share/[token]/entries/[entryId]/page.tsx` | Server page: loads the share entry API, renders `EntryReader isSharedView` inside `SharedTripGuard` + `ViewBeacon` | Add the session/access lookup and `commentsSlot` |
| `src/components/entries/entry-reader.tsx` | `commentsSlot` rendered only when `!isSharedView` (line ~497) | Render it on both views |
| `src/components/entries/entry-comments.tsx` | 19.1 client component: load, list, form | Extract the list into `comment-list.tsx`; behavior unchanged |
| `src/utils/comments.ts` | `CommentDto`, `canSeePrivateComments`, `buildVisibleCommentsWhere`, `commentSelect` (no email), `serializeComment` (creator name → `null`) | Add `buildPublicCommentsWhere` and the viewer-state helper |
| `src/utils/trip-access.ts` | `hasTripAccess` reloads the user from the DB (admin, owning creator, invited; inactive → false) | Reuse; no new role logic |
| `src/utils/roles.ts` | `ensureActiveAccount` | Reuse |
| `src/components/trips/shared-trip-guard.tsx` | Polls `/api/trips/share/[token]` every 10 s; on 404 replaces children with "no longer valid" | Unchanged; the comments live inside it |
| `src/app/sign-in/page.tsx` | `callbackUrl` passed through `toRelative`; `/sign-in` targets become `/trips` | Unchanged; the share path is a valid relative target |
| `src/proxy.ts` | `/api/*` never protected; `/trips/share/{token}/entries/{entryId}` allowlisted | Unchanged (verified) |

### Revoke and regenerate
Revoking deletes the `TripShareLink` row; regenerating replaces its `token` (see `src/app/api/trips/[id]/share-link/route.ts`). Both make the old token unknown, so the token lookup alone gives AC 4's 404. No extra state is needed.

### Why a sibling route, not more fields in the share entry payload
The share entry API is also called by `generateMetadata` and the OG image path; comments there would be wasted queries and would widen a payload many tests snapshot. A separate route keeps `EntryApiData`/`mapEntryToReader` unchanged and lets the client component load comments the same way the 19.1 component does.

### Why the share page always shows the public list, even to the owner
The share page is the public face of the trip. Tommy uses it to check what readers see; showing private comments there (because he happens to be signed in) would make that check lie. Signed-in members get a link to the app page, where 19.1 already shows everything they may see and the form.

### Who is "member" on the share page
Exactly the people `/api/entries/[id]/comments` lets in: active account and (trip owner or `hasTripAccess`). `hasTripAccess` covers administrators and invited viewers/contributors from the database, so a stale JWT role does not grant the link (19.1 review lesson). The env creator (`"creator"`) is active by definition and passes when it owns the trip.

### Security
- The route never reads the session; its answer is the same for everyone, so `no-store` plus the token is the only gate, as for the entry route.
- Never `select` an email; reuse `commentSelect`. Tests assert the raw JSON.
- Filter on the server (`visibility: "public"` and public parent); never fetch all and filter in the client.
- Plain text rendering only.

### Project Structure Notes
- New: `src/app/api/trips/share/[token]/entries/[entryId]/comments/route.ts`, `src/components/entries/comment-list.tsx`, `src/components/entries/shared-entry-comments.tsx`, `tests/api/trips/share-entry-comments.test.ts`, `tests/components/entries/shared-entry-comments.test.tsx`.
- Changed: `src/utils/comments.ts`, `src/components/entries/entry-comments.tsx` (list extracted), `src/components/entries/entry-reader.tsx`, `src/app/trips/share/[token]/entries/[entryId]/page.tsx`, `src/utils/i18n.ts`, `tests/components/entry-reader.test.tsx`, `tests/components/shared-entry-page.test.tsx`, `tests/utils/i18n.test.ts`.
- No Prisma migration. No proxy change. Helpers in `src/utils/`, not `lib/`. Relative imports as in the neighbouring files.

### References
- [Source: _bmad-output/planning-artifacts/epics.md#Story 19.2: Public Comments on Share Links]
- [Source: _bmad-output/planning-artifacts/prd.md#Reader Comments & Self-Registration (Extension)] FR47
- [Source: _bmad-output/planning-artifacts/sprint-change-proposal-2026-12-22.md] decision 3, D-G
- [Source: _bmad-output/implementation-artifacts/19-1-comment-on-entries.md] response shape, review findings
- [Source: _bmad-output/project-context.md] response wrapper, tests in `tests/`, EN+DE
- [Source: travelblogs/src/app/api/trips/share/[token]/entries/[entryId]/route.ts] guard order, cache headers
- [Source: travelblogs/src/utils/comments.ts], [Source: travelblogs/src/utils/trip-access.ts]

### Previous story intelligence (19.1)
- Response shape `CommentDto` (`id, entryId, parentId, visibility, text, createdAt, author { id, name, isTripOwner }`) is fixed; reuse it.
- Access is decided from the database, never from the JWT role; the trip owner check sits next to `hasTripAccess`.
- Run the full suite with `TZ=Europe/Berlin`: 5 date-formatting tests fail in other time zones (pre-existing, in `deferred-work.md`). `npm run lint` has 2 pre-existing errors in untouched files (`trips-restore-dashboard.tsx`, `zip-stream.d.ts`); the changed files must add none.
- `author.isTripOwner` is not displayed yet; 19.3 adds the "author side" marker. Do not add it here (the extracted `CommentList` is where 19.3 will add it, for both pages).
- Local `prisma/dev.db` must be migrated (`npx prisma migrate deploy`) for the 19.1 `Comment` table before `npm run dev`. This story has no migration of its own.
- Release 1 is 19.1–19.4; Tommy deploys only when the release is complete. Commit to `main` when the story is done.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- `npx vitest run tests/api/trips/share-entry-comments.test.ts` → red (route missing) → 15/15 green.
- `tests/components/entries/entry-comments.test.tsx` 12/12 green unchanged after extracting `CommentList`.
- `tests/components/entries/shared-entry-comments.test.tsx` 9/9 green.
- Full suite `TZ=Europe/Berlin npm test`: 140 files, 1402 passed, 1 skipped. Without the TZ the known date-formatting tests fail (pre-existing, deferred-work.md).
- `npx tsc --noEmit` clean. `npm run build` succeeds and lists `ƒ /api/trips/share/[token]/entries/[entryId]/comments`. `npm audit`: 0 vulnerabilities.
- `npm run lint`: the 2 pre-existing errors in untouched files only; the changed files have no errors and no new warnings (the 4 warnings in `entry-reader.test.tsx` are on untouched lines).

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created.
- `src/utils/comments.ts`: `buildPublicCommentsWhere` (public, and replies only under a public parent) and `getShareViewerState(tripId, userId)` → `"member" | "signedIn"`, decided from the database: active account and (existing owner or `hasTripAccess`). `ensureActiveAccount` is true for unknown ids, so the owner branch also checks that the account exists.
- New public route `GET /api/trips/share/[token]/entries/[entryId]/comments`: same gate, 404 text and `no-store` headers as the share entry route, never reads the session; reuses `commentSelect`/`serializeComment` (no email, env creator name `null`).
- `CommentList` extracted from `EntryComments` into `comment-list.tsx` (also exports the `EntryComment` type); markup unchanged.
- `SharedEntryComments`: read-only list from the share API; `anonymous` → "Sign in to comment." + sign-in link with the share page as `callbackUrl`; `member` → link to `/entries/[id]`; `signedIn` → nothing. Never a form.
- `EntryReader` now renders `commentsSlot` on both views. The share entry page resolves the viewer via `getServerSession` + `getShareViewerState` inside a try/catch (failure → `"signedIn"`, page still renders) and passes the section inside `SharedTripGuard`.
- No proxy change (verified: `/api/*` is never protected, the page path is already allowlisted) and no migration.
- Review: read `node_modules/next/dist/docs` (unstable_noStore, connection, caching-without-cache-components) after the fact; no change needed.
- i18n: `comments.shareSignInPrompt`, `comments.shareSignIn`, `comments.shareOpenInApp` in EN and DE.

### File List

- travelblogs/src/utils/comments.ts (modified)
- travelblogs/src/app/api/trips/share/[token]/entries/[entryId]/comments/route.ts (new)
- travelblogs/src/components/entries/comment-list.tsx (new)
- travelblogs/src/components/entries/entry-comments.tsx (modified: list extracted)
- travelblogs/src/components/entries/shared-entry-comments.tsx (new)
- travelblogs/src/components/entries/entry-reader.tsx (modified: `commentsSlot` on both views)
- travelblogs/src/app/trips/share/[token]/entries/[entryId]/page.tsx (modified)
- travelblogs/src/utils/i18n.ts (modified)
- travelblogs/tests/api/trips/share-entry-comments.test.ts (new)
- travelblogs/tests/components/entries/shared-entry-comments.test.tsx (new)
- travelblogs/tests/components/shared-entry-page.test.tsx (modified)
- travelblogs/tests/components/entry-reader.test.tsx (modified)
- travelblogs/tests/utils/i18n.test.ts (modified)
- _bmad-output/implementation-artifacts/sprint-status.yaml (modified)

## Change Log

- 2026-12-22: Code review (3 layers): 4 patches applied, 1 deferred (deferred-work.md), 17 dismissed. Public filter now requires a public top-level parent (deeper replies hidden); the "no session" test mocks `getToken`/`getServerSession` and asserts they are never called (verified red with a probe); the page fallback test asserts on the entry title and the logged error; Next docs read for the page change: `cacheComponents` is off, so `force-dynamic` + `noStore()` stay valid (legacy, `connection()` is the newer API). Tests: full suite green with TZ=Europe/Berlin (1403 passed); tsc, build and audit clean.
- 2026-12-22: Story 19.2 implemented: public share comments API, read-only comment section on the share entry page with sign-in prompt / open-in-app link, `CommentList` extracted, EN/DE strings, tests.
