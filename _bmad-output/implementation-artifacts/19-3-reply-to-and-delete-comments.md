---
baseline_commit: 8295329cc18efe3e1bc91b1d19c1245b7e5b2b84
---

# Story 19.3: Reply to and Delete Comments

Status: done

<!-- Ultimate context engine analysis completed - comprehensive developer guide created -->

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As the trip owner or a contributor,
I want to reply to a reader's comment, and as owner remove comments,
so that I can answer questions and keep the conversation clean.

**FRs covered:** FR48 (replies), FR49 (deleting comments). **Decisions:** 2 (owner and contributors reply), D-E (who deletes what), D-F (one reply level), D-C (no editing).
**Origin:** Tommy with John (PM), 2026-12-22. See [sprint-change-proposal-2026-12-22.md](../planning-artifacts/sprint-change-proposal-2026-12-22.md).
**Epic:** 19, Reader Comments and Self-Registration. Release 1 (19.1–19.4). 19.4 will hook reply mails into the reply path built here; do not send mails now.

## Acceptance Criteria

1. **Reply.** **Given** I am on `/entries/[id]` and I am on the author side of the trip (the trip owner, a contributor of the trip, or an administrator: exactly the people who already see private comments, `canSeePrivateComments`), **then** every top-level comment has a "Reply" action. Choosing it opens an inline reply form under that comment (one open at a time). **When** I send it, **then** the reply appears indented under the comment without a page reload, with my name, the time and an author-side badge ("Trip author" when I own the trip, otherwise "Co-author"), and with the visibility of the comment it answers (a reply to a private comment is private and carries the private badge).
2. **Reply visibility is the parent's.** The server stores `visibility = parent.visibility`, whatever the request says. The reply form has no visibility choice; it shows one line saying who will see the reply ("Visible to everyone" / "Visible only to the authors").
3. **One level.** Replies have no "Reply" action. The server refuses a reply whose parent is itself a reply, a comment of another entry, or an unknown id (`400 VALIDATION_ERROR`). Readers without author-side rights see no "Reply" action, and the server refuses their replies with `403 FORBIDDEN`.
4. **Delete.** A "Delete" action is shown on a comment when I may delete it: its writer can delete it; the trip owner and administrators can delete any comment on the trip; contributors can delete only what they wrote themselves (in practice their replies). Choosing "Delete" opens a confirmation dialog; for a top-level comment with replies it says that the replies are deleted too. After confirming, the comment and its replies disappear from the list without a reload.
5. **Delete API.** `DELETE /api/comments/[id]`: `401 UNAUTHORIZED` without session; `403 FORBIDDEN` for an inactive account; `404 NOT_FOUND` for an unknown comment **and** for a comment the caller cannot see (a private comment of someone else when the caller is not on the author side, or any comment on a trip the caller cannot view) so its existence is not revealed; `403 FORBIDDEN` when the caller can see it but may not delete it; `200` with `{ data: { id }, error: null }` on success. Replies are removed by the existing schema cascade, never by hand-written deletes.
6. **Author-side marker everywhere.** The badge from AC 1 is shown on every comment whose author is on the author side **as recorded by the server** (`author.isTripOwner` or the new `author.isContributor`, see Task 2), on the entry page and on the read-only share page (19.2 uses the same `CommentList`). The share page shows no Reply and no Delete actions.
7. **Bilingual.** All new strings in English and German in the `comments` block; German uses "du".

**Out of scope (do not build):** mails (19.4); editing (D-C); replying to replies; moderation from the share page; self-registration (19.5); admin list changes (19.6).

## Tasks / Subtasks

- [x] **Task 1: Migration — index on `parentId`** (AC: 3, 5) (deferred from 19.1)
  - [x] Add `@@index([parentId])` to `Comment` in `prisma/schema.prisma`. Generate an additive migration (19.1 used `prisma migrate diff --from-schema-datasource … --to-schema-datamodel … --script`; or `npx prisma migrate dev --name comment_parent_index` against a throwaway DB). Folder name `2026122…_comment_parent_index`. Commit it. Prod needs `prisma migrate deploy`.
  - [x] No other schema change. The "reply belongs to its parent's entry" rule is enforced in the API (Task 3), not in the database (SQLite cannot express it as a constraint; that was the 19.1 deferral and this is its resolution).
- [x] **Task 2: Shared access helpers in `src/utils/comments.ts`** (AC: 1, 3–6) (resolves the 19.2 deferral)
  - [x] `canViewTripAsUser(tripId, tripOwnerId, userId)`: the one rule both 19.1 and 19.2 implement today — `ensureActiveAccount(userId)` and (`tripOwnerId === userId` with an existing account (`"creator"` counts) **or** `hasTripAccess(tripId, userId)`). Use it in `authorize` of `src/app/api/entries/[id]/comments/route.ts` (replacing the inline `accountExists` + `hasTripAccess` block; keep `ensureActiveAccount` → 403 "Account is inactive." first, so the error codes stay the same) and in `getShareViewerState` (which becomes a thin wrapper). Behavior must not change: the existing 19.1 and 19.2 tests stay green unmodified.
  - [x] `canModerateComments(tripOwnerId, userId)`: trip owner with an existing account, or an active `administrator` according to the **database** (load the user; never the JWT role). Used for "delete any comment".
  - [x] `canSeePrivateComments` (exists) is also the "may reply" rule: owner, administrator, contributor. Do not write a second rule; name it in the code comment.
  - [x] Serializer: add `author.isContributor: boolean` to `CommentDto`, true when the author is not the owner and has `TripAccess.canContribute` on the trip, or is an administrator. Compute it once per request: load the contributor ids of the trip (`tripAccess.findMany({ where: { tripId, canContribute: true }, select: { userId: true } })`) plus administrator ids among the authors, and pass a `Set` into `serializeComment(comment, tripOwnerId, authorSideIds)`. Update both callers (19.1 GET/POST, 19.2 share route). Still never select `email`.
- [x] **Task 3: Replies in `POST /api/entries/[id]/comments`** (AC: 1–3)
  - [x] Schema: add `parentId: z.string().min(1).optional()`; keep `.strict()` (any other unknown key is still 400). `visibility` stays required (the client sends the parent's; the server ignores it for replies).
  - [x] With `parentId`: 403 `FORBIDDEN` "Only the trip's authors can reply." unless `canSeePrivateComments(...)`; then load the parent `{ id, entryId, parentId, visibility }` — missing, other entry, or `parent.parentId !== null` → `400 VALIDATION_ERROR` "Replies are only possible to a comment of this entry." Create with `parentId` and `visibility: parent.visibility`.
  - [x] Order of checks: existing guard (401/403/404/403) → JSON → schema → reply rights → parent → env-creator row (existing) → create. Response unchanged (`201`, `{ data: { comment } }`).
  - [x] `GET` additionally returns `data.viewer: { id: string; canReply: boolean; canModerate: boolean }` so the client knows which actions to show (19.1 deliberately passed no `currentUserId`; this is where it is needed). `canReply = privileged` (already computed), `canModerate = canModerateComments(...)`.
- [x] **Task 4: `DELETE /api/comments/[id]`** (AC: 4, 5) — new `src/app/api/comments/[id]/route.ts`
  - [x] `runtime = "nodejs"`; `getUser` and `jsonError` as in the comments route; `await params`.
  - [x] Order: no session → 401; `ensureActiveAccount` false → 403; load `{ id, authorId, visibility, entry: { select: { tripId, trip: { select: { ownerId } } } } }` → missing → 404 "Comment not found."; `!canViewTripAsUser` → 404 (same message); private and not the writer and not `canSeePrivateComments` → 404 (same message); allowed = writer || `canModerateComments` → else 403 "Not allowed to delete this comment."; `prisma.comment.delete({ where: { id } })` → 200 `{ data: { id }, error: null }`.
  - [x] A concurrent delete (P2025 "record not found" on delete) → 404, not 500. Catch-all → 500 "Unable to delete comment."
  - [x] No proxy change (`/api/*` is never protected by the proxy; the route checks auth itself).
- [x] **Task 5: `CommentList` actions** (AC: 1, 3, 4, 6) — `src/components/entries/comment-list.tsx`
  - [x] Add an author-side badge next to the name when `author.isTripOwner` (`comments.badgeTripAuthor`) or `author.isContributor` (`comments.badgeCoAuthor`); style like the private badge but with the accent (`bg-[#1F6F78]/10 text-[#1F6F78]`).
  - [x] Optional props `renderCommentActions?: (comment: EntryComment) => ReactNode` and `renderAfterComment?: (comment: EntryComment) => ReactNode` (for the inline reply form, rendered after the replies of a top-level comment). Without them the list renders exactly as today, so the share page (19.2) stays read-only. Update `EntryComment` with `isContributor`.
- [x] **Task 6: Reply and delete in `EntryComments`** (AC: 1–4, 7) — `src/components/entries/entry-comments.tsx`
  - [x] Read `data.viewer` from the GET response into state. Actions per comment:
    - "Reply" on top-level comments when `viewer.canReply`; toggles an inline form (`replyingTo` state, one at a time): textarea (`maxLength` 2000, counter), the visibility line from AC 2, "Send reply" / "Cancel". Submit posts `{ text, visibility: parent.visibility, parentId }`; on 201 append the reply and close the form; errors use the same mapping as the main form (`empty`, `tooLong`, `signedOut`, `forbidden`, `generic`), plus 400 on a reply → `comments.errorReplyGone` (parent deleted meanwhile). Guard double submit with a ref, as the main form does.
    - "Delete" when `comment.author.id === viewer.id || viewer.canModerate`. Opens a confirmation dialog modelled on `src/components/entries/delete-entry-modal.tsx` (`role="dialog"`, `aria-modal="true"`, labelled title, Cancel/Delete buttons, focus on Cancel, Escape closes). Text: `comments.deleteConfirm`, or `comments.deleteConfirmWithReplies` when the comment has replies in the list. On 200 (and on 404: already gone) remove the comment and every comment whose `parentId` is its id from state; on other errors show `comments.deleteError` in the dialog and keep it open.
  - [x] The main form stays as it is.
- [x] **Task 7: Share page** (AC: 6)
  - [x] `SharedEntryComments` keeps using `CommentList` without action props; it gets the badges automatically. The share route (19.2) passes the author-side set to the serializer (Task 2). No other change.
- [x] **Task 8: i18n** (AC: 7) — `comments` block, `en` and `de`
  - [x] `reply` "Reply" / "Antworten"; `replyLabel` "Your reply" / "Deine Antwort"; `replySubmit` "Send reply" / "Antwort senden"; `replyCancel` "Cancel" / "Abbrechen"; `replyVisibleToEveryone` "Visible to everyone, like the comment." / "Für alle sichtbar, wie der Kommentar."; `replyVisibleToAuthors` "Visible only to the authors, like the comment." / "Nur für die Autoren sichtbar, wie der Kommentar."; `errorReplyGone` "This comment no longer exists." / "Diesen Kommentar gibt es nicht mehr."; `badgeTripAuthor` "Trip author" / "Reiseautor"; `badgeCoAuthor` "Co-author" / "Mitschreiber"; `delete` "Delete" / "Löschen"; `deleteTitle` "Delete comment?" / "Kommentar löschen?"; `deleteConfirm` "The comment will be removed for everyone." / "Der Kommentar wird für alle entfernt."; `deleteConfirmWithReplies` "The comment and its replies will be removed for everyone." / "Der Kommentar und seine Antworten werden für alle entfernt."; `deleteCancel` "Cancel" / "Abbrechen"; `deleting` "Deleting..." / "Wird gelöscht..."; `deleteError` "The comment could not be deleted. Please try again." / "Der Kommentar konnte nicht gelöscht werden. Bitte versuche es noch einmal."
  - [x] Extend the key list in `tests/utils/i18n.test.ts`.
- [x] **Task 9: Tests** (AC: all) — central `tests/` only; run with `TZ=Europe/Berlin`
  - [x] `tests/api/entries/comments.test.ts` (extend; the test "parentId in the body gives 400" from 19.1 must be **replaced**, it is now valid input):
    - Owner, contributor and administrator can reply (201, `parentId` set); viewer gets 403; outsider 403 (existing guard).
    - Reply to a reply, to a comment of another entry, to an unknown id → 400.
    - Reply with `visibility: "public"` to a private comment is stored private; and vice versa.
    - GET returns `viewer` with the right `canReply`/`canModerate` for viewer, contributor, owner, administrator.
    - `author.isTripOwner` / `author.isContributor` correct for owner, contributor, administrator and reader authors; JSON still has no `email`.
  - [x] `tests/api/comments/delete-comment.test.ts` (new DB `file:./prisma/test-delete-comment.db`, setup like `tests/api/entries/comments.test.ts`): writer deletes own (200); owner and administrator delete anyone's (200); contributor deletes own reply (200) but not a reader's comment (403); viewer B gets 404 for A's private comment and 403 for A's public one; outsider 404; inactive 403; no session 401; unknown id 404; deleting a top-level comment removes its replies (count in DB); other comments stay.
  - [x] Share route tests (19.2) still pass; add one assertion that `author.isContributor` is present.
  - [x] `tests/components/entries/entry-comments.test.tsx` (extend): Reply shown only with `canReply` and only on top-level comments; reply form posts `parentId` and the parent's visibility, appends the reply indented, closes; 400 shows `errorReplyGone`; Delete shown for own comments and with `canModerate`; the dialog shows the with-replies text; confirming removes the comment and its replies; error keeps the dialog open; Escape closes it.
  - [x] `tests/components/entries/shared-entry-comments.test.tsx`: badges shown, no Reply/Delete buttons.
  - [x] Run `TZ=Europe/Berlin npm test`, `npm run lint`, `npx tsc --noEmit`, `npm run build`, `npm audit` from `travelblogs/`.

### Review Findings

- [x] [Review][Decision → Patch] A reader who asks a private question never sees the private answer in the app — `buildVisibleCommentsWhere` shows a non-privileged user only public comments and their own (`authorId`). A reply inherits `private` from the parent and is written by the author side, so the asker cannot see it. This literally follows D-A (writer + author side), but contradicts the journey in the sprint change proposal ("the reader gets a mail with the answer"; 19.3 "so that I can answer questions"). Resolved by Tommy: the asker sees the replies to their own comments (`{ parent: { authorId: userId } }` in `buildVisibleCommentsWhere`) [travelblogs/src/utils/comments.ts:84]
- [x] [Review][Patch] Reply to a parent that is deleted between the check and `create` ends in 500 (P2003, FK on `parentId`) instead of 400 `VALIDATION_ERROR` → the UI shows "generic" instead of "replyGone" [travelblogs/src/app/api/entries/[id]/comments/route.ts:249]
- [x] [Review][Patch] After "replyGone" the deleted parent stays in the list with an open reply form and a Reply button; every retry fails again. Remove the parent and its replies from the state [travelblogs/src/components/entries/entry-comments.tsx:514]
- [x] [Review][Patch] A late `onPosted` of reply A closes a reply form opened meanwhile on B (and its text is lost); use `setReplyingTo(current => current === comment.id ? null : current)` [travelblogs/src/components/entries/entry-comments.tsx:765]
- [x] [Review][Patch] Co-author badge ignores `isActive`: deactivated contributors and administrators keep the badge, unlike `canContributeToTrip`/`canModerateComments` [travelblogs/src/utils/comments.ts:943]
- [x] [Review][Patch] After a failed delete the focus is on `body` (buttons were disabled), so Escape no longer closes the dialog; put the focus back on Cancel after an error. Also show the signed-out text instead of "try again" on 401 [travelblogs/src/components/entries/entry-comments.tsx:599]
- [x] [Review][Patch] `CommentList` doc comment still says "read-only comment list" although it now takes action render props [travelblogs/src/components/entries/comment-list.tsx:350]
- [x] [Review][Defer] Delete dialogs have no focus trap and do not return focus to the trigger on close [travelblogs/src/components/entries/entry-comments.tsx:622] — deferred, pre-existing (same pattern as delete-entry-modal.tsx)

## Dev Notes

### What exists and is reused (read these first)

| File | Today | This story |
|---|---|---|
| `prisma/schema.prisma` | `Comment` with `parent`/`replies` self-relation, `onDelete: Cascade` on parent; indexes `[entryId, createdAt]`, `[authorId]` | Add `@@index([parentId])` |
| `src/app/api/entries/[id]/comments/route.ts` | `authorize` (401/403/404/403, DB-based), GET (visibility filter), POST with `.strict()` schema that refuses `parentId` | Accept `parentId` with the reply rules; GET adds `viewer`; `authorize` uses the shared helper |
| `src/utils/comments.ts` | `canSeePrivateComments`, `buildVisibleCommentsWhere`, `buildPublicCommentsWhere`, `getShareViewerState`, `commentSelect`, `serializeComment` | Add `canViewTripAsUser`, `canModerateComments`, `isContributor` in the DTO |
| `src/app/api/trips/share/[token]/entries/[entryId]/comments/route.ts` | Public share comments (19.2) | Pass the author-side set to the serializer only |
| `src/components/entries/comment-list.tsx` | Read-only list, replies indented, private badge | Badges + optional action render props |
| `src/components/entries/entry-comments.tsx` | Load, list, main form; error mapping by status/code; ref double-submit guard | Reply form, delete dialog, `viewer` state |
| `src/components/entries/shared-entry-comments.tsx` | Read-only share section | Unchanged (gets badges through `CommentList`) |
| `src/components/entries/delete-entry-modal.tsx` | Confirmation dialog pattern | Model for the delete dialog; do not import it |
| `src/utils/trip-access.ts` | `hasTripAccess`, `canContributeToTrip` (DB-based; `"creator"` special case) | Reuse |

### Rules worth repeating
- **Access from the database, never the JWT role** (19.1 review). That includes "administrator" for moderation.
- **Visibility from the parent**, never from the request, for replies.
- **Do not reveal private comments**: 404 on delete for comments the caller may not see, same message as unknown.
- **Cascade in the schema**: delete the comment only; the replies go with it. Test it.
- **Plain text only**; no `dangerouslySetInnerHTML`, no linkify.
- **Mails are 19.4**: leave a clear spot after the reply `create` (a comment is enough), but send nothing.

### Who is on the "author side"
Owner, contributors (`TripAccess.canContribute`) and administrators. In Tommy's data he is an administrator and owns the trips, so he sees "Trip author". A contributor's reply shows "Co-author". An administrator who does not own the trip also shows "Co-author" (they act for the author side); that is deliberate and keeps the badge to two words.

### Response shapes after this story
GET `/api/entries/[id]/comments`:
```json
{ "data": {
  "comments": [ { "id": "…", "entryId": "…", "parentId": null, "visibility": "public", "text": "…",
                  "createdAt": "…", "author": { "id": "…", "name": "Eva", "isTripOwner": false, "isContributor": false } } ],
  "viewer": { "id": "…", "canReply": true, "canModerate": true }
}, "error": null }
```
The share route returns `comments` only (no `viewer`). `DELETE /api/comments/[id]` → `{ "data": { "id": "…" }, "error": null }`.

### Project Structure Notes
- New: `src/app/api/comments/[id]/route.ts`, the migration folder, `tests/api/comments/delete-comment.test.ts`.
- Changed: `prisma/schema.prisma`, `src/utils/comments.ts`, `src/app/api/entries/[id]/comments/route.ts`, `src/app/api/trips/share/[token]/entries/[entryId]/comments/route.ts`, `src/components/entries/comment-list.tsx`, `src/components/entries/entry-comments.tsx`, `src/utils/i18n.ts`, tests listed in Task 9.
- REST: `/api/comments/[id]` is the plural resource path the epic names. Helpers stay in `src/utils/`.

### References
- [Source: _bmad-output/planning-artifacts/epics.md#Story 19.3: Reply to and Delete Comments]
- [Source: _bmad-output/planning-artifacts/sprint-change-proposal-2026-12-22.md] decisions 2, D-C, D-E, D-F
- [Source: _bmad-output/implementation-artifacts/19-1-comment-on-entries.md], [Source: _bmad-output/implementation-artifacts/19-2-public-comments-on-share-links.md]
- [Source: _bmad-output/implementation-artifacts/deferred-work.md] 19.1 (parentId index, isTripOwner display) and 19.2 (shared access helper) deferrals, resolved here
- [Source: _bmad-output/project-context.md]

### Previous story intelligence (19.1, 19.2)
- 19.1 review: double submit needs a ref guard, not only state; map errors by status/code, never by the English server message; the form appears only after the list loaded.
- 19.2 review: a test that "proves" no session is read must mock the session functions; defensive filters must cover every level.
- Full suite only green with `TZ=Europe/Berlin` (pre-existing). `npm run lint` has 2 pre-existing errors in untouched files.
- Local `prisma/dev.db` needs `npx prisma migrate deploy` after this story's migration.
- Release 1 = 19.1–19.4; deploy only when complete. Commit to `main` when the story is done.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Red first per task: comments API (11 new tests red, then green), `DELETE /api/comments/[id]` (module missing, then 10/10), component (12 new tests red, then green).
- Migration checked against the schema: a fresh DB after `prisma migrate deploy` diffs empty against `schema.prisma`.
- Full suite `TZ=Europe/Berlin npm test`: 141 files, 1456 passed, 1 skipped.
- `npx tsc --noEmit` clean; `npm run build` lists `ƒ /api/comments/[id]`; `npm audit` 0 vulnerabilities.
- `npm run lint`: only the 2 pre-existing errors in untouched files; ESLint on every changed file is clean.

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created.
- Migration `20261222200000_comment_parent_index`: `@@index([parentId])` (19.1 deferral).
- `src/utils/comments.ts`: `canViewTripAsUser` is now the single "may open the trip" rule, used by `/api/entries/[id]/comments`, `DELETE /api/comments/[id]` and `getShareViewerState` (19.2 deferral resolved; 19.1/19.2 tests unchanged apart from the new DTO field). `canModerateComments` (owner with an active account, or an active administrator by DB role). `canSeePrivateComments` doubles as the reply rule. `loadAuthorSideIds` + `serializeComments` add `author.isContributor` with two queries per request.
- `POST /api/entries/[id]/comments` accepts `parentId`: 403 unless author side, 400 unless the parent is a top-level comment of the same entry, visibility always the parent's. GET returns `data.viewer { id, canReply, canModerate }`. A comment marks where 19.4 sends mails.
- `DELETE /api/comments/[id]`: 401 / 403 inactive / 404 unknown, not viewable or hidden private / 403 not allowed / 200 `{ id }`. **Deviation:** uses `deleteMany` and treats `count === 0` as 404 instead of catching P2025 on `delete`; same outcome for a concurrent delete, no error path. Replies go through the schema cascade (tested).
- `CommentList`: author-side badge ("Trip author" / "Co-author", 19.1 deferral on `isTripOwner`) and optional `renderCommentActions` / `renderAfterComment`. The share page passes neither and stays read-only (tested, even if a payload carried a `viewer`).
- `EntryComments`: Reply on top-level comments for `viewer.canReply`, one inline `ReplyForm` at a time (parent's visibility, visibility line, counter, ref double-submit guard, 400 → "This comment no longer exists."); Delete for own comments or `viewer.canModerate`, `DeleteCommentDialog` (role=dialog, focus on Cancel, Escape closes, with-replies text, 404 = already gone, error keeps it open). Error mapping shared in `mapPostError`.
- i18n: 16 new `comments.*` keys in EN and DE.
- Local `prisma/dev.db` needs `npx prisma migrate deploy` (19.1 and this migration) before `npm run dev`.

### File List

- travelblogs/prisma/schema.prisma (modified)
- travelblogs/prisma/migrations/20261222200000_comment_parent_index/migration.sql (new)
- travelblogs/src/utils/comments.ts (modified)
- travelblogs/src/app/api/entries/[id]/comments/route.ts (modified)
- travelblogs/src/app/api/comments/[id]/route.ts (new)
- travelblogs/src/app/api/trips/share/[token]/entries/[entryId]/comments/route.ts (modified)
- travelblogs/src/components/entries/comment-list.tsx (modified)
- travelblogs/src/components/entries/entry-comments.tsx (modified)
- travelblogs/src/utils/i18n.ts (modified)
- travelblogs/tests/api/entries/comments.test.ts (modified)
- travelblogs/tests/api/comments/delete-comment.test.ts (new)
- travelblogs/tests/api/trips/share-entry-comments.test.ts (modified)
- travelblogs/tests/components/entries/entry-comments.test.tsx (modified)
- travelblogs/tests/components/entries/shared-entry-comments.test.tsx (modified)
- travelblogs/tests/utils/i18n.test.ts (modified)
- _bmad-output/implementation-artifacts/sprint-status.yaml (modified)

## Change Log

- 2026-12-22: Story 19.3 implemented: replies by the author side with the parent's visibility, `DELETE /api/comments/[id]`, author-side badges, reply form and delete dialog, shared trip-view rule, `parentId` index, EN/DE strings, tests.
- 2026-12-22: Code review: 1 decision (asker sees answers to their own comments), 6 patches applied (reply/parent-delete race → 400, stale thread removed on "replyGone", late reply no longer closes another form, badge only for active accounts, delete dialog refocus + 401 text `comments.deleteSignedOut`, CommentList doc), 1 deferred (modal focus trap).
