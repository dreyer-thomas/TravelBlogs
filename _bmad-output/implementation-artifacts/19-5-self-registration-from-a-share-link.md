---
baseline_commit: a7880ec0871c25c1126be710e93f9f429f63da8d
---

# Story 19.5: Self-Registration from a Share Link

Status: done

<!-- Ultimate context engine analysis completed - comprehensive developer guide created -->

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a visitor with a trip's share link,
I want to create my own account and become a viewer of that trip immediately,
so that I can comment without waiting for the operator.

**FRs covered:** FR52 (register from a share link, confirm by mail, become viewer without admin approval), FR53 (signed-in user joins via share link). **Decisions:** 4 (no approval queue; address confirmed by the set-password mail), 7 (existing accounts get access after signing in), D-G (revoked/regenerated link stops registration; granted access stays). **NFRs:** registration only through a valid share link; no enumeration (same response and timing for new and existing addresses); mail flows never log addresses, names, links, tokens or bodies (18.1 AC 4).
**Origin:** Tommy with John (PM), 2026-12-22. See [sprint-change-proposal-2026-12-22.md](../planning-artifacts/sprint-change-proposal-2026-12-22.md).
**Epic:** 19. **Release 2 = 19.5 + 19.6.** Story 19.6 is **done but deliberately uncommitted** (Tommy, 2026-12-22): its changes are in the working tree (schema fields `User.selfRegistered` / `User.registeredViaTripId`, migration `20261222210000_add_user_self_registration`, admin badge, privacy text). **Do not commit, stash or discard them separately.** At the end of this story commit 19.5 and 19.6 together.
**Builds on:** 18.2 (`AccountToken`, `/set-password`, `redeemAccountToken`, fire-and-forget + no-enumeration pattern of `POST /api/password-resets`), 18.3 (pending account: `invitationPending`, random password hash, `sendInvitation` token ordering), 19.2 (share comment section with `viewer` state `anonymous | member | signedIn`), 19.6 (marker fields, admin list, privacy text).

## Acceptance Criteria

1. **Register.** **Given** I am not signed in and open a valid share link, **then** the share trip page and every share entry page offer "Create account" (trip page: a small prompt below the back link; entry page: in the comment section next to "Sign in"). It leads to `/trips/share/<token>/register`, a form with name and email. **When** I submit, **then** I see "Check your email" and receive a mail in the language I am using (the UI locale at submit time) with a link valid for **7 days** to `/set-password?token=…`. An invalid/revoked share token shows the normal share "not found" page (register page) or `404 NOT_FOUND` (API).
2. **Confirm and join.** **Given** I open the link and set a password (min. 8 characters) twice, **then** in one transaction: my account becomes active (`invitationPending = false`), role `viewer`, `selfRegistered = true`, `registeredViaTripId = <trip>`, and a `TripAccess` (viewer, `canContribute = false`) for that trip exists. I am sent to `/sign-in?registrationConfirmed=1&callbackUrl=/trips/<tripId>`, see "Your account is ready…", and after signing in land on the trip. No administrator action is required. Before confirming: no sign-in possible, no `TripAccess`.
3. **Address already has an account.** **Given** the email belongs to an active, set-up account, **then** the screen shows the same "Check your email" message, no second account is created, and that address receives one mail (in the account's `preferredLanguage`, greeting the account's stored name — never the typed one) saying an account exists, with a link `${NEXTAUTH_URL}/sign-in?callbackUrl=/trips/share/<token>` to sign in and join (AC 4). For an inactive account, the env creator's address (`CREATOR_EMAIL`) or an admin-invited account whose invitation is still open, **no mail** is sent; the response is still identical.
4. **Join while signed in.** **Given** I am signed in and open a share link of a trip I cannot yet access (`getShareViewerState` → `signedIn`), **then** the share trip page and the share entry comment section show "Join this trip"; choosing it calls `POST /api/trips/share/<token>/join`, which adds viewer access and takes me to the trip (from an entry page: to `/entries/<entryId>`, where I can comment). Members (`member`) see no join prompt. Joining is idempotent (already a member → 200, no duplicate row). Joining does not set `selfRegistered`.
5. **Revoked link.** **Given** the share link has been revoked or regenerated, **then** registering and joining through the old token answer `404`; an unused registration link created through it no longer works (`/set-password` shows the invalid-link state, redeem returns `TOKEN_INVALID`); access already granted stays.
6. **No enumeration, never blocks.** The registration API answers `200 { data: { accepted: true }, error: null }` for every well-formed request with a valid share token, **before** looking up the address; lookup, token creation and mail run detached (not awaited). Same body and status for new, existing, inactive, pending and creator addresses. A failed send never changes the response; it logs one fixed line + `describeSendFailure(error)`.
7. **Unconfirmed registrations are cleaned up and disclosed.** A pending self-registered account whose signup links have all expired (older than 7 days, no unused unexpired signup token) is deleted automatically; the purge runs (detached, errors logged with a fixed line) on every registration request and when an administrator loads `GET /api/users`. The privacy text (`account.where`, EN + DE) states this (deferred item from the 19.6 review).
8. **Bilingual, safe.** All new UI and mail strings in EN and DE (DE UI/mails with "du" and „…“; DE privacy text formal "Sie"). Plain-text mails. The i18n parity test stays green.
9. **Production acceptance (Tommy, manual, Release 2 deploy).** Register a test address through a share link → mail → set password → sign in → lands on the trip, can comment; admin list shows "Self-registered via <trip>". Register again with an existing address → "account exists" mail. Regenerate the share link → an unused registration link stops working; the test account keeps access. Signed in as another user without access → "Join this trip" works. `/datenschutz` still "published".

**Out of scope (do not build):** approval queue, captcha, IP rate limiting (epic non-goal; only the per-address mail throttle reused from 18.2, see Task 3); open sign-up without a share link; choosing a password in the registration form; mails to the owner about new readers; notifications on join (no 18.4 trip-access mail for self-service); changing 18.3 admin invitations except the resend guard (Task 6).

## Tasks / Subtasks

- [x] **Task 1: Schema** (AC: 1, 2, 5)
  - [x] `enum AccountTokenType { reset invite signup }`; `model AccountToken`: add `tripId String?` + `trip Trip? @relation(fields: [tripId], references: [id], onDelete: Cascade)` and `@@index([tripId])`; `model Trip`: `accountTokens AccountToken[]`. Deleting a trip deletes its open signup tokens.
  - [x] `npx prisma migrate dev --create-only --name add_signup_token`, then **rename the folder to `20261222220000_add_signup_token`** (Prisma stamps a clock time that can sort before `20261222210000_add_user_self_registration` — happened in 19.6). Inspect the SQL (AccountToken table redefinition copies all columns, recreates `AccountToken_tokenHash_key` and `AccountToken_userId_type_idx`). `migrate deploy` on `prisma/dev.db`, `prisma generate`.
  - [x] `ACCOUNT_TOKEN_TTL_MS.signup = 7 days` in `src/utils/account-token.ts`.
- [x] **Task 2: Token validity for `signup`** (AC: 2, 5) — `src/utils/account-token.ts`
  - [x] `createAccountToken(userId, type, options?: { tripId?: string })` stores `tripId` (signup only).
  - [x] Treat `signup` like `invite` in `isStaleInvite` (only valid while `invitationPending`).
  - [x] New check `isSignupLinkCurrent(tx|prisma, token: { tripId, createdAt })`: a `TripShareLink` for `tripId` exists and `shareLink.createdAt <= token.createdAt`. Regenerate sets `createdAt = now` and revoke deletes the row (`src/app/api/trips/[id]/share-link/route.ts` `rotateShareLink`/`revokeShareLink`), so both kill older signup tokens without touching the share-link route. A signup token with `tripId === null` is invalid.
  - [x] `findUsableAccountToken`: select `tripId, createdAt`; for `signup` also require `isSignupLinkCurrent`. Return `tripId` too.
  - [x] `redeemAccountToken`: inside the existing transaction, after the claim, load `type, tripId, createdAt, user`; for `signup`: `isSignupLinkCurrent(tx, …)` else `TokenRejected`; update the user with `{ passwordHash, mustChangePassword: false, invitationPending: false, selfRegistered: true, registeredViaTripId: tripId }`; `tx.tripAccess.upsert({ where: { tripId_userId }, create: { tripId, userId, canContribute: false }, update: {} })`. Other types unchanged. Return `{ ok: true, type, tripId: type === "signup" ? tripId : null }`.
  - [x] `POST /api/account-tokens/redeem`: return `data: { type, tripId }` (tripId only for signup). Existing 18.2/18.3 tests must stay green (they assert `data.type`; check none uses `toEqual` on `data` — adjust if so).
  - [x] `src/utils/password-reset.ts` `requestPasswordReset`: also return silently for `invitationPending && selfRegistered` accounts (otherwise a reset link would activate a registration without trip access and bypass AC 5). Select the two fields.
- [x] **Task 3: Registration util + API** (AC: 1, 3, 6, 7) — new `src/utils/self-registration.ts`, new `src/app/api/trips/share/[token]/registrations/route.ts`
  - [x] Route `POST`, `runtime = "nodejs"`. Zod `.strict()`: `name` trim 1–100, `email` trim, valid, lowercased, `language` `"de" | "en"` (default `"de"`). 400 `INVALID_JSON` / `VALIDATION_ERROR` (translated on the client). Look up `TripShareLink` by token (`select: { tripId, createdAt, trip: { select: { title } } }`); missing → `404 NOT_FOUND "Share link not found."`. Then `startSelfRegistration({ tripId, shareToken, name, email, language })` (fire-and-forget) and answer `200 { data: { accepted: true }, error: null }`. The session is ignored. Response headers: `Cache-Control: no-store`.
  - [x] `requestSelfRegistration(input)` (throws on send failure) and `startSelfRegistration(input)` = `.catch(e => console.error("self-registration: registration mail not sent", describeSendFailure(e)))`, returning the caught promise (tests await it). First `void purgeExpiredSelfRegistrations()` (own `.catch` with fixed line `"self-registration: purge failed"` + `describeSendFailure`).
  - [x] Per-address throttle (the 18.2 rule, `PASSWORD_RESET_THROTTLE_MS` = 5 min, reuse the constant): module-level `Map<email, timestamp>` pruned on each call; a second request for the same address within 5 min sends nothing. Document that it is per process (single server).
  - [x] `buildSetPasswordUrl("probe") === null` → fixed line `"self-registration: NEXTAUTH_URL not set; registration mail not sent"`, return.
  - [x] Decide by the row for `email` (and `isCreatorAccount({ id: "", email })` for `CREATOR_EMAIL` without a row → no mail):
    - **No row:** create `User { email, name, role: "viewer", passwordHash: hash(random 32 bytes, 12), invitationPending: true, preferredLanguage: language, selfRegistered: true, registeredViaTripId: tripId }` (P2002 race → treat as existing, return). Token `createAccountToken(id, "signup", { tripId })`; mail `email.registration.*` in `language` with `{{name}}` (typed name), `{{trip}}`, `{{url}}`. On send failure delete the token **and** the just-created user (nothing to keep), rethrow.
    - **Pending self-registration** (`invitationPending && selfRegistered`, active): new signup token for this trip, mail as above in `language`, greeting the stored name. Keep older tokens (they expire). On failure delete only the new token.
    - **Active, set-up account** (not pending, active, not creator): mail `email.registrationExists.*` in the row's `preferredLanguage`, `{{name}}` = stored name, `{{trip}}`, `{{url}}` = `buildAppUrl("/sign-in?callbackUrl=" + encodeURIComponent("/trips/share/" + shareToken))` (from `src/utils/mail-template.ts`; null → skip line as above). No token.
    - **Inactive, env creator, admin-invited pending** (`invitationPending && !selfRegistered`): return silently.
  - [x] Templates through `fillMailTemplate` (one pass, function replacement); subject values through `toHeaderValue`. Never log input, address, name, title, link, token.
  - [x] `purgeExpiredSelfRegistrations()`: `prisma.user.deleteMany({ where: { selfRegistered: true, invitationPending: true, createdAt: { lt: now - 7d }, accountTokens: { none: { type: "signup", usedAt: null, expiresAt: { gt: now } } } } })`. Cascades remove their tokens. Also call it at the start of `GET /api/users` (`src/app/api/users/route.ts`), **awaited** (admin only, cheap) so the list never shows stale rows, inside its own try/catch (fixed log line) so a purge failure never breaks the list.
- [x] **Task 4: Join API** (AC: 4, 5) — new `src/app/api/trips/share/[token]/join/route.ts`
  - [x] `POST`, `runtime = "nodejs"`. `getToken` → no `sub` → `401 UNAUTHORIZED`. `ensureActiveAccount(sub)` false → `403 FORBIDDEN`. Share link by token → missing `404 NOT_FOUND`. Trip `ownerId`; if `canViewTripAsUser(tripId, ownerId, sub)` (from `src/utils/comments.ts` / trip-access) → `200 { data: { tripId, joined: false } }`. Else, for `sub === "creator"` call `ensureDefaultCreator()` first (FK to `User`), then `prisma.tripAccess.create({ tripId, userId: sub, canContribute: false })` (P2002 → treat as joined: false) → `200 { data: { tripId, joined: true } }`. Does not change `selfRegistered`. No mail. Error log `describeSendFailure`.
  - [x] `mustChangePassword` users are already redirected by the proxy for non-allowed APIs; no change.
- [x] **Task 5: Pages and UI** (AC: 1, 2, 4)
  - [x] `src/proxy.ts` `publicTripEntryView`: allow `segments.length === 4 && segments[3] === "register"` (exact match; memory: new `/trips/share/[token]/*` routes must be allowlisted). Extend `tests/api/auth/proxy.test.ts`.
  - [x] New page `src/app/trips/share/[token]/register/page.tsx` (server, `dynamic = "force-dynamic"`, metadata `robots: noindex`, `referrer: "no-referrer"`): share link by token via Prisma (`select trip.title`); missing → `notFound()` (uses the existing share `not-found.tsx`). Signed in (`getServerSession`) → `redirect("/trips/share/<token>")`. Renders `RegisterForm`.
  - [x] New `src/components/account/register-form.tsx` (client, styled like `set-password-form.tsx`): heading "Create an account" + "to read and comment on „<trip>“", fields name, email, submit; posts `{ name, email, language: locale }` (`useTranslation().locale`). Success → replace the form with "Check your email" + explanation (link valid 7 days, check spam). 400 → translated validation text; 404 → "This share link is no longer valid."; other → generic error. Link "Already have an account? Sign in" → `/sign-in?callbackUrl=/trips/share/<token>`.
  - [x] Shared server helper: move `resolveShareViewer` from `src/app/trips/share/[token]/entries/[entryId]/page.tsx` into `src/utils/comments.ts` (or new `src/utils/share-viewer.ts`, server-only) and use it on both the entry page and `src/app/trips/share/[token]/page.tsx` (needs `data.trip.id`).
  - [x] New client component `src/components/trips/share-join-prompt.tsx` `({ token, viewer, redirectTo? })`: `anonymous` → text "Want to comment? Create an account or sign in." with buttons "Create account" (`/trips/share/<token>/register`) and "Sign in" (`/sign-in?callbackUrl=…`); `signedIn` → "You are signed in but not yet a reader of this trip." + button "Join this trip" (POST join; success → `router.push(redirectTo ?? "/trips/" + tripId)`; 404 → "This share link is no longer valid."; other → error text; button disabled while pending); `member` → nothing.
  - [x] `TripOverview` (`src/components/trips/trip-overview.tsx`): optional `headerSlot?: ReactNode` rendered right after the back link, before the main section; the share trip page passes `<ShareJoinPrompt token viewer />`. Other callers unchanged.
  - [x] `SharedEntryComments`: `anonymous` keeps "Sign in" and adds "Create account" (`comments.shareSignInPrompt` → "Sign in or create an account to comment."); `signedIn` shows the join button (reuse `ShareJoinPrompt` with `redirectTo = /entries/<entryId>`). `member` unchanged.
  - [x] `/set-password` page: `usable.type === "signup"` → heading `auth.confirmRegistrationTitle`, description `auth.confirmRegistrationDescription`. `SetPasswordForm`: on success with `type === "signup"` and a `tripId` → `router.replace("/sign-in?registrationConfirmed=1&callbackUrl=" + encodeURIComponent("/trips/" + tripId))`.
  - [x] Sign-in page (`src/app/sign-in/page.tsx`): `registrationConfirmed=1` → success banner `auth.registrationConfirmed` like `invitationAccepted`.
- [x] **Task 6: Admin guard for resend** (AC: 2) — `src/app/api/users/[id]/invitations/route.ts`, `user-list.tsx`
  - [x] Resending an admin invitation to a pending **self-registered** account would activate it via an `invite` token without trip access. Refuse with `409 "SELF_REGISTERED"` ("This account registered itself; it confirms through its own link.") and hide the resend button when `user.selfRegistered`. Show the existing "Invitation pending" badge as is (combined with 19.6's "Self-registered" badge it reads as "not yet confirmed").
- [x] **Task 7: i18n** (AC: 8) — `src/utils/i18n.ts` (EN + DE)
  - [x] `register.*`: `title`, `subtitle` ("to read and comment on „{{trip}}“"), `name`, `email`, `submit`, `submitting`, `checkEmailTitle`, `checkEmailBody`, `haveAccount`, `signIn`, `nameRequired`, `emailInvalid`, `linkInvalid`, `failed`.
  - [x] `share.join.*`: `anonymousPrompt`, `createAccount`, `signIn`, `signedInPrompt`, `joinButton`, `joining`, `linkInvalid`, `failed`.
  - [x] `comments.shareSignInPrompt` updated; `comments.shareCreateAccount`.
  - [x] `auth.confirmRegistrationTitle`, `auth.confirmRegistrationDescription`, `auth.registrationConfirmed`.
  - [x] `email.registration.{subject, body}`, `email.registrationExists.{subject, body}` (texts in Dev Notes).
  - [x] `admin.invitationSelfRegistered` if the list surfaces the 409 (it should not, the button is hidden).
- [x] **Task 8: Privacy text** (AC: 7) — `legal.privacy.activities.account.where` EN + DE: add after the retention sentence: EN "A registration that is not confirmed within 7 days is deleted automatically; the deletion runs whenever the site handles a registration or an administrator opens the user list." DE „Eine Registrierung, die nicht innerhalb von 7 Tagen bestätigt wird, wird automatisch gelöscht; die Löschung läuft, sobald die Seite eine Registrierung bearbeitet oder ein Administrator die Benutzerliste öffnet.“ Check that the 19.6 texts (account `what/why`, email `what/why/where`) still match the implementation exactly; adjust if anything differs (e.g. the "account exists" mail).
- [x] **Task 9: Tests** (all ACs) — central `tests/`, `TZ=Europe/Berlin`
  - [x] `tests/api/trips/self-registration.test.ts` (own DB `file:./prisma/test-self-registration.db`, pattern of `tests/api/auth/password-resets.test.ts`; await `startSelfRegistration` directly or `vi.waitFor` on the outbox):
    - New address (`en` locale) → 200 `{accepted:true}`; one English mail to the address with `/set-password?token=`, trip title, typed name; user pending, `selfRegistered`, `registeredViaTripId`, role viewer; **no** `TripAccess`; `validateCredentials` fails.
    - Redeem the token → 200 `data.type === "signup"`, `data.tripId`; user active, `TripAccess` viewer exists; sign-in works; token used.
    - German locale → German mail.
    - Existing active account → identical response body; no new user; one "account exists" mail in the account's language with stored name (typed name absent) and `/sign-in?callbackUrl=%2Ftrips%2Fshare%2F<token>`; no token.
    - Inactive account, `CREATOR_EMAIL` (no row), admin-invited pending → identical response, no mail.
    - Pending self-registration again → new signup token + mail; throttle: second request within 5 min → no second mail (reset the throttle map between tests, e.g. export a `resetSelfRegistrationThrottleForTests` or use distinct addresses + fake timers).
    - Invalid token → 404; validation errors 400; unknown key 400.
    - Regenerate share link (update `createdAt`) → `findUsableAccountToken` null, redeem `TOKEN_INVALID`, no `TripAccess`; revoke (delete) → same; trip deleted → token gone (cascade).
    - Send failure (`vi.doMock` email, pattern of `tests/api/users/create-user-mail-failure.test.ts` / `viewers-notification-failure.test.ts`) → 200 unchanged; new user and token removed; exactly one `console.error` with the fixed line; logs contain no address, name, title, link, token.
    - `NEXTAUTH_URL` unset → no user, no mail, fixed log line.
    - Purge: a pending self-registered user created 8 days ago with only an expired token is deleted on the next registration and on `GET /api/users`; one with a live token or < 7 days old stays; a pending **admin-invited** user is never purged.
  - [x] `tests/api/trips/share-join.test.ts`: 401 anonymous; 404 bad token; viewer without access → 200 `joined: true`, `TripAccess` created, `selfRegistered` unchanged; second call → `joined: false`, one row; owner/admin/member → `joined: false`; inactive → 403; revoked link → 404 and existing access stays.
  - [x] `tests/api/auth/account-token-redeem.test.ts`: existing reset/invite cases green; add: signup redeem sets marker + access; reset for a pending self-registered account is not sent (`tests/utils/password-reset.test.ts`).
  - [x] Admin resend: `tests/api/users/resend-invitation.test.ts` → 409 `SELF_REGISTERED`; `user-list.test.tsx` → no resend button for a pending self-registered row.
  - [x] Components: `register-form` (submit sends locale, success state, 404/400 texts), `share-join-prompt` (three viewer states, join POST + navigation, error), `shared-entry-comments` (create-account link, join button for `signedIn`), `set-password-form` (signup redirect), sign-in banner, `trip-overview` `headerSlot` rendered, share trip/entry page tests updated for the viewer helper move.
  - [x] Privacy page test: `account.where` mentions the 7-day deletion (EN + DE).
  - [x] Run `TZ=Europe/Berlin npm test`, `npm run typecheck`, `npm run lint` (2 pre-existing errors allowed), `npm run build`, `npm run audit` from `travelblogs/`. No new dependencies.
- [ ] **Task 10: Docs and commit** (AC: 9)
  - [x] README: extend the Release 2 note (two migrations: 19.6 + this one; new public page `/trips/share/<token>/register`; registration mails; post-deploy check = AC 9). "Outgoing email" section: list the registration and "account exists" mails.
  - [ ] Commit **19.5 and 19.6 together** (one or two commits, but in the same push), message style `feat: … (Stories 19.5, 19.6)`; include both story files and `sprint-status.yaml`. Only when Tommy asks to commit.
  - [x] Leave AC 9 open in Completion Notes as "pending Tommy (Release 2 deploy)".

### Review Findings

- [x] [Review][Decision] Typed name is mailed verbatim to any address — **Resolved (Tommy): greet neutrally; typed name only stored as account name** → patch. Anyone with a share link can put up to 100 characters of their own text (e.g. a phishing line or URL) into "Hello {{name}}" of a mail sent from the site's domain to any address (once per address per 5 min). Options: keep the typed name (only block control characters, see patch) or greet neutrally in the registration mail and use the typed name only as the stored account name.
- [x] [Review][Decision] Pending registrant with links for several trips joins only one — **Resolved (Tommy): grant all trips with an unused, unexpired signup link whose share link is still current** → patch. Registering through trip A and then trip B (before confirming) sends two signup links; confirming either one invalidates the other (redeem marks all unused tokens used), so the person reads only one trip. Options: at confirmation also grant viewer access for every other unused, unexpired signup token whose share link is still current; or keep one trip and document it.
- [x] [Review][Patch] Registration mail greets neutrally (no typed name) [travelblogs/src/utils/i18n.ts, travelblogs/src/utils/self-registration.ts]
- [x] [Review][Patch] Confirming a signup grants viewer access for every trip with a current, unused, unexpired signup link of the account [travelblogs/src/utils/account-token.ts:redeemAccountToken]
- [x] [Review][Patch] Registration started through a link that is regenerated meanwhile still produces a working link — detached work creates the signup token after the new `TripShareLink.createdAt`; re-check the share link by token right before creating the token [travelblogs/src/utils/self-registration.ts:requestSelfRegistration]
- [x] [Review][Patch] Failed send keeps the address throttled, so an immediate retry silently sends nothing — release the throttle slot when the mail fails [travelblogs/src/utils/self-registration.ts:isThrottled/registerNewAccount/resendSignupLink]
- [x] [Review][Patch] `createAccountToken` outside the cleanup try leaves a pending user without a link on a DB error [travelblogs/src/utils/self-registration.ts:registerNewAccount]
- [x] [Review][Patch] Viewer lookup failure falls back to `signedIn`, which now shows an unusable "Join this trip" to anonymous visitors; also logs the raw error — session failure → `anonymous`, log via `describeSendFailure` [travelblogs/src/utils/share-viewer.ts]
- [x] [Review][Patch] Name accepts control characters (line breaks) that end up in the mail body and the stored name — reject them in the schema [travelblogs/src/app/api/trips/share/[token]/registrations/route.ts]
- [x] [Review][Patch] Join racing a trip/user deletion returns 500 (P2003) instead of 404 [travelblogs/src/app/api/trips/share/[token]/join/route.ts]
- [x] [Review][Patch] Join button on an expired session (401) only shows "try again" — send the user to sign-in and back [travelblogs/src/components/trips/share-join-prompt.tsx]
- [x] [Review][Patch] No test runs the real share-link regenerate/revoke route against a signup link (tests only set `createdAt` by hand) [travelblogs/tests/api/trips/self-registration.test.ts]
- [x] [Review][Patch] `deferred-work.md` still lists the retention of unconfirmed registrations (from the 19.6 review) although AC 7 implements it [_bmad-output/implementation-artifacts/deferred-work.md:130]

## Dev Notes

### What exists and is reused (read these first)

| File | Today | This story |
|---|---|---|
| `src/utils/account-token.ts` | `ACCOUNT_TOKEN_TTL_MS {reset 1h, invite 7d}`, `createAccountToken(userId, type)`, `findUsableAccountToken`, `redeemAccountToken` (atomic claim via conditional `updateMany`, bcrypt before the tx, invalidates all other unused tokens of the user), `isCreatorAccount`, `isTokenEligibleUser`, `isStaleInvite` | `signup` type with `tripId`; share-link currency check; marker + `TripAccess` in the redeem tx |
| `src/app/api/account-tokens/redeem/route.ts` | Returns `data.type` | Also `tripId` |
| `src/app/set-password/page.tsx` + `src/components/account/set-password-form.tsx` | Heading per type; success → `/sign-in?invitationAccepted=1` or `?passwordReset=1` | Signup heading; signup redirect with `callbackUrl=/trips/<id>` |
| `src/utils/password-reset.ts` + `POST /api/password-resets` | **The no-enumeration pattern to copy:** validate → answer 200 → detached work → `.catch` with fixed line | Skip pending self-registered accounts |
| `src/utils/invitation.ts` | `sendInvitation`: token → send → on failure delete token | Pattern for "delete token on failed send" |
| `src/utils/mail-template.ts` | `fillMailTemplate`, `toHeaderValue`, `buildAppUrl` (19.4) | Reuse |
| `src/utils/email.ts` | `sendEmail`, `describeSendFailure`, outbox in tests | Reuse |
| `src/utils/comments.ts` | `ShareViewerState`, `getShareViewerState(tripId, userId)`, `canViewTripAsUser` | Host `resolveShareViewer` (moved from the entry page) |
| `src/components/entries/shared-entry-comments.tsx` | `anonymous` → "Sign in to comment." + Sign in; `member` → open in app; `signedIn` → nothing | Create account + join |
| `src/app/trips/share/[token]/page.tsx` | Loads `/api/trips/share/<token>`, renders `TripOverview` inside `SharedTripGuard` | Resolve viewer, pass `headerSlot` |
| `src/app/api/trips/[id]/share-link/route.ts` | `PATCH` rotates token and sets `createdAt = now`; `DELETE` removes the row | **No change** — signup validity compares against `createdAt` |
| `src/proxy.ts` | `publicTripEntryView` exact-match allowlist; `/api/*` is never protected | Add `register` segment |
| `src/app/sign-in/page.tsx` | Banners for `passwordReset=1`, `invitationAccepted=1`; `callbackUrl` sanitized by `toTarget` | `registrationConfirmed=1` banner |
| `src/utils/auth.ts` `validateCredentials` | Refuses `invitationPending` accounts | Nothing to do: pending registrations cannot sign in |
| 19.6 (uncommitted) | `User.selfRegistered`, `User.registeredViaTripId` (SetNull), admin badge, `GET /api/users` returns them, privacy text | Set them; extend privacy text |

### Key decisions (Tommy may veto)
- **Pending `User` row at submit** (epic: "reuse the pending-account mechanism of 18.2/18.3"), marked `selfRegistered` already at creation so the admin sees unconfirmed registrations ("Invitation pending" + "Self-registered via …"). This refines 19.6's note ("set at confirmation"); confirmation re-sets `registeredViaTripId` to the trip actually joined. `TripAccess` only at confirmation (epic rule).
- **Revocation without touching the share-link route:** a signup token is current only while `TripShareLink(tripId).createdAt <= token.createdAt`. Regenerate bumps `createdAt`, revoke deletes the row, re-create after revoke gets a new `createdAt`.
- **Existing-account mail links to `/sign-in?callbackUrl=/trips/share/<token>`**, i.e. contains the share token. The address owner did not necessarily ask for it (someone typed their address). Acceptable: whoever typed it already had the link; the mail grants nothing by itself. Document in Completion Notes.
- **Throttle**: per-address 5 min, in memory, reusing 18.2's rule — not the "extra rate limiting" the epic excludes (no IP limits, no captcha).
- **Purge** of unconfirmed registrations is lazy (no scheduler exists); the privacy text says exactly when it runs.

### Mail text (suggested; Tommy may reword)
- **EN registration.subject:** `Confirm your TravelBlogs account for "{{trip}}"`
- **EN registration.body:**
  ```
  Hello {{name}},

  someone, hopefully you, asked to create a TravelBlogs account with this email address to read and comment on the trip "{{trip}}". Open this link within 7 days to choose your password and confirm the account:

  {{url}}

  Then sign in with this email address and your new password.

  If this was not you, ignore this email. The registration is deleted automatically after 7 days.
  ```
- **EN registrationExists.subject:** `You already have a TravelBlogs account`
- **EN registrationExists.body:**
  ```
  Hello {{name}},

  someone, hopefully you, asked to create a TravelBlogs account with this email address to read the trip "{{trip}}". You already have an account. Sign in and join the trip here:

  {{url}}

  If you have forgotten your password, use "Forgot password?" on the sign-in page. If this was not you, ignore this email; nothing has changed.
  ```
- **DE registration.subject:** `Bestätige dein TravelBlogs-Konto für „{{trip}}“`
- **DE registration.body:** `Hallo {{name}},` / `jemand, hoffentlich du, möchte mit dieser E-Mail-Adresse ein TravelBlogs-Konto anlegen, um die Reise „{{trip}}“ zu lesen und zu kommentieren. Öffne diesen Link innerhalb von 7 Tagen, um dein Passwort zu wählen und das Konto zu bestätigen:` / `{{url}}` / `Melde dich danach mit dieser E-Mail-Adresse und deinem neuen Passwort an.` / `Warst du das nicht, ignoriere diese E-Mail. Die Registrierung wird nach 7 Tagen automatisch gelöscht.`
- **DE registrationExists.subject:** `Du hast bereits ein TravelBlogs-Konto`
- **DE registrationExists.body:** `Hallo {{name}},` / `jemand, hoffentlich du, möchte mit dieser E-Mail-Adresse ein TravelBlogs-Konto anlegen, um die Reise „{{trip}}“ zu lesen. Du hast bereits ein Konto. Melde dich hier an und tritt der Reise bei:` / `{{url}}` / `Hast du dein Passwort vergessen, nutze „Passwort vergessen?“ auf der Anmeldeseite. Warst du das nicht, ignoriere diese E-Mail; es hat sich nichts geändert.`
- Check the exact existing label for the forgot-password link (`auth.forgotPassword…`) and quote it as it appears.

### UI text (suggested)
| Key | EN | DE |
|---|---|---|
| `register.title` | Create an account | Konto anlegen |
| `register.subtitle` | to read and comment on "{{trip}}" | um „{{trip}}“ zu lesen und zu kommentieren |
| `register.checkEmailTitle` | Check your email | Schau in dein E-Mail-Postfach |
| `register.checkEmailBody` | We have sent a link to {{email}}. Open it within 7 days to choose your password. If nothing arrives, check your spam folder. | Wir haben einen Link an {{email}} geschickt. Öffne ihn innerhalb von 7 Tagen, um dein Passwort zu wählen. Kommt nichts an, schau in den Spam-Ordner. |
| `share.join.anonymousPrompt` | Want to comment? Create an account or sign in. | Möchtest du kommentieren? Lege ein Konto an oder melde dich an. |
| `share.join.signedInPrompt` | You are signed in but not yet a reader of this trip. | Du bist angemeldet, aber noch kein Leser dieser Reise. |
| `share.join.joinButton` | Join this trip | Dieser Reise beitreten |
| `comments.shareSignInPrompt` | Sign in or create an account to comment. | Melde dich an oder lege ein Konto an, um zu kommentieren. |
| `auth.confirmRegistrationTitle` | Confirm your account | Konto bestätigen |
| `auth.confirmRegistrationDescription` | Choose a password to finish your registration. | Wähle ein Passwort, um deine Registrierung abzuschließen. |
| `auth.registrationConfirmed` | Your account is ready. Sign in to open the trip. | Dein Konto ist bereit. Melde dich an, um die Reise zu öffnen. |

`{{email}}` in `checkEmailBody` is the address the visitor just typed (shown to them only). Use plain text rendering (React escapes).

### Rules worth repeating
- `{ data, error }` envelope; ISO dates; camelCase; `utils/` not `lib/`; tests in `tests/`; EN + DE.
- Fire-and-forget with `.catch` and fixed log lines; never `after()`; never log raw input or raw Prisma errors (`describeSendFailure`).
- One-pass templates with function replacements (`$&`, `{{url}}` in a typed name).
- Access from the DB, not the JWT.
- New `/trips/share/[token]/*` page routes must be added to `src/proxy.ts` (memory: proxy public-route allowlist).
- Prod: `prisma migrate deploy` is manual after `scripts/deploy.sh` (memory: prod deploy process). Two migrations ship in Release 2.

### Previous story intelligence
- **19.6 (uncommitted, done):** marker fields + admin badge + privacy text exist; its review deferred "retention of unconfirmed registrations" to this story (Task 8); Prisma stamped a migration before older ones → rename the folder.
- **19.4:** mail helpers in `mail-template.ts`; tests: happy route file + failure file with `vi.doMock` + util unit file; assert the status even in no-mail cases; assert the mocked `sendEmail` was called in the failure test; cover the German variant of every optional sentence; quote untrusted text in mails is not needed here (only names/trip titles, no free text) but keep names out of the subject except via `toHeaderValue`.
- **18.2:** no-enumeration is about body **and** timing → all DB work detached; throttle tokens deleted on failed send.
- **18.3:** pending accounts cannot sign in; a stale invite must not act as a reset; review asked for `.strict()` bodies.
- Pre-existing 5 s timeout flakes (`change-password`, `backfill-image-compression`, `edit-trip-page-map`): re-run alone before calling a regression.

### Project Structure Notes
- New: `prisma/migrations/20261222220000_add_signup_token/`, `src/utils/self-registration.ts`, `src/app/api/trips/share/[token]/registrations/route.ts`, `src/app/api/trips/share/[token]/join/route.ts`, `src/app/trips/share/[token]/register/page.tsx`, `src/components/account/register-form.tsx`, `src/components/trips/share-join-prompt.tsx`, tests listed in Task 9.
- Modified: `prisma/schema.prisma`, `src/utils/account-token.ts`, `src/app/api/account-tokens/redeem/route.ts`, `src/utils/password-reset.ts`, `src/app/set-password/page.tsx`, `src/components/account/set-password-form.tsx`, `src/app/sign-in/page.tsx`, `src/proxy.ts`, `src/utils/comments.ts`, `src/app/trips/share/[token]/page.tsx`, `src/app/trips/share/[token]/entries/[entryId]/page.tsx`, `src/components/trips/trip-overview.tsx`, `src/components/entries/shared-entry-comments.tsx`, `src/app/api/users/route.ts` (purge), `src/app/api/users/[id]/invitations/route.ts`, `src/components/admin/user-list.tsx`, `src/utils/i18n.ts`, `README.md`.
- Not modified: share-link route, `validateCredentials`, comment routes.

### References
- [Source: _bmad-output/planning-artifacts/epics.md#Story 19.5: Self-Registration from a Share Link]
- [Source: _bmad-output/planning-artifacts/sprint-change-proposal-2026-12-22.md] decisions 4, 7, D-G; FR52, FR53; security NFRs
- [Source: _bmad-output/implementation-artifacts/19-6-remove-unwanted-readers-and-update-privacy-policy.md] marker contract, review findings, uncommitted state
- [Source: _bmad-output/implementation-artifacts/deferred-work.md] unconfirmed-registration retention
- [Source: _bmad-output/implementation-artifacts/19-4-comment-and-reply-notifications.md] mail helpers, test layout
- [Source: _bmad-output/project-context.md]
- [Source: travelblogs/src/utils/account-token.ts, password-reset.ts, invitation.ts, mail-template.ts, comments.ts, proxy.ts, app/set-password/page.tsx, components/account/set-password-form.tsx, app/api/trips/[id]/share-link/route.ts, components/entries/shared-entry-comments.tsx, app/trips/share/[token]/page.tsx, app/trips/share/[token]/entries/[entryId]/page.tsx]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- `prisma migrate dev --create-only` stamped `20261222064957_add_signup_token` (sorts before 19.6's migration) → renamed to `20261222220000_add_signup_token` as the story foresaw. SQL checked: AccountToken redefinition copies all columns, recreates `AccountToken_tokenHash_key` + `AccountToken_userId_type_idx`, adds `AccountToken_tripId_idx` and the `tripId` FK with `ON DELETE CASCADE`.
- First run: `ShareJoinPrompt` called `useRouter` for every state, which broke `SharedEntryComments` tests without a router mock → split the signed-in half into an inner `JoinButton`; only that uses the router.
- `resend-invitation.test.ts` asserts `redeemAccountToken(...)` with `toEqual({ ok, type })` → `RedeemResult.tripId` is optional and only present for signup (route likewise returns `tripId` only for signup), so all 18.2/18.3 assertions stay unchanged.
- Scripted i18n insert put the DE `email.registration*` keys into `legal.privacy.activities.email` (substring match on an indented `email: {`) → moved to the DE top-level `email` section, verified with `getTranslation`.
- `tests/components/world-map.test.tsx` failed once in a partial run (popup outside-click timing) and passed in the full suite: known flake, unrelated.

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created (2026-12-22).
- **Schema (Task 1):** `AccountTokenType.signup`; `AccountToken.tripId` (nullable, FK to Trip, cascade, indexed); `Trip.accountTokens`. TTL `signup` = 7 days.
- **Token validity (Task 2):** `isSignupLinkCurrent(db, token)` — signup token valid only while the trip's `TripShareLink` exists and `shareLink.createdAt <= token.createdAt` (regenerate bumps `createdAt`, revoke deletes the row; share-link route untouched); `tripId === null` → invalid. `findUsableAccountToken` checks it and returns `tripId`; `redeemAccountToken` checks it inside the transaction (rejection rolls back the claim), sets `invitationPending=false, selfRegistered=true, registeredViaTripId`, upserts a viewer `TripAccess` (`canContribute=false`, existing row unchanged). `isStaleInvite` covers signup. Redeem API returns `{ type, tripId }` for signup only. Password reset skips pending self-registrations.
- **Registration (Task 3):** `POST /api/trips/share/[token]/registrations` — strict Zod body, 400 `INVALID_JSON`/`VALIDATION_ERROR` (fixed message, no echo), 404 for unknown token, then `startSelfRegistration` detached and `200 {accepted:true}` with `Cache-Control: no-store`. `src/utils/self-registration.ts`: purge → per-address 5-min in-memory throttle (reuses `PASSWORD_RESET_THROTTLE_MS`, documented as per process) → `NEXTAUTH_URL` probe → decision by row: new (pending viewer with random bcrypt hash, markers set at creation, signup token, mail in UI locale; failed send deletes token + user; P2002 race → silent), pending self-registration (new token, stored name, failure deletes only the new token), active set-up account ("account exists" mail in its `preferredLanguage`, stored name, `/sign-in?callbackUrl=%2Ftrips%2Fshare%2F<token>`), inactive / creator / admin-invited pending → silent. One-pass `fillMailTemplate` + `toHeaderValue` subjects. Logs are fixed lines + `describeSendFailure` only.
- **Deviation (documented):** the purge runs **awaited at the start of the detached work** (inside its own try/catch with the fixed line) instead of as a separate `void` promise. It is still never on the response path; awaiting it first means an expired pending row for the same address is gone before the new registration is decided, and tests need no polling.
- **Purge (AC 7):** `purgeExpiredSelfRegistrations()` deletes `selfRegistered && invitationPending && createdAt < now-7d && no unused unexpired signup token`; also awaited at the start of `GET /api/users` inside try/catch (`self-registration: purge failed`). Admin-invited pending and confirmed accounts are never touched (tested).
- **Join (Task 4):** `POST /api/trips/share/[token]/join` — 401 / 403 (inactive, or a session whose user row no longer exists — `ensureActiveAccount` admits unknown ids, so this extra check avoids an FK error) / 404; `canViewTripAsUser` → `joined:false`; creator gets `ensureDefaultCreator()` first; P2002 → `joined:false`. No marker change, no mail.
- **UI (Task 5):** proxy allows exactly `/trips/share/<token>/register`; new register page (noindex, no-referrer, `notFound()` for bad token, signed-in → redirect to share page) + `RegisterForm` (sends UI locale, "Check your email" state, 400/404/other texts). `resolveShareViewer` moved to new server-only `src/utils/share-viewer.ts` (not `comments.ts`, to keep `authOptions` out of the comment routes' import graph); accepts a preloaded user id so the share trip page reads the session once. `ShareJoinPrompt` (anonymous: create account + sign in; signedIn: join button with pending/404/error states; member: nothing) rendered via new `TripOverview.headerSlot` and inside `SharedEntryComments` (with `comments.*` labels and `redirectTo=/entries/<id>`). `/set-password` signup heading; signup success → `/sign-in?registrationConfirmed=1&callbackUrl=%2Ftrips%2F<id>`; sign-in banner.
- **Admin (Task 6):** resend → `409 SELF_REGISTERED`; resend button hidden for self-registered rows. `admin.invitationSelfRegistered` not added (the list never surfaces the 409).
- **i18n / privacy (Tasks 7, 8):** all keys EN + DE (du, „…“); `comments.shareSignInPrompt` updated, `comments.shareCreateAccount` added. `account.where` EN + DE (formal Sie) states the 7-day deletion and when it runs. 19.6 texts re-checked against the implementation: account `what/why` and email `what/why/where` match (including the "account exists" notice); no change needed. Note: markers are set already at submit, which the account `what` text covers ("that it registered itself and through which trip").
- **Security note (Key decision):** the "account exists" mail contains the share token in its sign-in link; whoever typed the address already had that link, and the mail grants nothing by itself.
- **Tests (Task 9):** new `self-registration.test.ts` (21), `self-registration-mail-failure.test.ts` (3), `share-join.test.ts` (7), `share-join-prompt.test.tsx` (6), `register-form.test.tsx` (4), `share-trip-page-join.test.tsx` (7); extended redeem (signup ×5), password-reset (×2), resend (409), proxy (×2), user-list, set-password form/page, sign-in banner, trip-overview slot, shared-entry-comments (create account + join), privacy (×2). Full suite: 151 files, 1579 passed, 1 skipped. `typecheck` clean, `lint` only the 2 pre-existing errors (`trips-restore-dashboard.tsx`, `zip-stream.d.ts`), `build` OK, `audit` 0 vulnerabilities. No new dependencies.
- **Task 10:** README updated (Outgoing email list, Story 19.5 section, Release 2 note with both migrations, new public page, post-deploy check). **Commit not done** — per the story only on Tommy's request; 19.5 + 19.6 go together.
- **AC 9:** pending Tommy (Release 2 deploy).
- `deferred-work.md` (modified by 19.6) still lists the retention of unconfirmed registrations as deferred; it is now implemented (AC 7) — left for the review to close.

### File List

- `travelblogs/prisma/schema.prisma` (modified)
- `travelblogs/prisma/migrations/20261222220000_add_signup_token/migration.sql` (new)
- `travelblogs/src/utils/account-token.ts` (modified)
- `travelblogs/src/utils/password-reset.ts` (modified)
- `travelblogs/src/utils/self-registration.ts` (new)
- `travelblogs/src/utils/share-viewer.ts` (new)
- `travelblogs/src/utils/i18n.ts` (modified)
- `travelblogs/src/proxy.ts` (modified)
- `travelblogs/src/app/api/account-tokens/redeem/route.ts` (modified)
- `travelblogs/src/app/api/trips/share/[token]/registrations/route.ts` (new)
- `travelblogs/src/app/api/trips/share/[token]/join/route.ts` (new)
- `travelblogs/src/app/api/users/route.ts` (modified)
- `travelblogs/src/app/api/users/[id]/invitations/route.ts` (modified)
- `travelblogs/src/app/trips/share/[token]/register/page.tsx` (new)
- `travelblogs/src/app/trips/share/[token]/page.tsx` (modified)
- `travelblogs/src/app/trips/share/[token]/entries/[entryId]/page.tsx` (modified)
- `travelblogs/src/app/set-password/page.tsx` (modified)
- `travelblogs/src/app/sign-in/page.tsx` (modified)
- `travelblogs/src/components/account/register-form.tsx` (new)
- `travelblogs/src/components/account/set-password-form.tsx` (modified)
- `travelblogs/src/components/trips/share-join-prompt.tsx` (new)
- `travelblogs/src/components/trips/trip-overview.tsx` (modified)
- `travelblogs/src/components/entries/shared-entry-comments.tsx` (modified)
- `travelblogs/src/components/admin/user-list.tsx` (modified)
- `travelblogs/README.md` (modified)
- `travelblogs/tests/api/trips/self-registration.test.ts` (new)
- `travelblogs/tests/api/trips/self-registration-mail-failure.test.ts` (new)
- `travelblogs/tests/api/trips/share-join.test.ts` (new)
- `travelblogs/tests/api/auth/account-token-redeem.test.ts` (modified)
- `travelblogs/tests/api/auth/proxy.test.ts` (modified)
- `travelblogs/tests/api/users/resend-invitation.test.ts` (modified)
- `travelblogs/tests/utils/password-reset.test.ts` (modified)
- `travelblogs/tests/components/account/register-form.test.tsx` (new)
- `travelblogs/tests/components/trips/share-join-prompt.test.tsx` (new)
- `travelblogs/tests/components/share-trip-page-join.test.tsx` (new)
- `travelblogs/tests/components/admin/user-list.test.tsx` (modified)
- `travelblogs/tests/components/auth/set-password-form.test.tsx` (modified)
- `travelblogs/tests/components/auth/set-password-page.test.tsx` (modified)
- `travelblogs/tests/components/sign-in-page.test.tsx` (modified)
- `travelblogs/tests/components/trip-overview.test.tsx` (modified)
- `travelblogs/tests/components/entries/shared-entry-comments.test.tsx` (modified)
- `travelblogs/tests/components/privacy-policy-page.test.tsx` (modified)
- `_bmad-output/implementation-artifacts/19-5-self-registration-from-a-share-link.md` (this file)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (modified)

Files changed by the uncommitted Story 19.6 (not by this story) remain in the tree: see its story file.

## Change Log

- 2026-12-22: Implemented Story 19.5 — signup tokens tied to the share link, self-registration API + page, join API + prompts, purge of unconfirmed registrations, admin resend guard, EN/DE texts and privacy note, README. Status → review (commit pending Tommy, together with 19.6).
- 2026-12-22: Code review (Blind Hunter, Edge Case Hunter, Acceptance Auditor): 2 decisions (Tommy: neutral greeting in the registration mail; confirming joins every trip with a still-current signup link), 11 patches applied — share link re-checked after the signup token is created (regenerate race), throttle slot released on failed send, token creation inside the cleanup path, unreadable session → `anonymous` and errors logged via `describeSendFailure`, control characters rejected in names, join P2003 → 404, join 401 → sign-in, real regenerate/revoke route test, deferred-work item closed. 16 findings dismissed (spec decisions, non-goals, verified false alarms). Suite 1587 passed / 1 skipped; typecheck, build, audit clean. Status → done.
- 2026-12-22: Tommy (after review): no create-account / join prompt on the share trip overview — only in the comment section below each shared entry (that is where readers want to say something). `TripOverview` and the share trip page are back to their pre-19.5 state (`headerSlot` removed); `share-trip-page-join.test.tsx` → `share-register-page.test.tsx` (register page tests only). The "account exists" mail (EN + DE) now says to open an entry and choose "Join this trip" below it; README adjusted.
- 2026-12-22: Tommy: readers of the trip comment directly on the share page. `SharedEntryComments` renders the app's `EntryComments` (form, replies, delete) for `member`; the "Open in TravelBlogs to comment" button and `comments.shareOpenInApp` are gone. After "Join this trip" the share page reloads (`router.refresh()`) instead of navigating to `/entries/<id>`, and then shows the form.

