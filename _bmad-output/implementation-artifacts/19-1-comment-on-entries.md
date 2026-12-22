---
baseline_commit: 50d1f6831147281c401407cf985d312403d53f8d
---

# Story 19.1: Comment on Entries

Status: done

<!-- Ultimate context engine analysis completed - comprehensive developer guide created -->

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a signed-in reader with access to a trip,
I want to leave a comment on an entry and choose who can see it,
so that I can give the author tips or ask a question where it belongs.

**FRs covered:** FR45, FR46, FR47 (authenticated half; the share-link half is Story 19.2). **NFR:** "Comment text is stored and rendered as plain text; no HTML is interpreted." (PRD → Security).
**Origin:** Tommy with John (PM), 2026-12-22. See [sprint-change-proposal-2026-12-22.md](../planning-artifacts/sprint-change-proposal-2026-12-22.md), decisions 1–3 and D-A, D-C, D-D.
**Epic:** 19, Reader Comments and Self-Registration. This is the foundation story: it adds the data model that 19.2–19.6 build on.

## Acceptance Criteria

1. **Write a comment.** **Given** I am signed in, my account is active and I can view the trip (`hasTripAccess`), **when** I open `/entries/[id]`, **then** below the entry text, gallery and location, and above the previous/next navigation, I see a "Comments" section. It lists the comments I may see and has a form with a text field and a visibility choice: "Only the authors" / "Everyone". The default is "Everyone". **When** I submit, **then** the comment appears in the list with my name, the date and time and (if private) a "private" marker, without a page reload, and the form is cleared.
2. **Visibility.** A **private** comment is visible only to its writer, the trip owner, the trip's contributors and administrators. A **public** comment is visible to everyone who can see the entry. The server filters; the client never receives a comment it may not see.
3. **Validation.** Text is trimmed. Empty text, or more than 2000 characters after trimming, is rejected with `400 VALIDATION_ERROR` and a translated message in the form. `visibility` must be `private` or `public`. Text is stored as typed and shown as plain text: line breaks are kept (`whitespace-pre-line`), HTML is shown literally, and URLs are not turned into links.
4. **Access enforced.** `GET` and `POST /api/entries/[id]/comments` return `401 UNAUTHORIZED` without a session, `403 FORBIDDEN` for an inactive account, `404 NOT_FOUND` for an unknown entry, and `403 FORBIDDEN` when the user cannot view the trip. These are the same codes `GET /api/entries/[id]` uses today; private comments never appear in any error response.
5. **Cascades.** Deleting an entry or a trip deletes its comments. Deleting a user deletes the comments they wrote (the schema cascade 19.6 relies on).
6. **No author email leaks.** Comment payloads carry the author's id and display name only, never an email address.
7. **Bilingual.** Every new UI string exists in English and German under a new `comments` block in `src/utils/i18n.ts`, and the readers are addressed with "du" in German.

**Out of scope (later stories, do not build now):**
- Comments on the share-link page (19.2). `isSharedView` pages render **no** comment section in this story.
- Replies and the `parentId` input; deleting comments (19.3). The column exists now, but the API does not accept `parentId` yet.
- Mails (19.4), self-registration (19.5), admin list marker and privacy text (19.6).
- Editing comments (decision D-C). Pagination: not needed at this scale.

## Tasks / Subtasks

- [x] **Task 1: Prisma model and migration** (AC: 2, 5)
  - [x] Add to `prisma/schema.prisma`:
    ```prisma
    enum CommentVisibility {
      private
      public
    }

    model Comment {
      id         String            @id @default(cuid())
      entryId    String
      authorId   String
      parentId   String?
      visibility CommentVisibility
      text       String
      createdAt  DateTime          @default(now())

      entry   Entry     @relation(fields: [entryId], references: [id], onDelete: Cascade)
      author  User      @relation(fields: [authorId], references: [id], onDelete: Cascade)
      parent  Comment?  @relation("CommentReplies", fields: [parentId], references: [id], onDelete: Cascade)
      replies Comment[] @relation("CommentReplies")

      @@index([entryId, createdAt])
      @@index([authorId])
    }
    ```
    Add `comments Comment[]` to `User` and to `Entry`. The model name is singular (project rule).
  - [x] `npx prisma migrate dev --name add_comment` creates `prisma/migrations/<timestamp>_add_comment/`. Commit the migration. Prod needs `prisma migrate deploy` (deploy script does it, see README).
  - [x] Check that SQLite enforces the cascades: the existing migrations already rely on `onDelete: Cascade` (e.g. `TripAccess`), so foreign keys are on. Prove it in a test (Task 5), do not assume.
- [x] **Task 2: Make sure the env creator has a `User` row** (AC: 1, 5)
  - [x] Move `ensureDefaultCreator` (and the `readCreatorConfig` it uses) from `src/app/api/users/route.ts` to a new `src/utils/default-creator.ts`, unchanged, and import it back in the users route. Behavior there stays identical.
  - [x] The comments `POST` calls `ensureDefaultCreator()` when `user.id === "creator"` before creating the comment. Reason: `Comment.authorId` is a foreign key, and the env creator (`token.sub === "creator"`) only gets its row lazily. In Tommy's data the trips belong to his real administrator account, so this is an edge case, but it must not crash.
- [x] **Task 3: Comment access helper `src/utils/comments.ts`** (new) (AC: 2, 3, 6)
  - [x] `commentTextMaxLength = 2000`.
  - [x] `canSeePrivateComments(tripId, userId)`: `return canContributeToTrip(tripId, userId)` from `src/utils/trip-access.ts`. That already returns true for administrators, the owning creator and contributors with an active account, which is exactly decision D-A minus "the writer". Do not duplicate the role logic.
  - [x] `buildVisibleCommentsWhere(entryId, userId, privileged)`: privileged → `{ entryId }`; otherwise `{ entryId, OR: [{ visibility: "public" }, { authorId: userId }] }`.
  - [x] `serializeComment(comment, tripOwnerId)` → `{ id, entryId, parentId, visibility, text, createdAt: ISO string, author: { id, name, isTripOwner } }`. Use `name: null` when `author.id === "creator"`; the UI then shows `comments.authorFallback`. The row's name is "Default creator", which must not be shown to readers. Never select `email`.
- [x] **Task 4: Route `src/app/api/entries/[id]/comments/route.ts`** (new) (AC: 1–4, 6)
  - [x] `export const runtime = "nodejs"`. Copy `jsonError` and `getUser` from `src/app/api/entries/[id]/route.ts`. `params` is `Promise<{ id: string }> | { id: string }`; always `await params`.
  - [x] Shared guard, in this order: `getUser` → 401; `ensureActiveAccount` → 403; `prisma.entry.findUnique({ where: { id }, select: { id: true, tripId: true, trip: { select: { ownerId: true } } } })` → 404; `user.role === "administrator" || trip.ownerId === user.id || await hasTripAccess(tripId, user.id)` → else 403. This mirrors `GET /api/entries/[id]`.
  - [x] `GET`: `privileged = await canSeePrivateComments(...)`; `findMany` with `buildVisibleCommentsWhere`, `orderBy: { createdAt: "asc" }`, `select` the author `id` and `name` only. Respond `{ data: { comments: [...] }, error: null }`, status 200. Return replies too (flat list with `parentId`). There are none yet, but 19.3 then needs no API change for reading.
  - [x] `POST`: parse JSON (invalid JSON → `400 INVALID_JSON`, as other routes do). Zod schema `z.object({ text: z.string().trim().min(1).max(commentTextMaxLength), visibility: z.enum(["private", "public"]) }).strict()`. `.strict()` makes a `parentId` sent now a `400 VALIDATION_ERROR`; 19.3 lifts that. Respond `201` with `{ data: { comment }, error: null }`.
  - [x] Error messages are English API strings (as everywhere); the UI maps them to translated texts by field and code, not by message.
- [x] **Task 5: UI `src/components/entries/entry-comments.tsx`** (new, `"use client"`) (AC: 1, 3, 7)
  - [x] Props: `{ entryId: string; currentUserId: string }`. Loads `GET /api/entries/${entryId}/comments` on mount; shows a loading line, then the list or `comments.empty`.
  - [x] List: top-level comments in time order. Each shows author name (or `comments.authorFallback`), `formatDateTime(new Date(createdAt))` from `useTranslation`, a "private" badge for private comments, and the text in a `<p className="whitespace-pre-line break-words">`. Render text as a React child only; **never** `dangerouslySetInnerHTML`. If `parentId` is set, indent under its parent (prepares 19.3; it costs one `filter`).
  - [x] Form: `<textarea maxLength={2000}>` with a live counter, radio group "Everyone" (default) / "Only the authors" with a one-line hint each, and a submit button that is disabled while sending or when the trimmed text is empty. On `201`, append the returned comment and reset the form. On an error, show `comments.errorTooLong`, `comments.errorEmpty` or `comments.errorGeneric`, and keep the text.
  - [x] Styling follows the location section in `entry-reader.tsx` (`rounded-2xl border border-black/10 bg-white p-6 shadow-sm`, label `text-xs uppercase tracking-[0.2em] text-[#6B635B]`, accent `#1F6F78`).
- [x] **Task 6: Wire it into the entry page** (AC: 1)
  - [x] `EntryReader` gets an optional prop `commentsSlot?: React.ReactNode`, rendered between the location section and `<nav>`. Do **not** render comments when `isSharedView` (19.2 does the share page).
  - [x] `src/app/entries/[id]/page.tsx`: get the session server-side (`getServerSession(authOptions)`, check how other server pages do it first) and pass `<EntryComments entryId={data.id} currentUserId={session.user.id} />` as `commentsSlot`. The page is already reachable only with access (the API call returns 403 otherwise).
  - [x] Read `node_modules/next/dist/docs/` for any App Router change before touching the page (AGENTS.md).
- [x] **Task 7: i18n** (AC: 7)
  - [x] New `comments` block in **both** `en` and `de` of `src/utils/i18n.ts`: `title`, `empty`, `loading`, `placeholder`, `submit`, `sending`, `visibilityLabel`, `visibilityPublic`, `visibilityPublicHint`, `visibilityPrivate`, `visibilityPrivateHint`, `privateBadge`, `authorFallback`, `characterCount` (with `{{count}}`/`{{max}}`, replaced the way other counters in the file are), `errorEmpty`, `errorTooLong`, `errorGeneric`, `loadError`.
  - [x] German suggestions: "Kommentare", "Noch keine Kommentare.", "Dein Kommentar …", "Kommentar senden", "Für alle sichtbar" / "Alle, die diesen Eintrag sehen", "Nur für die Autoren" / "Nur du, der Reiseautor und die Mitschreiber", "privat", "Autor".
- [x] **Task 8: Tests** (AC: all) — central `tests/` only
  - [x] `tests/api/entries/comments.test.ts`, own DB `file:./prisma/test-entry-comments.db`, set up exactly like `tests/api/entries/get-entry.test.ts` (`prisma migrate deploy`, `PrismaBetterSqlite3`, mocked `getToken`). Clean `comment` first in `beforeEach`.
    - Visibility matrix on one entry with one public and one private comment by viewer A: viewer A sees both; viewer B (access, no contribute) sees only the public one; contributor, owner and administrator see both; user without access gets 403; no token gets 401; inactive gets 403.
    - POST: 201 with the serialized shape and no `email` key anywhere in the JSON; empty, whitespace-only, 2001 characters and bad visibility give 400; 2000 characters pass; `parentId` in the body gives 400; unknown entry gives 404; no access gives 403.
    - POST as `sub: "creator"` with no `User` row creates the row and the comment; `author.name` is `null`.
    - Cascades: deleting the entry, the trip, and the author user each remove the comment.
  - [x] `tests/components/entries/entry-comments.test.tsx`: renders the list, shows the private badge, renders `<b>x</b>` literally, keeps line breaks, submits and appends, shows the too-long error, does not lose the text on error. Use the existing fetch mock (`tests/components/mock-app-fetch.ts`).
  - [x] Extend `tests/components/entry-reader.test.tsx`: `commentsSlot` is rendered on the normal view and not with `isSharedView`.
  - [x] An i18n test asserting every `comments.*` key exists in both `en` and `de`.
  - [x] Run `npm test`, `npm run lint` and `npx tsc --noEmit` from `travelblogs/`; all green.

### Review Findings

- [x] [Review][Decision] Wording of the private-visibility option — resolved by Tommy 2026-12-22: keep the label "Only the authors" / "Nur für die Autoren", add administrators to the hint (became the patch below).
- [x] [Review][Patch] Private-visibility hint names administrators too, in EN and DE [travelblogs/src/utils/i18n.ts]
- [x] [Review][Patch] Access decisions must come from the database, not the JWT; the trip owner always sees private comments; a stale token of a deleted admin gets 403 instead of a foreign-key 500 [travelblogs/src/app/api/entries/[id]/comments/route.ts:91; travelblogs/src/utils/comments.ts:28]
- [x] [Review][Patch] The comment form is usable while the list is loading or after it failed to load; a posted comment then vanishes (overwritten by the late GET, or hidden behind the load error) and invites duplicate posts [travelblogs/src/components/entries/entry-comments.tsx:98]
- [x] [Review][Patch] The env creator posting without `CREATOR_EMAIL`/`CREATOR_PASSWORD` gets a foreign-key 500; return a clear 403 instead [travelblogs/src/app/api/entries/[id]/comments/route.ts:160]
- [x] [Review][Patch] Error mapping: 401/403 (session expired, access revoked) and a server-side empty-text 400 all show "please try again" [travelblogs/src/components/entries/entry-comments.tsx:89]
- [x] [Review][Patch] Double submit is only guarded by React state; two clicks in the same tick send two POSTs [travelblogs/src/components/entries/entry-comments.tsx:72]
- [x] [Review][Defer] `ensureDefaultCreator` races on the first creation, fails if another user already has `CREATOR_EMAIL`, and rewrites the row on every call; existing logic, now also on the comment path [travelblogs/src/utils/default-creator.ts:18] — deferred, pre-existing
- [x] [Review][Defer] No index on `Comment.parentId` and no database guarantee that a reply belongs to its parent's entry [travelblogs/prisma/schema.prisma] — deferred to Story 19.3 (replies), which adds the reply rules and can add the index in its migration
- [x] [Review][Defer] `author.isTripOwner` is serialized but not shown [travelblogs/src/components/entries/entry-comments.tsx:116] — deferred to Story 19.3 (AC1: replies "marked as from the author side")
- [x] [Review][Defer] Date-formatting tests fail outside Europe/Berlin (5 tests, e.g. tests/components/entry-reader.test.tsx) — deferred, pre-existing
- [x] [Review][Defer] Two `npm run lint` errors in untouched files (src/components/admin/trips-restore-dashboard.tsx:60, src/types/zip-stream.d.ts:2) — deferred, pre-existing
- [x] [Review][Defer] A comment made only of zero-width characters passes the empty check (`String.trim()` keeps U+200B) [travelblogs/src/app/api/entries/[id]/comments/route.ts:52] — deferred, cosmetic

## Dev Notes

### What exists and is reused (read these first)

| File | Today | This story |
|---|---|---|
| `src/app/api/entries/[id]/route.ts` | `GET` checks session, active account, entry, then owner/admin/`hasTripAccess`; 403 when no access | Copy its guard order and error codes; do not change it |
| `src/utils/trip-access.ts` | `hasTripAccess`, `canContributeToTrip` (admin, owning creator, contributor; inactive → false; `"creator"` id special-cased) | Reuse both; no new role logic |
| `src/utils/roles.ts` | `ensureActiveAccount` (`"creator"` always active) | Reuse |
| `src/app/api/users/route.ts` | Private `ensureDefaultCreator` lazily creates the `User` row `id: "creator"`, name "Default creator" | Move to `src/utils/default-creator.ts`, reuse |
| `src/components/entries/entry-reader.tsx` | Client component for both authenticated and share pages (`isSharedView`) | Add `commentsSlot` only |
| `src/app/entries/[id]/page.tsx` | Server page, fetches the entry API with the cookie, renders `EntryReader` | Pass the comments slot |
| `src/utils/i18n.ts` | `en` and `de` objects, `getTranslation`, `formatDateTime` | Add `comments` block |

### Who is "the trip owner" in practice
In Tommy's local data the trips belong to his **administrator** account ("Thomas Dreyer"), not to the env creator. `canContributeToTrip` returns true for administrators, so he sees private comments either way. The `"creator"` path (Task 2) only has to be correct, not pretty.

### Why the author is a foreign key with cascade
Decision 6: deleting an account deletes its comments. A DB cascade guarantees it for every delete path (admin delete, later cleanups) without hand-written deletes. The cost is Task 2 for the env creator. The `parent` cascade means deleting a comment later removes its replies (19.3, 19.6).

### Backup and restore (Epic 15)
`src/utils/trip-export.ts` exports trip, entries, tags and media only; it does not export `TripAccess`, views or the share link, and it has no users. Comments depend on user accounts, so they are **not** part of the trip export in this story. That is deliberate. Note it in the Completion Notes; do not change export or restore. Full database backups (copying the SQLite file) include comments automatically.

### Security
- Text is plain text end to end. React escapes children; the only risk is someone adding `dangerouslySetInnerHTML` or a linkifier, so do not.
- Never `select` the author's email. The test asserts the raw JSON has no `email`.
- The server filters private comments; do not fetch everything and filter in the client.

### Response shape (for 19.2–19.4 to rely on)
```json
{ "data": { "comments": [ {
  "id": "…", "entryId": "…", "parentId": null, "visibility": "public",
  "text": "…", "createdAt": "2026-12-22T10:00:00.000Z",
  "author": { "id": "…", "name": "Eva", "isTripOwner": false }
} ] }, "error": null }
```
`POST` returns `{ "data": { "comment": { … } }, "error": null }` with status 201.

### Project Structure Notes
- New: `src/utils/comments.ts`, `src/utils/default-creator.ts`, `src/app/api/entries/[id]/comments/route.ts`, `src/components/entries/entry-comments.tsx`, the migration, `tests/api/entries/comments.test.ts`, `tests/components/entries/entry-comments.test.tsx`.
- Changed: `prisma/schema.prisma`, `src/app/api/users/route.ts` (import only), `src/components/entries/entry-reader.tsx`, `src/app/entries/[id]/page.tsx`, `src/utils/i18n.ts`, `tests/components/entry-reader.test.tsx`.
- REST path `/api/entries/[id]/comments` is plural and nested, matching the project rules. Helpers go to `src/utils/`, not `lib/`.
- No proxy change: `/entries/*` and `/api/entries/*` are authenticated routes already.

### References
- [Source: _bmad-output/planning-artifacts/epics.md#Story 19.1: Comment on Entries]
- [Source: _bmad-output/planning-artifacts/prd.md#Reader Comments & Self-Registration (Extension)] FR45–FR47
- [Source: _bmad-output/planning-artifacts/sprint-change-proposal-2026-12-22.md] decisions 1–3, 6, D-A, D-C, D-D
- [Source: _bmad-output/project-context.md] response wrapper, naming, tests in `tests/`, EN+DE
- [Source: travelblogs/src/app/api/entries/[id]/route.ts] guard order and error codes
- [Source: travelblogs/src/utils/trip-access.ts] access helpers
- [Source: travelblogs/src/app/api/users/route.ts] `ensureDefaultCreator`

### Previous story intelligence (Epic 18)
- Tests use one SQLite file per test module and `prisma migrate deploy` in `beforeAll`; a new model must be cleaned in every `beforeEach` of tests that delete users or entries, or foreign keys will block their cleanup. **Search `tests/` for `prisma.entry.deleteMany()` and `prisma.user.deleteMany()` and add `prisma.comment.deleteMany()` before them where needed.** With cascades this is mostly safe, but make the suite green, not lucky.
- Placeholder replacement in strings: use one pass with a function replacement (`replace(/\{\{(\w+)\}\}/g, (m, k) => values[k] ?? m)`), lesson from the 18.3 review.
- Recent commits are bug fixes in the entry edit form and sign-in redirect. Nothing touches the entry reader or the access helpers.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- `npx vitest run tests/api/entries/comments.test.ts` → red (route missing) → 27/27 green.
- `npx vitest run tests/components/entries/entry-comments.test.tsx` → 7/7 green.
- Full suite on this machine (TZ NZDT): 5 failures in date-formatting tests (`user-list`, `entry-detail`, `entry-reader` ×2, `trip-overview`). They fail identically on the baseline commit without these changes; with `TZ=Europe/Berlin npm test` the full suite is green: 138 files, 1358 passed, 1 skipped.
- `npx tsc --noEmit` clean; `npm run build` succeeds and lists `ƒ /api/entries/[id]/comments`.
- `npm run lint`: 2 errors, both in untouched files (`src/components/admin/trips-restore-dashboard.tsx`, `src/types/zip-stream.d.ts`); the changed files have no errors and no new warnings.
- `npm audit` first reported 2 high (`mysql2 <=3.24.6` via `prisma@7.10.1`, GHSA-f763-mv98-7rv9). Fixed, see Completion Notes; now 0 vulnerabilities, verified after a clean `npm ci` with `better-sqlite3` and `sharp` loading.

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created.
- `Comment` model and enum `CommentVisibility` with cascades on entry, author and parent; migration `20261222120000_add_comment` generated with `prisma migrate diff` (additive: one table, two indexes). The cascades through entry, trip, author and parent are proven by tests.
- `ensureDefaultCreator` moved unchanged to `src/utils/default-creator.ts`; the users route imports it.
- `src/utils/comments.ts`: `canSeePrivateComments` reuses `canContributeToTrip`; the server-side visibility filter; `commentSelect` never selects `email`; the env creator's placeholder name is serialized as `null`.
- `GET`/`POST /api/entries/[id]/comments` with the same guard order and codes as `GET /api/entries/[id]`. `.strict()` refuses `parentId` until 19.3.
- `EntryComments` client component: list with replies indented under their parent, private badge, plain text with `whitespace-pre-line`, form with counter and visibility radios (default "Everyone"); errors are mapped by code and input, and the text is kept on error.
- `EntryReader.commentsSlot` is rendered only when `!isSharedView`; the entry page passes `<EntryComments entryId=… />`.
- **Deviation from Task 5/6:** `EntryComments` takes no `currentUserId`, and the page does not call `getServerSession`. Nothing in 19.1 uses the current user on the client (the server already decides what is visible), and an unused prop would fail lint. Story 19.3 (delete own comment) adds it when it is needed.
- Trip export/restore (Epic 15) deliberately does not include comments (see Dev Notes); unchanged.
- **Security fix outside the story scope (Tommy's standing audit policy):** replaced the nested override `"prisma": { "mysql2": "^3.24.4" }` (it kept 3.24.6 in the lockfile) with `"prisma@7.10.1": { "mysql2": "3.27.0" }`, scoped to the parent version so it lapses when prisma moves. Prisma 7.10.1 is still the newest stable 7.x (`latest` is 8.0.0-rc.45).
- Local `prisma/dev.db` is **not** migrated; run `npx prisma migrate deploy` before `npm run dev`. Production: `prisma migrate deploy` as part of the deploy.

- Review fixes (2026-12-22): see Change Log. New i18n keys `comments.errorSignedOut` and `comments.errorForbidden`. The double-submit test dispatches both submits inside one `act()`; with `fireEvent` it passed even without the fix, so it was rewritten and verified red against the old guard.

### File List

- travelblogs/prisma/schema.prisma (modified)
- travelblogs/prisma/migrations/20261222120000_add_comment/migration.sql (new)
- travelblogs/src/utils/comments.ts (new)
- travelblogs/src/utils/default-creator.ts (new)
- travelblogs/src/app/api/entries/[id]/comments/route.ts (new)
- travelblogs/src/app/api/users/route.ts (modified: `ensureDefaultCreator` moved out)
- travelblogs/src/components/entries/entry-comments.tsx (new)
- travelblogs/src/components/entries/entry-reader.tsx (modified: `commentsSlot`)
- travelblogs/src/app/entries/[id]/page.tsx (modified)
- travelblogs/src/utils/i18n.ts (modified: `comments` block in en and de)
- travelblogs/tests/api/entries/comments.test.ts (new)
- travelblogs/tests/components/entries/entry-comments.test.tsx (new)
- travelblogs/tests/components/entry-reader.test.tsx (modified)
- travelblogs/tests/utils/i18n.test.ts (modified)
- travelblogs/package.json (modified: mysql2 override)
- travelblogs/package-lock.json (modified)

## Change Log

- 2026-12-22: Code review (3 layers): 1 decision resolved, 6 patches applied, 6 deferred (see deferred-work.md), 15 dismissed. Access now decided from the database (stale/demoted admin tokens get 403, the trip owner always sees private comments), the env creator without configuration gets 403, the comment form appears only after the list loaded, 401/403 have their own messages, double submit guarded by a ref, the private hint names administrators. Tests: API 33, component 12; full suite green with TZ=Europe/Berlin (1371 passed).
- 2026-12-22: Story 19.1 implemented: comment model, comments API, comment section on the entry page, EN/DE strings, tests. mysql2 override fixed (npm audit clean).
