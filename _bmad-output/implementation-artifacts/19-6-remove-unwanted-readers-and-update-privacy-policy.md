---
baseline_commit: a7880ec0871c25c1126be710e93f9f429f63da8d
---

# Story 19.6: Remove Unwanted Readers and Update the Privacy Policy

Status: done

<!-- Ultimate context engine analysis completed - comprehensive developer guide created -->

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As the operator,
I want to see who registered themselves and delete them together with their comments,
and the privacy policy to cover comments and self-registration,
so that I can get rid of unwanted readers quickly and stay compliant.

**FRs covered:** FR54 (deleting an account deletes its comments and the replies under them), FR55 (admin list shows self-registered accounts and the trip). **Decision:** 6 (account deletion removes comments).
**Origin:** Tommy with John (PM), 2026-12-22. See [sprint-change-proposal-2026-12-22.md](../planning-artifacts/sprint-change-proposal-2026-12-22.md).
**Epic:** 19, Reader Comments and Self-Registration. **Release 2 = 19.5 + 19.6.** This story is implemented **before** 19.5 (the delete path and the privacy text must exist before strangers can register). Tommy deploys only when 19.5 is also done.
**Builds on (all done):** 19.1 (`Comment` model, `authorId` FK to `User` with `onDelete: Cascade`, `parentId` self-relation with `onDelete: Cascade`), 19.4 (privacy "Comments" activity), 18.3 (admin user list with badges, `invitationPending`), 17.2 (privacy-policy configuration pattern), 5.x (`DELETE /api/users/[id]`).

**Consequence of the order (read this):** 19.5 does not exist yet, so nobody is self-registered yet. This story therefore **adds the schema marker** that 19.5 will set (`User.selfRegistered`, `User.registeredViaTripId`) and builds the admin display on it. Tests seed the marker directly in the DB. 19.5 only has to write the two fields when it confirms a registration.

## Acceptance Criteria

1. **Recognize self-registered accounts.** **Given** I open `/admin/users`, **then** an account with `selfRegistered = true` shows a badge "Self-registered" / „Selbst registriert“ and, next to it, "via <trip title>" / „über <Reisetitel>“ linking to `/trips/<tripId>`. If the trip has since been deleted (`registeredViaTripId` is null), the badge stays and the text reads "via a deleted trip" / „über eine gelöschte Reise“. Accounts created by an administrator show no badge. `GET /api/users` returns `selfRegistered: boolean` and `registeredViaTrip: { id: string; title: string } | null` for every user.
2. **Delete removes comments.** **Given** I delete a user via `DELETE /api/users/[id]`, **then** all comments that user wrote are deleted, and so are all replies under those comments (including replies written by other people, e.g. the owner's answer). Comments of other users, and replies those users wrote under *other* comments, stay. The deletion relies on the schema cascades (`Comment.authorId` → `User`, `Comment.parentId` → `Comment`), **no hand-written `comment.deleteMany`**. The response shape is unchanged.
3. **The confirmation says so.** The delete confirmation in the user list reads (EN) "Delete this user? Their comments and all replies to them are deleted too. This cannot be undone." / (DE) „Diesen Nutzer löschen? Seine Kommentare und alle Antworten darauf werden ebenfalls gelöscht. Das kann nicht rückgängig gemacht werden.“ (exact wording may be refined; it must name comments and replies).
4. **Privacy policy covers self-registration.** `/datenschutz` (EN and DE) states:
   - in **Account data**: that accounts come about in two ways, created by the operator (invitation) or by a reader who registers through a trip's share link and confirms by email; that a self-registered account additionally stores that it registered itself and through which trip, and its viewer access to that trip; what is stored (name, email, password hash, language, trip access — already listed, keep it); how long it is kept (until the account is deleted by an administrator; deleting it deletes its trip access and its comments with the replies under them). The sentence "Only people the operator creates an account for have one; readers of a share link never do" must go — it becomes false with 19.5.
   - in **Emails from this site**: the registration mails (a link to confirm a new account and set a password, and a notice that an account already exists for the address, with a link to sign in and join the trip).
   - in **Comments**: one clause making explicit that deleting the writer's account also deletes the replies under their comments (19.4 already says comments are kept "until … the writer's account is deleted" and "deleting a comment deletes its replies"; see *Dev Notes → Privacy text*).
   - **No new activity id and no new `SITE_PRIVACY_LEGAL_BASIS_*` variable.** Self-registered accounts are account data; the existing `SITE_PRIVACY_LEGAL_BASIS_ACCOUNT` covers them (see Dev Notes → Decision). `PRIVACY_ACTIVITY_IDS` is unchanged.
5. **Bilingual, tests green.** All new strings in EN and DE; DE admin strings in the existing admin tone, DE privacy strings in the existing formal "Sie" tone of the privacy page. i18n parity test stays green.
6. **Production acceptance (Tommy, manual, after the Release 2 deploy with 19.5).** Register a test account through a share link (19.5) → it appears in `/admin/users` with "Self-registered via <trip>". Let it write a public comment, reply as owner, then delete the account → the confirmation names comments; afterwards the comment and the owner's reply are gone, other comments stay. `/datenschutz` shows the new account and email text and is still "published".

**Out of scope (do not build):** registration itself, the signup token, the "join this trip" flow (all 19.5); setting `selfRegistered`/`registeredViaTripId` anywhere in application code (19.5 does it at confirmation); filtering or sorting the user list by the marker; bulk delete; showing a comment count in the dialog; deactivation hiding comments; changes to `DELETE /api/comments/[id]`.

## Tasks / Subtasks

- [x] **Task 1: Schema + migration** (AC: 1, 2)
  - [x] `prisma/schema.prisma`, `model User`: add
    ```prisma
    selfRegistered      Boolean  @default(false)
    registeredViaTripId String?
    registeredViaTrip   Trip?    @relation("SelfRegistrations", fields: [registeredViaTripId], references: [id], onDelete: SetNull)
    ```
    and in `model Trip`: `selfRegisteredUsers User[] @relation("SelfRegistrations")`. Optional `@@index([registeredViaTripId])` on `User` (SetNull on trip delete scans it).
  - [x] Two fields, not one: deleting the trip nulls `registeredViaTripId` (SetNull) but the account must still be recognizable as self-registered (AC 1 "via a deleted trip"). Do **not** use `onDelete: Cascade` here — deleting a trip must never delete reader accounts.
  - [x] Create the migration with `npx prisma migrate dev --create-only --name add_user_self_registration` (folder after `20261222200000_comment_parent_index`), inspect the SQL (SQLite redefines the `User` table: check it copies all existing columns incl. `invitationPending`, `preferredLanguage`, and recreates the unique index on `email`), then `npx prisma migrate deploy` + `npx prisma generate`. Existing rows get `selfRegistered = false`, `registeredViaTripId = NULL`.
  - [x] **Do not touch** the `Comment` relations: `authorId` cascade and `parentId` cascade already exist (migration `20261222120000_add_comment`). Verify, don't re-add.
- [x] **Task 2: `GET /api/users`** (AC: 1) — `src/app/api/users/route.ts`
  - [x] Extend the `select` with `selfRegistered: true, registeredViaTrip: { select: { id: true, title: true } }` and map to `selfRegistered`, `registeredViaTrip: user.registeredViaTrip ? { id, title } : null`. Leave the POST response alone: `users-dashboard.tsx` does not insert POST results into the list (the form triggers a page refresh/re-fetch), so new rows come from GET.
  - [x] PATCH `/api/users/[id]` and `/status` responses do not need the new fields (the list keeps its own row state); do not widen them.
- [x] **Task 3: Delete route** (AC: 2) — `src/app/api/users/[id]/route.ts`
  - [x] No logic change needed: `prisma.user.delete` cascades `TripAccess`, `AccountToken`, `Comment` (author) and, through `Comment.parentId`, replies. Add a short comment above the `delete` call naming what cascades (comments + replies, Story 19.6). Do **not** add a manual `comment.deleteMany`.
  - [x] Optional hardening while here: `console.error("Failed to delete user", error)` → `describeSendFailure(error)` like the other user routes (a Prisma error's `meta` can carry ids/addresses). Only if the existing delete tests stay green.
- [x] **Task 4: Admin user list UI** (AC: 1, 3) — `src/components/admin/user-list.tsx`, `users-dashboard.tsx`, `src/app/admin/users/page.tsx`
  - [x] Add `selfRegistered: boolean` and `registeredViaTrip: { id: string; title: string } | null` to the three `UserListItem` types (page, dashboard, list).
  - [x] In the badge row, after the `invitationPending` badge: when `user.selfRegistered`, render a badge `t("admin.selfRegistered")` (own color, e.g. the teal outline style already used, or a neutral one — not the amber invitation color) followed by a small text: `registeredViaTrip` → `t("admin.selfRegisteredVia")` + a Next `<Link href={`/trips/${encodeURIComponent(id)}`}>` with the title (plain text, React escapes it); null → `t("admin.selfRegisteredViaDeletedTrip")`.
  - [x] Change `admin.deleteUserWarning` text (EN + DE) per AC 3; it is shown for every user (also invited ones may have comments).
- [x] **Task 5: i18n** (AC: 1, 3, 4, 5) — `src/utils/i18n.ts`
  - [x] `admin.selfRegistered` (EN "Self-registered", DE „Selbst registriert“), `admin.selfRegisteredVia` (EN "via", DE „über“), `admin.selfRegisteredViaDeletedTrip` (EN "via a deleted trip", DE „über eine gelöschte Reise“). Admin block EN ~line 656, DE ~line 1392 (next to `invitationPending`).
  - [x] `admin.deleteUserWarning` EN ~line 700, DE ~line 1436.
  - [x] Privacy texts `legal.privacy.activities.account.{what,why,where}`, `email.{what,why}`, `comments.where` (EN ~line 510–530 and ~575–580, DE block starting ~line 1217). Suggested texts in *Dev Notes → Privacy text*.
- [x] **Task 6: Tests** (AC: 1–5) — central `tests/`, run with `TZ=Europe/Berlin`
  - [x] `tests/api/users/delete-user.test.ts`: in `beforeEach` delete `comment` rows first (before `trip`/`user`; or rely on cascades but keep order safe), create an `entry` where needed. New cases:
    - Viewer V wrote top-level comments C1 (public) and C2 (private) on an entry; the owner (a `User` row, or `"creator"` seeded as in 19.1 tests) replied R1 under C1; another viewer W wrote C3 and the owner replied R3 under C3. Delete V → C1, C2, R1 gone; C3 and R3 remain; V's `TripAccess` and `AccountToken` rows gone. (Seed rows directly with Prisma; viewers cannot reply through the API.)
    - A contributor K who wrote a reply under W's comment is deleted → only K's reply goes; W's comment stays.
  - [x] `tests/api/users/user-model.test.ts` (or a new `tests/api/users/self-registration-marker.test.ts`): default `selfRegistered === false`, `registeredViaTripId === null`; set both, delete the trip → user still exists, `selfRegistered` still true, `registeredViaTripId` null.
  - [x] `GET /api/users` test (find the existing list test, e.g. in `create-user.test.ts` or a `list-users` test; add one if none): a seeded self-registered user returns `selfRegistered: true, registeredViaTrip: { id, title }`; an invited user returns `false, null`; a self-registered user whose trip was deleted returns `true, null`. No email address or other trip data leaks beyond `id`/`title`.
  - [x] `tests/components/admin/user-list.test.tsx`: badge + "via" link with `href="/trips/<id>"` for a self-registered user; "via a deleted trip" text when `registeredViaTrip` is null; no badge for a normal user; the delete confirmation shows the new warning (comments mentioned). Update existing fixtures with the two new fields (TypeScript will force it). Also `users-dashboard.test.tsx` / `users-page.test.tsx` fixtures if they build `UserListItem`s.
  - [x] `tests/components/privacy-policy-page.test.tsx` / `tests/utils/privacy-policy.test.ts`: **no id-list change** (assert `PRIVACY_ACTIVITY_IDS` still has 11 ids). Add a page assertion that the account section mentions the share-link registration (EN) and that "readers of a share link never do" is gone from the account section.
  - [x] Run `TZ=Europe/Berlin npm test`, `npm run typecheck`, `npm run lint` (2 pre-existing errors in untouched files allowed), `npm run build`, `npm audit` from `travelblogs/`. No new dependencies.
- [x] **Task 7: Docs** (AC: 4)
  - [x] `README.md`: add a **Release note (Release 2, Stories 19.5 + 19.6)** stub next to the Release 1 note: `npx prisma migrate deploy` (this story's migration); no new env variable from 19.6; review the updated privacy text before deploying (Tommy wants to review it before 19.5 goes live, per the change proposal handoff). 19.5 will extend the note.
  - [x] `.env.example`: no change (no new variable).
  - [x] Leave AC 6 open in Completion Notes as "pending Tommy (Release 2 deploy, needs 19.5)".

### Review Findings

- [x] [Review][Decision] Trip title for creator-role users — `GET /api/users` returns the registration trip's id and title to every admin-list user, including non-env users with role `creator`. They may not have access to that trip (`/trips/[id]` gives them 404), so they learn another owner's trip title and get a dead link. Options: accept (creator-role users already manage all accounts), or hide the title/link unless the caller is an administrator, the env creator or the trip owner (needs a third UI state "via a trip you cannot open"). **Tommy 2026-12-22: accepted** (creator-role users already manage all accounts); no change.
- [x] [Review][Decision] Privacy text goes live before 19.5 — 19.6 lands on `main` with privacy text that describes share-link registration as existing. Any interim deploy from `main` (e.g. a security update like `1630975`) would publish it before the feature exists; only the README note guards against that. Options: accept (deploy discipline, README note), make the README warning more prominent, or keep 19.6 uncommitted/on a branch until 19.5 is done. **Tommy 2026-12-22: 19.6 is not committed on its own; it is committed together with 19.5**, so `main` stays deployable.
- [x] [Review][Patch] `email.where` still says mail goes only to "the account's own address" (EN + DE), contradicting the new `why` ("an address entered for an account or for a registration") [travelblogs/src/utils/i18n.ts]
- [x] [Review][Patch] `account.what` does not list trip access for invited accounts, while `account.where` now says deleting an account deletes "its trip access" (EN + DE) [travelblogs/src/utils/i18n.ts]
- [x] [Review][Patch] New user-list test cleans up trips/users at the end of the test body; a failing assertion leaves rows behind — move trip cleanup into `beforeEach` [travelblogs/tests/api/users/create-user.test.ts]
- [x] [Review][Defer] Retention of registrations that are started but never confirmed is not described [travelblogs/src/utils/i18n.ts] — deferred to 19.5: depends on how 19.5 stores pending registrations; 19.5 must extend `account.where`
- [x] [Review][Defer] Two concurrent `DELETE /api/users/[id]` for the same user return 500 (P2025) instead of 404 [travelblogs/src/app/api/users/[id]/route.ts] — deferred, pre-existing
- [x] [Review][Defer] `UserListItem` is defined three times (page, dashboard, list) [travelblogs/src/components/admin/user-list.tsx] — deferred, pre-existing

## Dev Notes

### What exists and is reused (read these first)

| File | Today | This story |
|---|---|---|
| `prisma/schema.prisma` | `User` (no self-registration marker), `Comment.author` → `User` `onDelete: Cascade`, `Comment.parent` self-relation `onDelete: Cascade`, `TripAccess`/`AccountToken` cascade from `User` | Add `selfRegistered`, `registeredViaTripId` (+ relation, SetNull) and `Trip.selfRegisteredUsers` |
| `src/app/api/users/route.ts` | `GET` admin-only list (`ensureDefaultCreator`, `select` of 9 fields, ISO dates); `POST` invitation flow | GET returns the marker + trip `{ id, title }` |
| `src/app/api/users/[id]/route.ts` | `DELETE`: admin only; refuses `"creator"` (403), last active admin (403), owners of trips (409 `USER_HAS_TRIPS`); then `prisma.user.delete` | Unchanged logic; comment naming the cascades |
| `src/components/admin/user-list.tsx` | Rows with badges (role, active, invitation pending, language, created), edit panel with role/language/status/delete; delete confirmation shows `admin.deleteUserWarning` | New badge + "via" link; new warning text via i18n |
| `src/components/admin/users-dashboard.tsx`, `src/app/admin/users/page.tsx` | Own copies of `UserListItem` | Add the two fields |
| `src/utils/privacy-policy.ts` | 11 activity ids incl. `comments` (19.4); derived legal-basis env keys; all-or-nothing publish gate | **No change** |
| `src/components/legal/privacy-policy-content.tsx` | Renders every activity's `title/what/why/where` | No change |
| `src/utils/i18n.ts` | Admin strings, privacy activities EN (~481) and DE (~1217) | New admin keys; updated privacy texts |

### Decision: no new privacy activity
A self-registered account stores exactly the account fields plus a marker and a `TripAccess` row; it is account data with the same purpose (sign in, control read access). A separate activity would need a new `SITE_PRIVACY_LEGAL_BASIS_*` variable, and a forgotten variable un-publishes `/datenschutz` on deploy (the 19.4 / 18.1 release-note trap). So: extend `account` and `email` texts. If Tommy wants a separate section with its own legal basis, it is a one-id change later (the env key derives from the id). Mention this choice in the Completion Notes so Tommy can veto it.

### Why the cascade is enough (and what to verify)
- `User` delete → `Comment` rows with `authorId = user.id` (cascade) → each of those comments' replies via `parentId` (cascade). SQLite performs the chained cascade inside the single `DELETE`; Prisma's better-sqlite3 adapter runs with foreign keys enforced (the existing `TripAccess` cascade test proves it).
- A reply's `authorId` is the replier (owner/contributor). Deleting a **contributor** removes only their replies; the reader comments they answered stay.
- The env creator (`"creator"`) cannot be deleted (403), so its comments never cascade away by this route.
- Comments do not block deletion; there is no new 409.

### Privacy text (suggested; facts must match the code once 19.5 ships)

EN:
- **account.what:** `Email address, name, role, the preferred language for emails, a bcrypt hash of the password, whether the account is active, and the times it was created and last changed. For an account a reader created through a share link, also that it registered itself and through which trip, and its read access to that trip.`
- **account.why:** `To sign people in and to control who may read or change a trip. An account comes about in one of two ways: the operator creates it and sends an invitation, or a reader who has a trip's share link registers with name and email and confirms by setting a password through the emailed link; that reader can then read the trip and comment on it. Readers of a share link who do not register have no account.`
- **account.where:** `Held in this site's own database on its server. An account is kept until an administrator deletes it; deleting it also deletes its trip access and its comments, together with the replies to them. Your email address is additionally passed to the operator's mail provider whenever the site sends you an email (see Emails from this site).`
- **email.what:** `Your email address and the content of the message: password-reset links, invitations to set up an account, links to confirm an account registered through a share link (or, if the address already has an account, a notice saying so with a link to sign in and join the trip), notices that you were given access to a trip, and notices of new comments on your trips and of replies to your comments, including the comment text.`
- **email.why:** `To let people set up, confirm and recover their account, to tell them about trips shared with them, and to let them know about comments and replies. Mail goes only to an address entered for an account or for a registration; readers of a share link who do not register never receive one.`
- **comments.where:** replace "…or until the entry, the trip or the writer's account is deleted; deleting a comment deletes its replies." with "…or until the entry, the trip or the writer's account is deleted; deleting a comment, also together with its writer's account, deletes its replies."

DE (formal "Sie", terminology of the neighbouring texts: „Konto“, „Freigabelink“, „betreibende Person“, „Administrator“):
- **account.what:** `E-Mail-Adresse, Name, Rolle, die bevorzugte Sprache für E-Mails, ein bcrypt-Hash des Passworts, ob das Konto aktiv ist, sowie Erstellungs- und Änderungszeitpunkt. Bei einem Konto, das eine lesende Person über einen Freigabelink angelegt hat, zusätzlich, dass es selbst registriert wurde und über welche Reise, sowie der Lesezugriff auf diese Reise.`
- **account.why:** `Um Personen anzumelden und zu steuern, wer eine Reise lesen oder ändern darf. Ein Konto entsteht auf einem von zwei Wegen: Die betreibende Person legt es an und verschickt eine Einladung, oder eine Person mit dem Freigabelink einer Reise registriert sich mit Name und E-Mail-Adresse und bestätigt dies, indem sie über den zugesandten Link ein Passwort setzt; sie kann die Reise dann lesen und kommentieren. Wer einen Freigabelink liest, ohne sich zu registrieren, hat kein Konto.`
- **account.where:** `In der Datenbank dieser Seite auf ihrem Server. Ein Konto wird aufbewahrt, bis ein Administrator es löscht; dabei werden auch seine Reisezugriffe und seine Kommentare samt den Antworten darauf gelöscht. Ihre E-Mail-Adresse wird zusätzlich an den E-Mail-Anbieter der betreibenden Person übermittelt, wenn die Seite Ihnen eine E-Mail sendet (siehe E-Mails dieser Website).`
- **email.what / email.why / comments.where:** same content as EN, matching the existing DE sentences (keep everything they already say).

### Admin strings (suggested)
| Key | EN | DE |
|---|---|---|
| `admin.selfRegistered` | Self-registered | Selbst registriert |
| `admin.selfRegisteredVia` | via | über |
| `admin.selfRegisteredViaDeletedTrip` | via a deleted trip | über eine gelöschte Reise |
| `admin.deleteUserWarning` | Delete this user? Their comments and all replies to them are deleted too. This cannot be undone. | Diesen Nutzer löschen? Seine Kommentare und alle Antworten darauf werden ebenfalls gelöscht. Das kann nicht rückgängig gemacht werden. |

### Contract for Story 19.5 (write it into Completion Notes)
When 19.5 confirms a self-registration (new account via the signup token), it sets `selfRegistered: true` and `registeredViaTripId: <trip id>` on the created `User`. An **existing** account joining a trip via the share link (19.5 AC 3/4) is **not** marked. Admin invitations (18.3) never set it.

### Rules worth repeating
- `{ data, error }` envelope; ISO dates; camelCase JSON; tests under `tests/`; `utils/` not `lib/`; EN + DE strings.
- Admin access is checked from the token with `isAdminUser` (creator or administrator), unchanged.
- Never expose more than needed: the list gets trip `id` and `title` only.
- Prod deploy: `prisma migrate deploy` is a manual step after `scripts/deploy.sh` (memory: prod deploy process).

### Previous story intelligence
- **19.4:** privacy DE texts use formal "Sie" (not "du"); privacy tests assert the exact id list (`tests/utils/privacy-policy.test.ts` ~line 48) — leave the list alone here; the review asked that privacy text match the code exactly (it flagged the missing mail-provider clause) — keep claims precise.
- **19.1–19.3:** env creator id `"creator"`, its row is seeded by `ensureDefaultCreator` in tests that need it; full suite green only with `TZ=Europe/Berlin`; `npm run lint` has 2 pre-existing errors; local `prisma/dev.db` needs `npx prisma migrate deploy` after a new migration.
- **18.3:** user-list row patterns (`invitationPending` badge, row state, `isRowBusy`) — follow them for the new badge; `user-list.test.tsx` already covers badges.
- Pre-existing 5 s timeout flakes under load (`change-password`, `backfill-image-compression`, `edit-trip-page-map`): re-run alone before calling a failure a regression.

### Git intelligence
Recent commits `2406205` (19.1), `8295329` (19.2), `8c09137` (19.3), `a7880ec` (19.4): one commit per story, message `feat: <summary> (Story 19.x)`, story file and `sprint-status.yaml` committed with the code. Migrations are timestamp-named folders under `prisma/migrations/`.

### Project Structure Notes
- New: `prisma/migrations/<timestamp>_add_user_self_registration/migration.sql`; optional `tests/api/users/self-registration-marker.test.ts` and a list-users test if none exists.
- Modified: `prisma/schema.prisma`, `src/app/api/users/route.ts`, `src/app/api/users/[id]/route.ts` (comment, optional log hardening), `src/components/admin/user-list.tsx`, `src/components/admin/users-dashboard.tsx`, `src/app/admin/users/page.tsx`, `src/utils/i18n.ts`, `README.md`, tests listed in Task 6.
- Not modified: `src/utils/privacy-policy.ts`, `.env.example`, `src/proxy.ts`, comment routes, share routes, `Comment` relations.

### References
- [Source: _bmad-output/planning-artifacts/epics.md#Story 19.6: Remove Unwanted Readers and Update the Privacy Policy]
- [Source: _bmad-output/planning-artifacts/epics.md#Story 19.5: Self-Registration from a Share Link] ("Mark the account as self-registered via the trip (for 19.6)")
- [Source: _bmad-output/planning-artifacts/sprint-change-proposal-2026-12-22.md] decision 6, FR54, FR55, release plan, handoff (Tommy reviews privacy wording before 19.5)
- [Source: _bmad-output/implementation-artifacts/19-4-comment-and-reply-notifications.md] privacy Comments activity, review findings
- [Source: _bmad-output/project-context.md]
- [Source: travelblogs/prisma/schema.prisma, src/app/api/users/route.ts, src/app/api/users/[id]/route.ts, src/components/admin/user-list.tsx, src/utils/privacy-policy.ts, src/utils/i18n.ts, tests/api/users/delete-user.test.ts]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Red first: user-model marker tests (fields missing), GET list marker test, user-list badge/warning tests, privacy disclosure tests; then green.
- The delete-cascade tests passed before any code change, as expected: the cascades already existed since 19.1. They are kept as regression tests.
- `prisma migrate dev --create-only` stamped the migration `20261222063722_…` (before the 19.1 migrations); renamed to `20261222210000_add_user_self_registration` so it applies after `20261222200000_comment_parent_index`. SQL checked: all `User` columns copied, `User_email_key` recreated, new index on `registeredViaTripId`, FK `ON DELETE SET NULL`.
- `TZ=Europe/Berlin npm test`: 145 files, 1512 passed, 1 skipped. `npm run typecheck` clean; `npm run build` OK; `npm run audit` 0 vulnerabilities; `npm run lint` only the 2 pre-existing errors, every changed file clean.

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created (2026-12-22).
- Schema: `User.selfRegistered` (default false) and `User.registeredViaTripId` (FK to `Trip`, `onDelete: SetNull`, indexed), `Trip.selfRegisteredUsers`. Deleting the trip keeps the account and its marker.
- `GET /api/users` returns `selfRegistered` and `registeredViaTrip: { id, title } | null`. POST/PATCH responses unchanged.
- `DELETE /api/users/[id]`: no logic change; comment documents the cascades (trip access, tokens, comments, replies via `parentId`). The catch now logs `describeSendFailure(error)` instead of the raw Prisma error.
- Admin list: neutral "Self-registered" / „Selbst registriert“ badge plus "via <trip>" linking to `/trips/<id>`, or "via a deleted trip". Delete confirmation names comments and replies (EN + DE).
- Privacy: no new activity and no new env variable (decision in Dev Notes, Tommy can veto). `account` describes both ways an account comes about, the marker, retention until an admin deletes it and the cascade; the old "only people the operator creates an account for" sentence is gone. `email` names the registration confirmation and "account already exists" mails. `comments.where` states that replies go too when the comment goes with its writer's account.
- The 18.1 privacy test asserted "readers of a share link never do"; changed to the new wording ("readers of a share link who do not register never receive any"), since the old claim becomes false with 19.5.
- **Contract for 19.5:** when a self-registration is confirmed, set `selfRegistered: true` and `registeredViaTripId` on the new `User`. Existing accounts joining a trip and admin invitations are never marked.
- README: Release 2 note (deploy only with 19.5, `prisma migrate deploy`, no new env variable, review `/datenschutz` text).
- **AC 6 (production acceptance): pending Tommy (Release 2 deploy, needs 19.5).**

### File List

- travelblogs/prisma/schema.prisma (modified)
- travelblogs/prisma/migrations/20261222210000_add_user_self_registration/migration.sql (new)
- travelblogs/src/app/api/users/route.ts (modified)
- travelblogs/src/app/api/users/[id]/route.ts (modified)
- travelblogs/src/components/admin/user-list.tsx (modified)
- travelblogs/src/components/admin/users-dashboard.tsx (modified)
- travelblogs/src/app/admin/users/page.tsx (modified)
- travelblogs/src/utils/i18n.ts (modified)
- travelblogs/README.md (modified)
- travelblogs/tests/api/users/user-model.test.ts (modified)
- travelblogs/tests/api/users/create-user.test.ts (modified)
- travelblogs/tests/api/users/delete-user.test.ts (modified)
- travelblogs/tests/components/admin/user-list.test.tsx (modified)
- travelblogs/tests/components/privacy-policy-page.test.tsx (modified)
- _bmad-output/implementation-artifacts/deferred-work.md (modified)
- _bmad-output/implementation-artifacts/19-6-remove-unwanted-readers-and-update-privacy-policy.md (new)
- _bmad-output/implementation-artifacts/sprint-status.yaml (modified)

## Change Log

- 2026-12-22: Story 19.6 implemented: self-registration marker on `User` (migration), admin list badge with trip link, delete warning names comments and replies, cascade regression tests, privacy text for self-registered accounts and registration mails, README Release 2 note. Status → review.
- 2026-12-22: Code review: 2 decisions (trip title for creator-role users accepted; 19.6 is committed only together with 19.5 so `main` stays deployable), 3 patches applied (`email.where` names the address entered for the account or the registration; `account.what` lists trip access for every account; user-list test cleanup moved to `beforeEach`), 3 deferred (unconfirmed-registration retention → 19.5, concurrent delete 500, triplicated `UserListItem`), 15 dismissed. Full suite 1513 passed. Status → done (AC 6 production check pending Tommy, Release 2).
