---
baseline_commit: 8c091379de1d335239e3105315c7e1dcf9108c3c
---

# Story 19.4: Comment and Reply Notifications

Status: done

<!-- Ultimate context engine analysis completed - comprehensive developer guide created -->

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As the trip owner,
I want a mail when someone comments on my trip,
and as a reader I want a mail when someone replies to my comment,
so that questions do not go unanswered.

**FRs covered:** FR50 (owner mailed on every new comment), FR51 (commenter mailed on a reply). **Decisions:** 5 (notifications), D-B (env creator gets the owner mail at `CREATOR_EMAIL` in German, lifting the Epic 18 non-goal for this one mail). **NFR:** mail-sending flows never write addresses, names, links, tokens or message bodies to logs (PRD → Security, Story 18.1 AC 4).
**Origin:** Tommy with John (PM), 2026-12-22. See [sprint-change-proposal-2026-12-22.md](../planning-artifacts/sprint-change-proposal-2026-12-22.md).
**Epic:** 19, Reader Comments and Self-Registration. **This story completes Release 1 (19.1–19.4).** Tommy deploys after it. It also carries the privacy text for comments (AC 5, moved here from 19.6) so that comments are not collected before the policy describes them.
**Builds on (all done):** 18.1 (`sendEmail`, `describeSendFailure`, outbox, `User.preferredLanguage`), 18.4 (`src/utils/trip-access-notice.ts`: the exact fire-and-forget pattern to copy), 17.2 (privacy-policy configuration pattern), 19.1–19.3 (comments, replies; the route has a marker comment where mails go).

## Acceptance Criteria

1. **New comment → owner mail.** **Given** someone who is not the trip owner creates a **top-level** comment (`POST /api/entries/[id]/comments` without `parentId`, `201`), **then** exactly one mail goes to the trip owner, in the owner's `preferredLanguage`. It names the trip title, the entry title, the writer's display name, the visibility (public / private, as a sentence) and the full comment text, and links to `${NEXTAUTH_URL}/entries/<entryId>`.
   - **Env creator as owner (D-B):** when `trip.ownerId === "creator"` (or the owner row is the creator account per `isCreatorAccount`), the mail goes to `CREATOR_EMAIL` (trimmed) in **German**. If `CREATOR_EMAIL` is unset, no mail and no log line beyond the fixed skip line (see Task 2).
   - An owner account that is missing or inactive gets no mail.
2. **Reply → commenter mail.** **Given** the author side creates a reply (`parentId` set, `201`), **then** exactly one mail goes to the writer of the parent comment, in their `preferredLanguage`, with the replier's display name, the entry and trip title, the reply text and the link to the entry. No mail when that writer's account is inactive or is the env creator account (D-B lifts the non-goal for the owner mail only). A reply does **not** additionally mail the owner.
3. **No noise.** No mail to oneself: the owner writing a top-level comment on their own trip gets no mail; a reply by the writer of the parent comment (e.g. the owner answering below their own comment) gets no mail. Compare ids (`authorId === trip.ownerId`, `replier.id === parent.authorId`); for the env creator the session id is `"creator"`, which equals `trip.ownerId` of creator-owned trips. No mail at all when `NEXTAUTH_URL` is unset or invalid (one fixed log line).
4. **Never blocks.** The route does **not** await the mail. **Given** sending fails (SMTP error, or any error while preparing the mail, e.g. a DB error loading a name), **then** the comment or reply is saved, the response status and body are byte-identical to the no-mail case, and exactly one log line is written: a fixed prefix plus `describeSendFailure(error)`. It never contains an address, a name, a title, the link or any text.
5. **Privacy policy covers comments.** `/datenschutz` (EN and DE) has a new processing activity **"Comments"** that states: what is stored (comment text, visibility, time, author account, and for replies the comment they answer), who can see them (public: everyone who can see the entry, including readers of an active share link; private: the writer, the trip owner, the trip's contributors and administrators; a reply has the visibility of the comment it answers and its parent's writer can see it), how long they are kept (until deleted by their writer, the trip owner or an administrator, or together with the entry, the trip or the writer's account; deleting a comment deletes its replies). The existing **"Emails from this site"** activity additionally names the new-comment mail to the trip owner and the reply mail to the commenter (both including the comment text). The new activity follows the 17.2 configuration pattern (its own `SITE_PRIVACY_LEGAL_BASIS_COMMENTS`), see Task 5.
6. **Never the share token; plain text; bilingual.** Mails link to the authenticated entry page only, never `/trips/share/…` or a share token. Plain text, no HTML. Subject, body and sentences exist in EN and DE; DE addresses the recipient with "du" and uses „…“ quotes. The i18n parity test stays green.
7. **Production acceptance (Tommy, manual, after the Release 1 deploy).** With a test viewer account: write a public and a private comment → Tommy gets two mails (trip, entry, writer, visibility, text, link opens the entry after sign-in). Reply to the test account's comment → the test account gets a mail in its language. Tommy comments on his own trip → no mail. `/datenschutz` shows the Comments section and is still "published".

**Out of scope (do not build):** notification settings, unsubscribe, digests (epic non-goal); HTML mail; mails on delete; mails to contributors or administrators other than as owner/parent writer; mails for self-registration (19.5); privacy text for self-registered accounts and "deleting an account deletes its comments" wording beyond what AC 5 already states (19.6 refines it).

## Tasks / Subtasks

- [x] **Task 1: Shared mail helpers** (AC: 1, 2, 6) — new `src/utils/mail-template.ts`
  - [x] Move the private `fillTemplate` from `src/utils/trip-access-notice.ts` here as exported `fillMailTemplate(template, values)` (one pass, function replacement: `template.replace(/\{\{(\w+)\}\}/g, (m, k) => values[k] ?? m)`). Add `toHeaderValue(value) = value.replace(/\s+/g, " ").trim()` and `buildAppUrl(path: string): string | null` (trim `NEXTAUTH_URL`; empty or `new URL` throws → null; else `new URL(path, base).toString()`).
  - [x] Refactor `trip-access-notice.ts` to use them; `buildTripUrl(tripId)` stays exported with the same behavior (`buildAppUrl(\`/trips/${encodeURIComponent(tripId)}\`)`). `tests/utils/trip-access-notice.test.ts` and the 18.4 route tests must stay green **unchanged**.
- [x] **Task 2: `src/utils/comment-notice.ts`** (new) (AC: 1–4, 6)
  - [x] `buildEntryUrl(entryId)` → `buildAppUrl(\`/entries/${encodeURIComponent(entryId)}\`)`. `/entries/*` is protected by `src/proxy.ts` and redirects to `/sign-in?callbackUrl=/entries/<id>`; no proxy change.
  - [x] Input type `CommentNoticeInput = { entryId; entryTitle; tripTitle; tripOwnerId; authorId; text; visibility: "private" | "public"; parent: { authorId: string } | null }` (the route passes what it already has; see Task 3).
  - [x] `sendCommentNotice(input): Promise<void>`:
    1. `url = buildEntryUrl(entryId)`; null → `console.error("comment-notice: NEXTAUTH_URL not set; comment mail not sent")`, return.
    2. Decide the recipient:
       - `parent === null` (new comment): skip if `authorId === tripOwnerId`. Recipient = owner: if `tripOwnerId === "creator"` → `{ email: process.env.CREATOR_EMAIL?.trim(), locale: "de", name: null }`; unset/blank → `console.error("comment-notice: CREATOR_EMAIL not set; comment mail not sent")`, return. Otherwise load `prisma.user.findUnique({ where: { id: tripOwnerId }, select: { id, email, name, isActive, preferredLanguage } })`; missing or `!isActive` → return silently; `isCreatorAccount(row)` → address `CREATOR_EMAIL` (fall back to `row.email`), locale `"de"`; else `row.email`, `row.preferredLanguage`.
       - `parent !== null` (reply): skip if `authorId === parent.authorId`. Load the parent writer (same select); missing, inactive or `isCreatorAccount(row)` → return silently. Recipient = `row.email`, `row.preferredLanguage`.
    3. Writer name: `authorId === "creator"` → `getTranslation("email.comment.someone", locale)`; else load `{ name }`; missing → `someone`. Never fall back to an email address.
    4. Build with `fillMailTemplate`: new comment → `email.comment.newSubject` / `email.comment.newBody`; reply → `email.comment.replySubject` / `email.comment.replyBody`. Values `name` (recipient's name, or `email.comment.greetingFallback` for the env creator), `actor`, `trip`, `entry`, `visibility` (`email.comment.visibilityPublic` / `visibilityPrivate`), `text`, `url`. Subject values pass through `toHeaderValue` (actor, entry, trip).
    5. `await sendEmail({ to, subject, text })`; let errors propagate.
  - [x] `startCommentNotice(input): Promise<void>` = `sendCommentNotice(input).catch((error: unknown) => { console.error("comment-notice: comment mail not sent", describeSendFailure(error)); })`. Return the caught promise (tests await it). The route calls it with `void`.
  - [x] Exactly three fixed `console.error` strings (the two skip lines above and the failure line). Never log the input, an address, a name, a title, the URL or the text.
- [x] **Task 3: Hook into `POST /api/entries/[id]/comments`** (AC: 1–4) — `src/app/api/entries/[id]/comments/route.ts`
  - [x] `authorize`: extend the entry select with `title: true` and `trip: { select: { ownerId: true, title: true } }`. GET ignores the extra fields.
  - [x] Reply branch: add `authorId: true` to the parent `select`; keep it in a local (`parentAuthorId`).
  - [x] Replace the marker comment `// Story 19.4 sends the new-comment and reply mails from here.` with:
    ```ts
    void startCommentNotice({
      entryId: entry.id, entryTitle: entry.title, tripTitle: entry.trip.title,
      tripOwnerId: entry.trip.ownerId, authorId: user.id, text: comment.text,
      visibility: comment.visibility, parent: parentId ? { authorId: parentAuthorId } : null,
    });
    ```
    Only after `create` succeeded (not in the P2003 branch). Not awaited. The self/inactive checks live in the util, so the route stays thin.
  - [x] Outer catch: change `console.error("Failed to create comment", error)` to `console.error("Failed to create comment", describeSendFailure(error))` (as 18.3/18.4 did for mail-adjacent routes; a raw Prisma error can carry input).
  - [x] `runtime = "nodejs"` is already set (required: nodemailer). Do **not** touch GET's response, `DELETE /api/comments/[id]`, or the share route.
- [x] **Task 4: i18n** (AC: 6) — `src/utils/i18n.ts`, `email:` block next to `tripAccess` (EN ~line 429, DE ~line 1149). Suggested texts in *Dev Notes → Mail text*. Keys: `email.comment.newSubject`, `newBody`, `replySubject`, `replyBody`, `visibilityPublic`, `visibilityPrivate`, `someone`, `greetingFallback`. Extend the key list in `tests/utils/i18n.test.ts` if it enumerates email keys.
- [x] **Task 5: Privacy policy** (AC: 5)
  - [x] `src/utils/privacy-policy.ts`: add `"comments"` to `PRIVACY_ACTIVITY_IDS` **directly after `"tripContent"`**. `legalBasisEnvKey("comments")` → `SITE_PRIVACY_LEGAL_BASIS_COMMENTS` (derived, nothing else to register).
  - [x] `src/utils/i18n.ts` `legal.privacy.activities.comments` `{ title, what, why, where }` in EN and DE (texts in *Dev Notes → Privacy text*). Update `legal.privacy.activities.email.what`/`why` (EN + DE) to name the comment and reply mails.
  - [x] `.env.example`: add `SITE_PRIVACY_LEGAL_BASIS_COMMENTS=` after `..._TRIP_CONTENT=`, and add "comment and reply notices" to the `..._EMAIL` comment.
  - [x] `README.md` "Outgoing email": list the comment and reply mails; add a **Release note (Release 1 / Stories 19.1–19.4)**: set `SITE_PRIVACY_LEGAL_BASIS_COMMENTS` in the production `.env` **before** deploying, otherwise `/datenschutz` turns back to "not yet published"; run `npx prisma migrate deploy` (19.1 and 19.3 migrations); `NEXTAUTH_URL` must be the public URL for the entry links.
  - [x] `tests/utils/privacy-policy.test.ts` (~line 48) asserts the exact id list → add `"comments"`. `tests/components/privacy-policy-page.test.tsx` iterates the ids; check its fixture env sets every legal basis (it should derive from `PRIVACY_ACTIVITY_IDS`; if it lists them by hand, add the new one).
- [x] **Task 6: Tests** (AC: 1–6) — central `tests/`, run with `TZ=Europe/Berlin`
  - [x] **New `tests/api/entries/comments-notification.test.ts`** (own DB `file:./prisma/test-comments-notification.db`; copy the setup of `tests/api/entries/comments.test.ts`: `getToken` mock, `migrate deploy`, adapter, dynamic route import). `beforeEach`: `clearEmailOutbox()`, `vi.stubEnv("NEXTAUTH_URL", "https://blogs.example.test")`; `afterEach`: `vi.unstubAllEnvs()`. Positive cases `await vi.waitFor(() => expect(getEmailOutbox()).toHaveLength(1))`; negative cases flush with `await new Promise((r) => setTimeout(r, 50))`, then expect an empty outbox.
    - Viewer (`en`) writes a public comment on a trip owned by a `de` user → one mail to the owner, German; subject contains the entry title; body contains trip title, entry title, viewer name, the German public sentence, the comment text, exactly `https://blogs.example.test/entries/<entryId>`; no `/trips/share/`, no `token`.
    - Private comment → private sentence. Owner with `en` → English mail.
    - Contributor's and administrator's top-level comments → owner mail.
    - Owner comments on own trip → 201, no mail.
    - Trip owned by `"creator"` (seed the creator row as 19.1 tests do, `vi.stubEnv("CREATOR_EMAIL", …)`) → one German mail to `CREATOR_EMAIL`; with `CREATOR_EMAIL` blank → no mail, one fixed log line.
    - Inactive owner → no mail.
    - Owner replies to a viewer's (`de`) comment → exactly one mail, to the viewer, German, with reply text and entry link; **no** owner mail. Contributor replies → mail to the viewer names the contributor.
    - Owner replies below their own top-level comment → no mail. Reply to a comment of an inactive user → no mail.
    - Reply refused (viewer 403, bad parent 400) and validation errors → no mail.
    - `NEXTAUTH_URL` unset → 201, comment saved, no mail, one `console.error` with the fixed line.
    - Comment text and names containing `$&` and `{{url}}` render literally; an entry title with `\n` gives a subject without a line break.
  - [x] **New `tests/api/entries/comments-notification-failure.test.ts`**: the `vi.resetModules()` + `vi.doMock("…/src/utils/email", …)` pattern of `tests/api/trips/viewers-notification-failure.test.ts` with a rejecting `sendEmail` (error message containing an address). Assert: 201 with the same `data` shape as the happy path, comment in the DB; `sendEmail` called once with `to` = owner address; `console.error` called exactly once with `"comment-notice: comment mail not sent"`; the serialized log args contain none of: the address, owner/writer name, trip/entry title, comment text, `/entries/`, `blogs.example.test`.
  - [x] **New `tests/utils/comment-notice.test.ts`**: `buildEntryUrl` (unset, blank, invalid base → null; trailing slash/path base → `https://host/entries/<id>`; id with `/`/`?` encoded). `tests/utils/mail-template.test.ts` (or in the same file): `fillMailTemplate` one pass, unknown placeholder kept; `toHeaderValue`.
  - [x] Existing `tests/api/entries/comments.test.ts`, `tests/api/comments/delete-comment.test.ts`, share-comment tests and all 18.x mail tests stay green unchanged (comments.test.ts does not stub `NEXTAUTH_URL`; the "not set" log noise is acceptable, or stub it in its `beforeEach`).
  - [x] Run `TZ=Europe/Berlin npm test`, `npm run typecheck` (or `npx tsc --noEmit`), `npm run lint` (2 pre-existing errors in untouched files allowed), `npm run build`, `npm audit` from `travelblogs/`. No new dependencies, no migration.
  - [x] Leave AC 7 open in Completion Notes as "pending Tommy (Release 1 deploy)".

### Review Findings

- [x] [Review][Patch] Reply mail reaches a parent writer who no longer has access to the trip (revoked `TripAccess`): the reply text, private ones included, plus trip and entry title leak after revocation. Check `canViewTripAsUser(tripId, ownerId, writerId)` in `resolveParentWriter`; pass `tripId` in the input [travelblogs/src/utils/comment-notice.ts:70]
- [x] [Review][Patch] Reader text arrives unmarked in a mail from the site's own domain (phishing channel, more relevant once 19.5 opens registration): quote the comment/reply text line by line with `> ` so it is clearly the writer's words [travelblogs/src/utils/comment-notice.ts:128]
- [x] [Review][Patch] Privacy text: the Comments section does not say that the writer's name and comment text are handed to the operator's mail provider for the comment and reply mails (EN + DE) [travelblogs/src/utils/i18n.ts]
- [x] [Review][Patch] Mail fired before `serializeComments`; a failure there gives 500 for a saved and already mailed comment, so a client retry duplicates both. Fire the notice after serialization [travelblogs/src/app/api/entries/[id]/comments/route.ts:245]
- [x] [Review][Patch] `visibilityPrivate` says "only the trip's authors can see it", but the writer (and administrators) can too; align with the privacy text (EN + DE) [travelblogs/src/utils/i18n.ts:444]
- [x] [Review][Patch] README release note does not state that `NEXTAUTH_URL` must be the public URL for the entry links (Task 5) [travelblogs/README.md]
- [x] [Review][Patch] Test gaps: "stranger" asserts only `not.toBe(201)` (assert 403); no test that a contributor's reply below the owner's comment mails the owner; no reply-validation-error no-mail case; EN public sentence never asserted [travelblogs/tests/api/entries/comments-notification.test.ts:283]

## Dev Notes

### What exists and is reused (read these first)

| File | Today | This story |
|---|---|---|
| `src/app/api/entries/[id]/comments/route.ts` | `authorize` (401/403/404/403, DB-based; selects entry `id, tripId, trip.ownerId`); POST validates, handles replies (parent select `entryId, parentId, visibility`), creates, marker comment `// Story 19.4 sends …` right after `create` | Select titles + parent `authorId`; fire `startCommentNotice` at the marker; safe catch log |
| `src/utils/trip-access-notice.ts` | `buildTripUrl`, `shouldNotifyTripAccess`, private `fillTemplate`, `sendTripAccessNotice`, `startTripAccessNotice` | Uses the moved helpers; behavior unchanged. **The pattern to copy** |
| `src/utils/email.ts` | `sendEmail` (outbox outside production, throws on failure), `describeSendFailure` (redacts addresses), `getEmailOutbox`, `clearEmailOutbox` | Reuse; do not change |
| `src/utils/account-token.ts` | exported `isCreatorAccount({ id, email })` (`id === "creator"` or `CREATOR_EMAIL` match, case-insensitive) | Reuse |
| `src/utils/default-creator.ts` | `ensureDefaultCreator` creates the `"creator"` row (email = `CREATOR_EMAIL`, name "Default creator", `preferredLanguage` default `de`) | Do not use the row's name in mails ("Default creator" is a placeholder; use `email.comment.someone`) |
| `src/utils/privacy-policy.ts` | `PRIVACY_ACTIVITY_IDS` (10 ids), derived `SITE_PRIVACY_LEGAL_BASIS_*`, all-or-nothing publish gate | Add `comments` |
| `src/components/legal/privacy-policy-content.tsx` | Renders every id from `PRIVACY_ACTIVITY_IDS` with `title/what/why/where` (+ optional `pages`) | No change expected |
| `src/proxy.ts` | `/entries/*` protected, redirect to sign-in with `callbackUrl` | No change |

### Rules worth repeating
- **Fire-and-forget with `.catch`**, never `await` in the route, never `after()` (18.2/18.4 decision; `server.js` keeps background promises alive).
- **One-pass template fill with a function replacement** (18.3 review: `$&`; and comment text is user input that may contain `{{url}}`).
- **Headers without line breaks**: titles and names go through `toHeaderValue` in the subject.
- **Logs**: fixed strings + `describeSendFailure(error)` only.
- **Access decided from the DB**, not the JWT (19.1 review): the recipient's `isActive` and `preferredLanguage` come from the row.
- **The env creator** has id `"creator"`; its row exists once it has written a comment (`ensureDefaultCreator`) but may not exist when it is only the trip owner. That is why the owner branch uses `CREATOR_EMAIL` directly for `tripOwnerId === "creator"`.
- **Private text in mail is fine**: the owner may read every comment on the trip; the parent writer may read the replies to their own comments (19.3 review decision).

### Who gets what
| Event | Recipient | Language | Skipped when |
|---|---|---|---|
| Top-level comment | trip owner | owner's `preferredLanguage`; env creator → `de` at `CREATOR_EMAIL` | writer is the owner; owner missing/inactive; `CREATOR_EMAIL` unset for a creator-owned trip |
| Reply | writer of the parent comment | their `preferredLanguage` | replier is that writer; writer inactive/missing or env creator |
| Any | — | — | `NEXTAUTH_URL` unset/invalid; request failed before `create` |

Open question for Tommy (default chosen, easy to change): replies by a contributor do **not** mail the owner. Release 1 keeps it to the two mails of decision 5.

### Mail text (suggested; Tommy may reword)

- **EN newSubject:** `New comment on "{{entry}}" from {{actor}}`
- **EN newBody:**
  ```
  Hello {{name}},

  {{actor}} has commented on the entry "{{entry}}" of your trip "{{trip}}". {{visibility}}

  {{text}}

  Open the entry to read or reply:

  {{url}}

  You get this email because you own this trip on TravelBlogs.
  ```
- **EN visibilityPublic:** `The comment is visible to everyone who can see the entry.`
- **EN visibilityPrivate:** `The comment is private: only the trip's authors can see it.`
- **EN replySubject:** `{{actor}} replied to your comment on "{{entry}}"`
- **EN replyBody:**
  ```
  Hello {{name}},

  {{actor}} has replied to your comment on the entry "{{entry}}" of the trip "{{trip}}":

  {{text}}

  Open the entry:

  {{url}}

  You get this email because you commented on this entry on TravelBlogs.
  ```
- **EN someone:** `Someone`; **EN greetingFallback:** `there` (→ "Hello there,")
- **DE newSubject:** `Neuer Kommentar zu „{{entry}}“ von {{actor}}`
- **DE newBody:**
  ```
  Hallo {{name}},

  {{actor}} hat den Eintrag „{{entry}}“ deiner Reise „{{trip}}“ kommentiert. {{visibility}}

  {{text}}

  Zum Eintrag, zum Lesen oder Antworten:

  {{url}}

  Du erhältst diese E-Mail, weil dir diese Reise bei TravelBlogs gehört.
  ```
- **DE visibilityPublic:** `Der Kommentar ist für alle sichtbar, die den Eintrag sehen können.`
- **DE visibilityPrivate:** `Der Kommentar ist privat: Nur die Autoren der Reise können ihn sehen.`
- **DE replySubject:** `{{actor}} hat auf deinen Kommentar zu „{{entry}}“ geantwortet`
- **DE replyBody:**
  ```
  Hallo {{name}},

  {{actor}} hat auf deinen Kommentar zum Eintrag „{{entry}}“ der Reise „{{trip}}“ geantwortet:

  {{text}}

  Zum Eintrag:

  {{url}}

  Du erhältst diese E-Mail, weil du diesen Eintrag bei TravelBlogs kommentiert hast.
  ```
- **DE someone:** `Jemand`; **DE greetingFallback:** `zusammen` (→ "Hallo zusammen,"). Used only when the recipient has no usable name (the env creator).

### Privacy text (suggested; facts must match the code)

- **EN comments.title:** `Comments`
- **EN comments.what:** `The text of a comment, whether it is public or private, when it was written and which account wrote it; for a reply also the comment it answers.`
- **EN comments.why:** `So that readers with an account can give the authors tips and ask questions on an entry, and the authors can answer.`
- **EN comments.where:** `Held in this site's own database. A public comment is visible to everyone who can see the entry, including readers of an active share link (with the writer's name, never the email address). A private comment is visible only to its writer, the trip owner, the trip's contributors and administrators; a reply has the visibility of the comment it answers. Comments are kept until their writer, the trip owner or an administrator deletes them, or until the entry, the trip or the writer's account is deleted; deleting a comment deletes its replies. The trip owner is emailed each new comment, and a writer is emailed each reply to their comment (see Emails from this site).`
- **EN email.what (updated):** `Your email address and the content of the message: password-reset links, invitations to set up an account, notices that you were given access to a trip, and notices of new comments on your trips and of replies to your comments, including the comment text.`
- **EN email.why (updated):** `To let account holders recover and set up their account, to tell them about trips shared with them, and to let them know about comments and replies. Only people with an account receive mail; readers of a share link never do.`
- **DE:** same content, "du"-tone as the existing DE privacy block (look at the neighbouring `tripContent`/`email` DE texts for terminology: "Konto", "Teilen-Link", "Administratoren").

### Previous story intelligence
- **18.4:** fire-and-forget + `.catch`, three tests files layout (route happy, route failure with `vi.doMock`, util unit), review asked to (a) assert the status even in "no mail" tests, (b) assert that the mocked `sendEmail` was really called in the failure test, (c) cover the German variant of every optional sentence. Apply all three here.
- **18.3:** `describeSendFailure` for Prisma errors in mail-adjacent routes; German quotes `„…“`.
- **19.1–19.3:** access from the DB; env creator id `"creator"`; full suite green only with `TZ=Europe/Berlin`; `npm run lint` has 2 pre-existing errors; local `prisma/dev.db` needs `npx prisma migrate deploy` for the 19.1/19.3 migrations. 19.3 review: the asker sees replies to their own comments — that is what makes the reply mail meaningful for private questions.
- Pre-existing 5 s timeout flakes under load (`change-password`, `backfill-image-compression`, `edit-trip-page-map`): re-run alone before calling a failure a regression.

### Deployment (Release 1 = 19.1–19.4)
1. Production `.env`: add `SITE_PRIVACY_LEGAL_BASIS_COMMENTS` **before** deploying (otherwise `/datenschutz` shows "not yet published"). `NEXTAUTH_URL` is already the public URL (18.2).
2. Usual process: stop → `git pull` → `scripts/deploy.sh` → `npx prisma migrate deploy` (19.1 comment table, 19.3 index) → start.

### Project Structure Notes
- New: `src/utils/mail-template.ts`, `src/utils/comment-notice.ts`, `tests/api/entries/comments-notification.test.ts`, `tests/api/entries/comments-notification-failure.test.ts`, `tests/utils/comment-notice.test.ts` (+ optional `tests/utils/mail-template.test.ts`).
- Modified: `src/utils/trip-access-notice.ts` (helpers moved), `src/app/api/entries/[id]/comments/route.ts`, `src/utils/i18n.ts`, `src/utils/privacy-policy.ts`, `.env.example`, `README.md`, `tests/utils/privacy-policy.test.ts` (+ page test if needed), `tests/utils/i18n.test.ts` (if it lists keys).
- Not modified: `prisma/schema.prisma` (no migration), `src/proxy.ts`, UI components, `DELETE /api/comments/[id]`, share routes.
- Conventions: `utils/` not `lib/`, kebab-case files, central `tests/`, `{ data, error }` envelope unchanged.

### References
- [Source: _bmad-output/planning-artifacts/epics.md#Story 19.4: Comment and Reply Notifications]
- [Source: _bmad-output/planning-artifacts/sprint-change-proposal-2026-12-22.md] decisions 5, D-B; release plan; FR50, FR51
- [Source: _bmad-output/implementation-artifacts/18-4-notify-users-when-added-to-a-trip.md] pattern, review findings
- [Source: _bmad-output/implementation-artifacts/19-3-reply-to-and-delete-comments.md] reply path, visibility rule for the asker
- [Source: _bmad-output/implementation-artifacts/17-2-add-privacy-policy-page.md] configuration pattern
- [Source: _bmad-output/project-context.md]
- [Source: travelblogs/src/app/api/entries/[id]/comments/route.ts, src/utils/trip-access-notice.ts, src/utils/email.ts, src/utils/account-token.ts, src/utils/default-creator.ts, src/utils/privacy-policy.ts, src/proxy.ts, README.md "Outgoing email", .env.example]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Red first: `mail-template` (module missing), route notifications (11/17 failing before the util existed), privacy inventory (exact id list), then green.
- `TZ=Europe/Berlin npm test`: 145 files, 1495 passed, 1 skipped.
- `npm run typecheck` clean; `npm run build` OK; `npm run audit` 0 vulnerabilities.
- `npm run lint`: only the 2 pre-existing errors in untouched files; ESLint on every changed source/test file is clean.

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created (2026-12-22).
- New `src/utils/mail-template.ts` (`fillMailTemplate`, `toHeaderValue`, `buildAppUrl`); `trip-access-notice.ts` uses it, `buildTripUrl` unchanged; all 18.4 tests green without changes.
- New `src/utils/comment-notice.ts`: `buildEntryUrl`, `sendCommentNotice`, `startCommentNotice`. Top-level comment → trip owner (skip own comment, missing/inactive owner); creator-owned trip → `CREATOR_EMAIL` in German with "Hallo zusammen," (skip + one fixed log line when unset). Reply → writer of the parent (skip self-reply, inactive or env-creator writer); no owner mail for replies. Writer name from the DB, "Someone"/"Jemand" for the env creator or a missing row. One-pass templates, whitespace-collapsed subject values. Three fixed `console.error` strings; the failure line adds only `describeSendFailure(error)`.
- `POST /api/entries/[id]/comments`: selects entry and trip titles and the parent's `authorId`; fires `void startCommentNotice(...)` after a successful create (not awaited, not on the P2003 path); outer catch logs `describeSendFailure(error)`. GET response unchanged.
- i18n: `email.comment.*` (8 keys) in EN and DE ("du", „…“).
- Privacy: new activity `comments` after `tripContent` (needs `SITE_PRIVACY_LEGAL_BASIS_COMMENTS`), EN/DE texts covering what, who sees it, retention and the mails; `email` activity names the comment and reply mails. DE follows the existing formal "Sie" tone of the privacy page (not "du"). `.env.example` and README (comment notices + Release 1 note) updated.
- Tests: `tests/utils/mail-template.test.ts` (5), `tests/utils/comment-notice.test.ts` (3), `tests/api/entries/comments-notification.test.ts` (17), `tests/api/entries/comments-notification-failure.test.ts` (1, asserts `sendEmail` was called and nothing sensitive is logged), privacy inventory/gap test and 3 page tests.
- **Before deploying Release 1:** set `SITE_PRIVACY_LEGAL_BASIS_COMMENTS` in the production `.env`, then `npx prisma migrate deploy` after `scripts/deploy.sh`.
- **AC 7 (production acceptance): pending Tommy (Release 1 deploy).**

### File List

- travelblogs/src/utils/mail-template.ts (new)
- travelblogs/src/utils/comment-notice.ts (new)
- travelblogs/src/utils/trip-access-notice.ts (modified)
- travelblogs/src/app/api/entries/[id]/comments/route.ts (modified)
- travelblogs/src/utils/i18n.ts (modified)
- travelblogs/src/utils/privacy-policy.ts (modified)
- travelblogs/.env.example (modified)
- travelblogs/README.md (modified)
- travelblogs/tests/utils/mail-template.test.ts (new)
- travelblogs/tests/utils/comment-notice.test.ts (new)
- travelblogs/tests/api/entries/comments-notification.test.ts (new)
- travelblogs/tests/api/entries/comments-notification-failure.test.ts (new)
- travelblogs/tests/utils/privacy-policy.test.ts (modified)
- travelblogs/tests/components/privacy-policy-page.test.tsx (modified)
- _bmad-output/implementation-artifacts/19-4-comment-and-reply-notifications.md (modified)
- _bmad-output/implementation-artifacts/sprint-status.yaml (modified)

## Change Log

- 2026-12-22: Story 19.4 implemented: new-comment mail to the trip owner (env creator via `CREATOR_EMAIL`, German), reply mail to the comment's writer, fire-and-forget with safe logging, shared mail-template helpers, privacy-policy Comments section and updated Emails section, README release note. Status → review.
- 2026-12-22: Code review: 7 patches applied (no reply mail to a writer who lost trip access; reader text quoted with `> `; privacy Comments section names the mail provider; notice fired after serialization; private-visibility sentence includes the writer; README `NEXTAUTH_URL` note; test gaps closed: 403 for outsiders, contributor reply mails the owner, reply validation error sends nothing, EN public sentence), 16 dismissed. Full suite 1500 passed. Status → done (AC 7 production check pending Tommy).
