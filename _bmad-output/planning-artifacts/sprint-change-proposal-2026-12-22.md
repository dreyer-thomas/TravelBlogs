# Sprint Change Proposal - Reader Comments and Self-Registration

**Date:** 2026-12-22
**Project:** TravelBlogs
**Submitted by:** John (Product Manager)
**Change Scope:** Moderate - New epic, PRD addition, no change to completed epics
**Status:** Approved by Tommy 2026-12-22 (including D-A to D-G); changes applied to PRD, epics.md and sprint-status.yaml
**Mode:** Batch

---

## 1. Issue Summary

### Problem Statement

Readers want to respond to entries, for example with tips or questions, and today they have no way to do so inside TravelBlogs. At the same time, every reader who wants more than the anonymous public link has to be created by an administrator by hand.

Tommy wants:

1. Signed-in readers can comment on individual entries and choose whether a comment is visible only to the author side or to everyone.
2. The trip owner and contributors can reply, for example to answer a question.
3. A visitor with the public share link can create an account and is immediately a viewer of that trip, without an administrator approving it.
4. The operator can still delete such accounts, and deleting an account removes its comments, so unwanted people can be removed quickly.

### Context

Raised by Tommy on 2026-12-22 after Epic 18 (email) shipped. Epic 18 provides exactly the building blocks this needs: outgoing mail, single-use tokens, the set-password page and a per-user mail language.

### Evidence

- `prisma/schema.prisma` has no comment model. `TripAccess` and the `viewer` role already provide per-trip read access.
- `TripShareLink` holds one unguessable token per trip, so a share link identifies exactly one trip and can anchor self-registration.
- `AccountToken` (types `reset`, `invite`) and `/set-password` from Stories 18.2 and 18.3 already implement "email a link, set your own password". Completing that flow proves ownership of the address.
- `DELETE /api/users/[id]` hard-deletes a user (admin only; refuses the env creator and owners of trips). `TripAccess` already cascades. Comments must cascade as well.
- The trip owner is often the environment-managed creator (`token.sub === "creator"`, `CREATOR_EMAIL`), which has **no `User` row**. A comment author can therefore not simply be a foreign key to `User`, and Epic 18 excluded mail to this account (see Decision D-B).
- `src/proxy.ts` allows public share routes by exact match. Any new public route (registration from a share link) must be added there.

### Decisions Taken With Tommy (2026-12-22)

| # | Topic | Decision |
|---|---|---|
| 1 | Where | Comments belong to individual entries, not to the trip as a whole |
| 2 | Who replies | Trip owner and contributors (`canContribute`) can reply. Readers do not reply to each other. |
| 3 | Public visibility | Public comments are visible to everyone who can see the entry, including anonymous visitors via the share link |
| 4 | Moderation | No approval queue. Start open and tighten only if it is abused. Ownership of the address is still confirmed by the set-password mail (this is the existing invitation mechanism, not an extra step). |
| 5 | Notifications | Yes: the owner is mailed on a new comment; the reader is mailed when someone replies |
| 6 | Account deletion | Deleting an account deletes its comments (and any replies under them) |
| 7 | Existing accounts | A user who already has an account and arrives via the share link gets access to that trip added after signing in |

### Decisions Proposed by John (confirmed by Tommy 2026-12-22)

| # | Topic | Proposal | Why |
|---|---|---|---|
| D-A | Who sees a private comment | The commenter, the trip owner, the trip's contributors and administrators | Contributors may reply (Decision 2), so they must be able to read what they reply to |
| D-B | Owner mail when the owner is the env creator | Mail goes to `CREATOR_EMAIL` in German. This lifts the Epic 18 non-goal for this one mail. | Tommy is that account; without this, decision 5 would do nothing for most trips |
| D-C | Editing comments | No editing in this epic; the commenter can delete and rewrite | Keeps the first version small; edit history and "edited" markers come later if wanted |
| D-D | Comment format | Plain text, max. 2000 characters, line breaks kept, no HTML or Markdown, links are not clickable | Abuse surface stays minimal |
| D-E | Deleting single comments | Commenter: own comments. Trip owner and administrators: every comment on the trip. Contributors: only their own replies. | The owner moderates their own trip |
| D-F | Reply depth | One level: a reader comment can have replies from the author side; replies cannot be replied to | Matches "reader asks, author answers" |
| D-G | Revoked share link | If the owner revokes or regenerates the share link, registration through the old link stops. Access already granted stays. | The share link is the only gate (Decision 4) |

### Explicitly Out of Scope

- Approval queue, captcha, rate limiting beyond what exists (Decision 4; revisit on abuse)
- Comments on the trip as a whole, reactions/likes, threads between readers
- Editing comments, mentions, attachments, HTML mail
- Notification preferences or unsubscribe (the only mails are direct replies to the reader's own comment and new-comment mails to the owner)
- Self-registration without a share link (no open sign-up page)

---

## 2. Impact Analysis

### Epic Impact

- Epics 0–18: complete, none reopened, no resequencing.
- **New Epic 19: Reader Comments and Self-Registration** with six stories (Section 4).

### Story Impact on Shipped Work

| Area | Effect |
|---|---|
| Entry page (authenticated) | Gains a comment section (19.1, 19.3) |
| Share entry page (`/trips/share/[token]/entries/[entryId]`) | Shows public comments read-only and a "sign in or create an account to comment" prompt (19.2) |
| Story 18.3 invitation / `/set-password` | Reused for self-registration with a new token purpose; the admin invitation flow itself is unchanged (19.5) |
| Epic 18 non-goal "no mail for the env creator" | Lifted for the new-comment mail only (D-B) |
| Admin user list / user delete | Delete also removes the user's comments; list shows that an account registered itself and via which trip (19.6) |
| Privacy policy (Story 17.2) | Gains a section on comments and self-registered accounts (19.6) |
| Backup / restore (Epic 15) | Comments must be part of backup and restore; to be verified in 19.1 |

### Artifact Conflicts

- **PRD:** No conflict with goals. FR20 ("anyone with the link can view") stays true. FR1 is no longer the only way to get an account. New FR45–FR55, a new user journey, two security NFRs and a scalability note (Section 4).
- **Scalability NFR:** "up to 15 viewers per trip" can be exceeded once readers register themselves. That is acceptable at this size (SQLite, low concurrency). The NFR becomes a note rather than a limit.
- **Architecture / UX documents:** none exist as formal documents; technical guidance lives in the stories.
- **`project-context.md`:** no change. Existing rules apply (`{ data, error }`, `utils/` not `lib/`, EN + DE strings, tests under `tests/`).

### Technical Impact

- Prisma migration: new `Comment` model (entry, author, visibility `private` | `public`, optional parent for replies, text, created at). Cascades on entry and trip delete.
- Author identity must cover both `User` rows and the env creator, which has no row. Decide in 19.1, for example a nullable `authorUserId` (FK, cascade) plus an author kind for the creator.
- New `AccountToken` type (e.g. `signup`), plus a record of which trip the token grants access to. `User` gains an optional "self-registered via trip" marker for the admin list.
- New public routes for registration from a share link → proxy allowlist (`src/proxy.ts`).
- Mails are sent without awaiting and never block the action (same rule as Story 18.4).
- Prod deploy needs `prisma migrate deploy` as usual; no new environment variables.

---

## 3. Recommended Approach

**Direct Adjustment:** add Epic 19 after Epic 18. Nothing shipped is rolled back, and MVP scope is not reduced.

- **Rationale:** Builds on Epic 5 (roles, trip access) and Epic 18 (mail, tokens, set-password). The data model change is additive.
- **Effort:** about 18 story points over six stories.
- **Risk:** Low to medium. The main risk is abuse of open registration. It is contained by: registration only through a share link, address confirmed by mail, the owner can delete comments and accounts, and the share link can be regenerated (D-G).
- **Release plan (Tommy, 2026-12-22):** Release 1 = 19.1–19.4, including the privacy text for comments (moved from 19.6 into 19.4 as AC 5). Release 2 = 19.5 and 19.6. Tommy deploys only when a release is complete; stories are committed to `main` as they finish.
- **Order:** 19.1 → 19.2 → 19.3 → 19.4 can ship and be used by existing viewers before self-registration exists. 19.5 and 19.6 then open the door. **19.6 must ship together with or before 19.5**, so that the privacy policy and the delete path exist before strangers can register.

---

## 4. Detailed Change Proposals

### 4.1 PRD (`prd.md`)

**Header:** `Last Updated: 2026-11-09` → `Last Updated: 2026-12-22`

**User Journeys: add after Journey 4**

```
**Journey 5: Eva (Reader via Share Link) — Joining the Conversation**
Eva follows a trip through the public link a friend posted. On an entry about a town she knows, she wants to suggest a restaurant. She chooses "create an account", enters her name and email, confirms through the mail she receives and sets a password. She is now a viewer of this trip and leaves her tip as a public comment. Another reader asks the author a private question; Tommy gets a mail, answers it, and the reader gets a mail with the answer. When someone misbehaves, Tommy deletes their account and all of their comments disappear with it.

This journey reveals requirements for: self-registration from a share link; automatic per-trip viewer access; comments with public/private visibility; replies by the author side; comment and reply notifications; deleting accounts together with their comments.
```

**Journey Requirements Summary: add**

```
- Signed-in readers can comment on entries, publicly or privately; the author side can reply.
- Visitors with a share link can create their own account and become viewers of that trip.
```

**Functional Requirements: new section after "Account Mails (Extension)"**

```
### Reader Comments & Self-Registration (Extension)

- FR45: Signed-in users with access to a trip can comment on an entry of that trip. (Phase 5)
- FR46: When commenting, the user chooses visibility: private (commenter, trip owner, contributors, administrators) or public (everyone who can see the entry). (Phase 5)
- FR47: Public comments are shown on the entry page and on the public share-link entry page; private comments only to the people named in FR46. (Phase 5)
- FR48: The trip owner and contributors can reply to a comment; a reply has the visibility of the comment it answers. (Phase 5)
- FR49: Commenters can delete their own comments; the trip owner and administrators can delete any comment on the trip. (Phase 5)
- FR50: The trip owner is notified by email of every new comment on their trip. (Phase 5)
- FR51: A commenter is notified by email when their comment receives a reply. (Phase 5)
- FR52: A visitor with a valid share link can create an account by entering name and email; after confirming via an emailed link and setting a password, they are a viewer of that trip without administrator approval. (Phase 5)
- FR53: A signed-in user who opens a share link and chooses to join gets viewer access to that trip added. (Phase 5)
- FR54: Deleting a user account deletes all comments written by that user, including replies under them. (Phase 5)
- FR55: The administrator user list shows which accounts registered themselves and through which trip. (Phase 5)
```

**Project Scoping: add after Phase 3**

```
**Phase 5 (Reader Engagement):**
- Comments on entries with public/private visibility and author replies
- Self-registration of readers from a share link
```

(Phase 4 is the Account Mails extension already referenced by FR40–FR44.)

**Non-Functional Requirements → Security: add**

```
- Self-registration is only possible through a valid share link; a revoked or regenerated link no longer allows registration.
- Self-registration never reveals whether an email address already has an account; the response and the timing are the same in both cases.
- Comment text is stored and rendered as plain text; no HTML is interpreted.
```

**Non-Functional Requirements → Scalability:**

OLD: `- Support small groups: up to 15 viewers total per trip.`
NEW: `- Designed for small groups (typically up to 15 viewers per trip); self-registration may exceed this and that is acceptable, not a hard limit.`

### 4.2 Epics (`epics.md`): append Epic 19

```
## Epic 19: Reader Comments and Self-Registration

Let readers respond to entries, publicly or privately, let the author side answer, and let visitors who have a share link join a trip as a viewer on their own.

**Business Value:** Readers can give tips and ask questions where the story is; the author answers in context. Readers onboard themselves without the operator.

**Dependencies:** Epic 5 (Roles and Contributor Access), Epic 17 (Privacy Policy), Epic 18 (Email Foundation and Account Mails).

**Explicit Non-Goals:**
- No approval queue, captcha or extra rate limiting (revisit on abuse)
- No comments on the trip as a whole, no reactions, no reader-to-reader replies
- No editing of comments, no attachments, no HTML mail
- No open sign-up page without a share link
- No notification settings or digests

### Story 19.1: Comment on Entries

**As a** signed-in reader with access to a trip
**I want to** leave a comment on an entry and choose who can see it
**So that** I can give the author tips or ask a question where it belongs

**Acceptance Criteria:**

#### AC 1: Write a Comment
**Given** I am signed in and can view the trip
**When** I open an entry
**Then** below the entry I see its comments and a form with a text field and a visibility choice "Only the authors" / "Everyone" (default: "Everyone")
**And** on submit the comment appears with my name and the time, without reloading the page

#### AC 2: Visibility
**Given** a comment is private
**Then** only its writer, the trip owner, the trip's contributors and administrators see it, and it is marked as private
**Given** a comment is public
**Then** everyone who can see the entry sees it

#### AC 3: Validation
**Given** the text is empty or longer than 2000 characters
**Then** the comment is rejected with a translated message
**And** text is stored and shown as plain text with line breaks; HTML is shown literally

#### AC 4: Access Enforced
**Given** I am not signed in, or have no access to the trip
**Then** the API refuses to create a comment (401 / 404) and does not reveal private comments

**Technical Requirements:**
- New Prisma model `Comment`: `id`, `entryId` (FK, cascade), author, `visibility` (`private` | `public`), `parentId` (self-relation, cascade, used in 19.3), `text`, `createdAt`
- The author can be a `User` row or the env creator (`token.sub === "creator"`, no `User` row). Decide the representation here; a `User` author must cascade on user delete (19.6).
- REST: `GET/POST /api/entries/[id]/comments`; `{ data, error }` wrapper; ISO dates
- Visibility filtering happens on the server; the client never receives comments it may not see
- Verify that backup and restore (Epic 15) include comments
- All strings in English and German

**Testing Requirements:**
- Viewer, contributor, owner, administrator and anonymous each see exactly the comments they are entitled to
- Create rejects empty / too-long text and users without access
- Deleting an entry or trip deletes its comments

**Source:** User request, 2026-12-22
**Priority:** High
**Story Points:** 5

### Story 19.2: Public Comments on Share Links

**As a** visitor with the public share link
**I want to** read the public comments on an entry
**So that** I see the conversation even without an account

**Acceptance Criteria:**

#### AC 1: Read-Only Comments
**Given** I open an entry through the share link without being signed in
**Then** I see its public comments with author name and time, and no private comments

#### AC 2: Invitation to Join
**Given** I am not signed in
**Then** instead of the comment form I see "Sign in or create an account to comment"
**And** "create an account" leads to the self-registration of 19.5 for this trip (until 19.5 ships: sign in only)

**Technical Requirements:**
- Comments come through the share API (`/api/trips/share/[token]/entries/[entryId]` or a sibling route) and only public ones
- Any new public route is added to the exact-match allowlist in `src/proxy.ts`
- Responses stay non-cacheable per user as today
- Never expose author email addresses, only display names

**Testing Requirements:**
- Share API returns public comments only; private ones never appear
- Invalid or revoked token returns no comments

**Source:** User request, 2026-12-22
**Priority:** High
**Story Points:** 2

### Story 19.3: Reply to and Delete Comments

**As the** trip owner or a contributor
**I want to** reply to a reader's comment, and as owner remove comments
**So that** I can answer questions and keep the conversation clean

**Acceptance Criteria:**

#### AC 1: Reply
**Given** I am the trip owner or a contributor of the trip
**Then** each reader comment has a "Reply" action
**And** my reply is shown under the comment, marked as from the author side, with the visibility of the comment it answers

#### AC 2: One Level
**Given** a reply
**Then** it cannot be replied to; readers see no "Reply" action at all

#### AC 3: Delete
**Given** a comment
**Then** its writer can delete it; the trip owner and administrators can delete any comment on the trip; contributors can delete their own replies
**And** deleting a comment deletes its replies, after a confirmation

**Technical Requirements:**
- `POST /api/entries/[id]/comments` with `parentId`; the server enforces that the parent is a top-level comment of the same entry and that the caller may reply
- `DELETE /api/comments/[id]` with the rules above
- All strings in English and German

**Testing Requirements:**
- Owner and contributor can reply; viewer cannot; reply to reply is refused
- Reply visibility equals parent visibility regardless of the request
- Delete permissions per role; cascade to replies

**Source:** User request, 2026-12-22
**Priority:** High
**Story Points:** 3

### Story 19.4: Comment and Reply Notifications

**As the** trip owner
**I want** a mail when someone comments on my trip
**And as a** reader **I want** a mail when someone replies to my comment
**So that** questions do not go unanswered

**Acceptance Criteria:**

#### AC 1: New Comment
**Given** a reader writes a comment on a trip
**Then** the trip owner receives one mail naming the trip, the entry, the writer, the visibility and the text, with a link to the entry
**And** if the owner is the env creator, the mail goes to `CREATOR_EMAIL` in German

#### AC 2: Reply
**Given** the author side replies to my comment
**Then** I receive one mail in my `preferredLanguage` with the reply text and a link to the entry

#### AC 3: No Noise
**Given** the owner comments or replies themselves, or I reply to my own comment
**Then** no mail is sent to myself

#### AC 4: Never Blocks
**Given** sending fails
**Then** the comment or reply is still saved and the response is unchanged; the failure is logged per Story 18.1 AC 4

**Technical Requirements:**
- Reuse the Epic 18 transport; send without awaiting (as in Story 18.4)
- Links go to the authenticated entry page, built from `NEXTAUTH_URL`; never the share token
- Lifts the Epic 18 non-goal "no mail for the env creator" for this mail only
- Plain-text mail; strings in English and German

**Testing Requirements:**
- Outbox receives exactly one mail per comment (owner) and per reply (commenter), in the right language
- No self-notification; transport failure does not affect the saved comment

**Source:** User request, 2026-12-22
**Priority:** Medium
**Story Points:** 2

### Story 19.5: Self-Registration from a Share Link

**As a** visitor with a trip's share link
**I want to** create my own account and become a viewer of that trip immediately
**So that** I can comment without waiting for the operator

**Acceptance Criteria:**

#### AC 1: Register
**Given** I am on a share page with a valid link and not signed in
**When** I choose "Create account" and enter name and email
**Then** I see "Check your email" and receive a mail in the language I am using, with a link valid for 7 days

#### AC 2: Confirm and Join
**Given** I open the link and set a password (min. 8 characters) twice
**Then** my account is active with role viewer, I have viewer access to that trip, and I am signed in or sent to sign-in and then to the trip
**And** no administrator action is required

#### AC 3: Address Already Has an Account
**Given** the email already belongs to an account
**Then** the screen shows the same "Check your email" message
**And** that address receives a mail saying an account exists, with a link to sign in and join the trip; no second account is created

#### AC 4: Join While Signed In
**Given** I am signed in and open a share link of a trip I cannot yet access
**Then** I see "Join this trip"; choosing it adds viewer access and takes me to the trip

#### AC 5: Revoked Link
**Given** the share link has been revoked or regenerated
**Then** registration and joining through it are no longer possible; unused registration links for it stop working; access already granted stays

**Technical Requirements:**
- Reuse the pending-account and set-password mechanism from Stories 18.2 and 18.3 with a new token type that also records the trip
- Viewer access is created only when the link is confirmed, never at form submit
- Response and timing are the same for new and existing addresses (no enumeration)
- `preferredLanguage` comes from the current UI language
- New public routes (registration form, API) go into the `src/proxy.ts` allowlist
- Mark the account as self-registered via the trip (for 19.6)
- Existing admin invitations (18.3) are unaffected
- All strings in English and German

**Testing Requirements:**
- New address: one outbox mail; after confirming, viewer role and `TripAccess` exist; before confirming, no sign-in and no access
- Existing address: no new user, one "you already have an account" mail; identical API response
- Signed-in join adds access; revoked link refuses registration and join
- Pending registration token stops working after the link is regenerated

**Source:** User request, 2026-12-22
**Priority:** High
**Story Points:** 4

### Story 19.6: Remove Unwanted Readers and Update the Privacy Policy

**As the** operator
**I want** to see who registered themselves and delete them together with their comments
**And** the privacy policy to cover comments and self-registration
**So that** I can get rid of unwanted readers quickly and stay compliant

**Acceptance Criteria:**

#### AC 1: Recognize Self-Registered Accounts
**Given** I open the admin user list
**Then** self-registered accounts are marked as such, with the trip they registered through

#### AC 2: Delete Removes Comments
**Given** I delete a user
**Then** all their comments and the replies under them are deleted too, and the confirmation dialog says so

#### AC 3: Privacy Policy
**Given** the privacy policy page
**Then** it describes what is stored for self-registered accounts (name, email, password hash, language, trip access) and for comments (text, visibility, time, author), who can see them, how long they are kept (until deleted by the writer, the owner, or with the account), and the mails that are sent

**Technical Requirements:**
- Cascade from `User` to authored comments in the schema (see 19.1), not hand-written deletes
- Privacy text follows the configuration pattern of Story 17.2; strings in English and German
- Ships together with or before 19.5

**Testing Requirements:**
- Deleting a user removes their comments and the replies under them; other comments stay
- Admin list shows the self-registered marker and trip

**Source:** User request, 2026-12-22
**Priority:** High
**Story Points:** 2
```

### 4.3 Sprint Status (`sprint-status.yaml`)

Add:

```
  epic-19: backlog
  19-1-comment-on-entries: backlog
  19-2-public-comments-on-share-links: backlog
  19-3-reply-to-and-delete-comments: backlog
  19-4-comment-and-reply-notifications: backlog
  19-5-self-registration-from-a-share-link: backlog
  19-6-remove-unwanted-readers-and-update-privacy-policy: backlog
  epic-19-retrospective: optional
```

---

## 5. Implementation Handoff

**Scope classification:** Moderate. One new epic, additive PRD changes, no replan.

| Role | Responsibility |
|---|---|
| PM (John) | Apply the PRD and epics changes after approval; add Epic 19 to `sprint-status.yaml` |
| Dev (Amelia) | Create and implement stories in order 19.1 → 19.4, then 19.6 and 19.5 together; `prisma migrate deploy` on prod per story with a migration |
| Tommy | Confirm D-A to D-G; review the privacy-policy wording before 19.5 goes live |

**Success criteria:**
- An existing viewer can leave a public and a private comment; anonymous share visitors see only the public one.
- Tommy gets a mail for each new comment, answers it, and the reader gets a mail with the answer.
- A stranger with the share link registers, confirms by mail, is a viewer of exactly that trip and can comment, with no admin step.
- Deleting that stranger's account removes all their comments.
- All new UI and mail strings exist in English and German; no private comment ever reaches a share-link response.
