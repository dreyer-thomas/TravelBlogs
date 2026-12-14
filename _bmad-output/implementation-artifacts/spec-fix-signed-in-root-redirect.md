---
title: 'Signed-in users skip the sign-in form at / and /sign-in'
type: 'bugfix'
created: '2026-12-14'
status: 'done'
baseline_commit: 'fb9c219'
review_loop_iteration: 1
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** A signed-in user who opens https://blogs.dreyer-travels.de/ always sees the sign-in form, because `src/app/page.tsx` unconditionally redirects to `/sign-in` and `/sign-in` never checks for a session. Users conclude their login was not saved (verified in prod: cookie valid until 2027-01-13, `/api/auth/session` returns the user, `/trips` loads).

**Approach:** Let `src/proxy.ts` handle `/` and a bare `/sign-in` (no query string): with a valid token it redirects to `/trips` (`/account/password` for must-change users). `/sign-in` with any query string keeps showing the form, as today; without a token, behavior is unchanged. (Renegotiated with Tommy on 2026-12-14 after review: following `callbackUrl` caused redirect loops and blocked account switching.)

## Boundaries & Constraints

**Always:** Redirect targets are fixed (`/trips`, `/account/password`); the proxy never reads `callbackUrl`. `/sign-in?…` (any query: `callbackUrl`, `passwordReset`, `invitationAccepted`, `error`) shows the form for everyone. The redirect response carries `Cache-Control: private, no-store`. `/forgot-password`, `/set-password`, `/api/auth/*` behave exactly as today.

**Ask First:** Any change to `auth-options.ts`, cookie names/options, or the protected-path rules for other routes.

**Never:** Client-side session checks that flash the form; touching login/sign-out flows; new UI strings; following `callbackUrl` in the proxy.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Root, signed in | GET/HEAD `/`, valid token | 307 → `/trips`, `Cache-Control: private, no-store` | N/A |
| Root, signed in with query | GET `/?callbackUrl=%2Ftrips%2Fabc` | 307 → `/trips` (query ignored) | N/A |
| Root, signed out | GET `/`, no token | passes through; page redirects to `/sign-in` as today | N/A |
| Bare sign-in, signed in | GET `/sign-in` | 307 → `/trips` | N/A |
| Sign-in with query, signed in | `/sign-in?callbackUrl=/trips/abc`, `?passwordReset=1`, `?invitationAccepted=1`, `?error=…` | passes through, form shows (account switch, deactivated-account fallback, no loop) | N/A |
| Must change password | `/` or bare `/sign-in`, token with `mustChangePassword: true` | 307 → `/account/password` | N/A |
| Must change, sign-in with query | `/sign-in?callbackUrl=…`, must-change token | passes through as today | N/A |
| Non-GET | POST `/sign-in` or `/`, valid token | passes through | N/A |

</frozen-after-approval>

## Code Map

- `travelblogs/src/proxy.ts` -- auth gate; `getToken`, must-change branch exempts `/sign-in` today; `config.matcher` lacks `/` and `/sign-in`.
- `travelblogs/src/app/sign-in/page.tsx` -- client form; its `toRelative` sanitizer moves to `src/utils/relative-url.ts`.
- `travelblogs/src/app/trips/[tripId]/page.tsx` -- example of pages that redirect to `/sign-in?callbackUrl=…` for inactive accounts (why the proxy must not follow callbackUrl).
- `travelblogs/src/app/page.tsx` -- root, `redirect("/sign-in")`; stays as signed-out fallback.
- `travelblogs/tests/api/auth/proxy.test.ts` -- proxy tests (mocked `getToken`, `NextRequest`).
- `travelblogs/tests/components/sign-in-page.test.tsx` -- existing sign-in form tests; must stay green.

## Tasks & Acceptance

**Execution:**
- [x] `travelblogs/src/utils/relative-url.ts` -- shared `toRelative` (moved from sign-in page), rejecting results that normalise to `//host` -- the sign-in form keeps using it; closes `/.//evil.com`.
- [x] `travelblogs/src/app/sign-in/page.tsx` -- import `toRelative` from utils -- no behavior change.
- [x] `travelblogs/src/proxy.ts` -- add `"/"` and `"/sign-in"` to `config.matcher`; for GET/HEAD with a token on `/` or on `/sign-in` with an empty query string, redirect to `/trips` or `/account/password` with `Cache-Control: private, no-store`; no callbackUrl handling -- server-side, loop-free.
- [x] `travelblogs/tests/api/auth/proxy.test.ts` -- cases for every I/O matrix row, HEAD, matcher snapshot with an accurate test name -- regression guard.
- [x] `travelblogs/tests/utils/relative-url.test.ts` -- sanitizer cases incl. `/.//evil.com`, tab/backslash tricks -- open-redirect guard for the form.

**Acceptance Criteria:**
- Given a signed-in user, when they open the site root in a fresh tab, then they land on `/trips` without seeing the form.
- Given a signed-out user, when they open `/`, `/sign-in`, `/forgot-password` or `/set-password`, then behavior is identical to before.
- Given the full suite, when `npm run lint`, `npm run typecheck` and `npm test` run, then all pass.

## Spec Change Log

- Loop 1 (2026-12-14): Both reviewers found that following `callbackUrl` for signed-in visitors of `/sign-in` loops for deactivated accounts (pages redirect to `/sign-in?callbackUrl=…` when `ensureActiveAccount` fails), sends a second person on a shared browser into the signed-in account after `?invitationAccepted=1`/`?passwordReset=1`, and pins must-change users whose re-sign-in failed to `/account/password`. Amended (frozen intent renegotiated with Tommy): proxy redirects only `/` and bare `/sign-in` to fixed targets, never reads `callbackUrl`, adds `Cache-Control: private, no-store`. Known-bad state avoided: ERR_TOO_MANY_REDIRECTS and silent account mix-ups. KEEP: shared `toRelative` in `src/utils/relative-url.ts` with the `//host` rejection; GET/HEAD-only guard; matcher snapshot test.

## Design Notes

Proxy chosen over a server-component wrapper around the client sign-in page: one central place that already owns auth redirects and must-change handling, no restructuring of the client form and its tests, and no rendering of the form before the redirect. Only the bare `/sign-in` is redirected: every page-generated or flow-generated visit carries a query string, so pages with stricter checks than the JWT (inactive accounts) fall back to the form instead of looping, and account switching after invitation/reset keeps working.

## Verification

**Commands:**
- `cd travelblogs && npm run lint && npm run typecheck && npm test` -- expected: all green.

**Manual checks (if no CLI):**
- After deploy: signed in, open https://blogs.dreyer-travels.de/ → trips list; signed out → sign-in form.

## Suggested Review Order

**Signed-in redirect at the entry points**

- Entry point: which URLs count as "signed-in user only wants the app" — root and bare form.
  [`proxy.ts:103`](../../travelblogs/src/proxy.ts#L103)

- GET/HEAD only, fixed targets, never callbackUrl — loop-free by construction.
  [`proxy.ts:148`](../../travelblogs/src/proxy.ts#L148)

- Per-user redirect on a public URL must not be cached by anything shared.
  [`proxy.ts:155`](../../travelblogs/src/proxy.ts#L155)

- Matcher now includes `/` and `/sign-in`; snapshot test pins the list.
  [`proxy.ts:184`](../../travelblogs/src/proxy.ts#L184)

**Redirect-target sanitizing (sign-in form)**

- Shared sanitizer; new post-parse rejection of `//host` from dot-segment tricks.
  [`relative-url.ts:28`](../../travelblogs/src/utils/relative-url.ts#L28)

- After sign-in, a target back to `/sign-in` becomes `/trips` — no "login lost" look.
  [`page.tsx:11`](../../travelblogs/src/app/sign-in/page.tsx#L11)

**Tests**

- Proxy matrix: redirects, form-with-query pass-through, must-change, HEAD/POST, anonymous.
  [`proxy.test.ts:201`](../../travelblogs/tests/api/auth/proxy.test.ts#L201)

- Matcher snapshot renamed to state that `/` and `/sign-in` are proxied.
  [`proxy.test.ts:131`](../../travelblogs/tests/api/auth/proxy.test.ts#L131)

- Sanitizer cases incl. `/.//evil.com`, backslash and tab variants.
  [`relative-url.test.ts:5`](../../travelblogs/tests/utils/relative-url.test.ts#L5)

- Sign-in form never pushes back to itself after success.
  [`sign-in-page.test.tsx:171`](../../travelblogs/tests/components/sign-in-page.test.tsx#L171)

**Peripherals**

- Dev-only audit fixes: `ws` 8.23.2 (jsdom) and `minimatch` 11.0.13 (typescript-eslint), re-resolved in range.
  [`package-lock.json`](../../travelblogs/package-lock.json)
