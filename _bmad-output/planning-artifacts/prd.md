---
stepsCompleted: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, "step-01b-continue", "step-11-complete"]
inputDocuments:
  - _bmad-output/analysis/product-brief-TravelBlogs-2025-12-20.md
  - _bmad-output/analysis/research/placeholder.md
  - _bmad-output/analysis/brainstorming-session-2025-12-20.md
documentCounts:
  briefs: 1
  research: 1
  brainstorming: 1
  projectDocs: 0
workflowType: 'prd'
lastStep: 10
project_name: 'TravelBlogs'
user_name: 'Tommy'
date: '2025-12-21T13:01:11Z'
---

# Product Requirements Document - TravelBlogs

**Author:** Tommy
**Date:** 2025-12-21T13:01:11Z
**Last Updated:** 2026-12-22

## Executive Summary

TravelBlogs is a web-first app that organizes trips into shareable, map + timeline stories. It lets a trip owner capture entries that blend text and media, invite friends to view or contribute, and preserve a coherent narrative instead of scattered photo dumps. The focus is on structured trip memory, lightweight collaboration, and easy sharing without the noise of social platforms.

### What Makes This Special

TravelBlogs is trip-first, not album-first. The unified map + timeline creates context around each moment, while clear collaboration roles (owner, viewer, contributor) keep sharing intentional and private. A web-first workflow makes organizing and storytelling easier, with simple mobile capture to avoid phone-only lock-in.

## Project Classification

**Technical Type:** web_app  
**Domain:** general  
**Complexity:** low  
**Project Context:** Greenfield - new project

Classification signals: “web app”, “web-first”, “browser” from the product brief and our discussion.

## Success Criteria

### User Success

- Viewers can follow a trip virtually with high-quality media-first entries and clear location context.
- A typical viewer can consume a new entry in a few minutes without needing to navigate across multiple pages.
- Each trip has one entry per day; typical trips run 7–35 days.
- Each entry includes ~1 page of text and 10–15 media files, presented in a way that feels modern and easy to scan.
- Viewers can discover trips by country via a Trips page world map that reflects only trips they’re allowed to view.

### Business Success

- 3-month targets: TBD (active trips, active creators, invited viewers).
- 12-month targets: TBD (retention, repeat trips, growth).
- Primary business KPI: TBD (growth vs engagement vs revenue).

### Technical Success

- Page load time: 5–10 seconds.
- Entry switching: <1 second.
- Trip switching: 2–5 seconds.
- Media upload supports multiple files per entry; single-file upload also supported.
- No offline mode required.

### Measurable Outcomes

- Average entries per trip: 7–35 (aligned to trip length in days).
- Media per entry: 10–15.
- Viewer session: can consume a new entry in a few minutes on a single page.
- Entry navigation meets response-time targets (entry <1s, trip 2–5s).

## Product Scope

### MVP - Minimum Viable Product

- Media-first entry pages with high-quality presentation.
- Map/timeline context that shows where the author is on the trip.
- One-page entry view optimized for quick consumption.
- Multi-file media upload per entry.
- Performance targets for load and navigation.

### Growth Features (Post-MVP)

- Enhanced storytelling layouts for richer media experiences.
- Improved trip overview and discovery of prior entries.
- Optional sharing refinements (roles, access controls).

### Vision (Future)

- Highly immersive “be there” experience for viewers.
- Rich, modern storytelling and presentation that feels like a curated travel journal.

## User Journeys

**Journey 1: Tommy (Creator/Owner) — Turning a Trip Into a Story**
Tommy signs in with his email and password. As a creator, he can create and delete trips and edit all content. He starts a new trip (becoming the owner), then invites friends as viewers. For trusted friends, he optionally enables “contribute,” letting them add or edit entries in this trip only. Each day he adds one entry with a page of text and 10–15 photos, confident viewers can consume it on a single page. The map/timeline view keeps the location context clear.

This journey reveals requirements for: creator role permissions; trip creation/deletion; ownership; viewer invites; optional contribute permissions per trip; entry creation/editing; map/timeline context.

**Journey 2: Lina (Viewer with Contribute Enabled) — Helping Tell the Story**
Lina is a viewer in the system, but the trip owner enables contribute on this specific trip. She can add her own entries and edit existing ones for that trip, while she still can’t create or delete trips. Updates appear quickly so everyone sees the story evolve.

This journey reveals requirements for: viewer role with per‑trip contribute permissions; entry create/edit permissions within a trip; fast update propagation.

**Journey 3: Markus (Viewer) — Following the Trip in Minutes**
Markus is invited as a viewer and can only view the trip. He sees a media‑first entry page with clear location context and finishes in a few minutes. He doesn’t need to navigate across multiple pages to understand today’s update, and can quickly open the newest entry.

This journey reveals requirements for: viewer‑only access; media‑first entry display; one‑page entry layout; quick access to latest entry; location context.

**Journey 4: Admin (Setup + User Management) — Establishing the System**
On first launch, the system creates an admin account. The admin signs in, creates additional users, and assigns them as creator or viewer. This makes it easy to onboard a small group and keep permissions simple.

This journey reveals requirements for: initial admin creation; user management; system roles (creator/viewer); credential management.

**Journey 5: Eva (Reader via Share Link) — Joining the Conversation**
Eva follows a trip through the public link a friend posted. On an entry about a town she knows, she wants to suggest a restaurant. She chooses "create an account", enters her name and email, confirms through the mail she receives and sets a password. She is now a viewer of this trip and leaves her tip as a public comment. Another reader asks the author a private question; Tommy gets a mail, answers it, and the reader gets a mail with the answer. When someone misbehaves, Tommy deletes their account and all of their comments disappear with it.

This journey reveals requirements for: self-registration from a share link; automatic per-trip viewer access; comments with public/private visibility; replies by the author side; comment and reply notifications; deleting accounts together with their comments.

### Journey Requirements Summary

- Authentication with email‑as‑username and password.
- System roles: creator, viewer.
- Admin can create users and assign roles.
- Creators can create/delete trips and edit all content.
- Trip owners can invite viewers and optionally enable per‑trip contribution.
- Viewers default to read‑only unless contribute is enabled by the trip owner.
- Media‑first entry creation and single‑page entry viewing.
- Map/timeline context for “where they are now.”
- Fast entry switching and trip switching per performance targets.
- Signed-in readers can comment on entries, publicly or privately; the author side can reply.
- Visitors with a share link can create their own account and become viewers of that trip.

## Web App Specific Requirements

### Project-Type Overview

TravelBlogs is a single‑page web application focused on private trip journaling and sharing. It prioritizes media‑first storytelling, simple navigation, and role‑based access.

### Technical Architecture Considerations

- SPA architecture; no MPA requirements.
- Private use; SEO is not required.
- No real‑time updates; viewers can refresh to see new entries.
- Support current versions of all common browsers.

### Browser Matrix

- Chrome (current), Safari (current), Firefox (current), Edge (current).

### Responsive Design

- Responsive layout for desktop and mobile browsers, prioritizing media display and readability.

### Performance Targets

- Page load: 5–10 seconds.
- Entry switching: <1 second.
- Trip switching: 2–5 seconds.

### Accessibility Level

- No special accessibility requirements beyond standard good practices.

### Implementation Considerations

- Optimize media loading and rendering for fast entry switching.
- Ensure role‑based access is enforced on the client and server.

## Project Scoping & Phased Development

### MVP Strategy & Philosophy

**MVP Approach:** Platform MVP — build the foundation for future expansion while keeping the initial scope lean.  
**Resource Requirements:** Small team focused on core trip + entry flows, media handling, and basic sharing.

### MVP Feature Set (Phase 1)

**Core User Journeys Supported:**
- Creator/Owner (single user or small trusted group)

**Must-Have Capabilities:**
- Lightweight creator sign-in (single account)
- Create trips
- Add daily blog entries per trip
- Entry content: ~1 page of text + 10–15 media files
- Media-first entry display optimized for quick consumption
- Basic sharing for trusted friends (no full user management)

### Post-MVP Features

**Phase 2 (Post-MVP):**
- User management (admin, creator/viewer roles)
- Trip-level permissions (viewer vs contributor)
- Role-based access controls
- Improved sharing controls

**Phase 3 (Expansion):**
- Map features and timeline visualization
- Coordinate extraction from photos
- Richer storytelling layouts and discovery
- Global Trips page world map for country-based navigation (scratch-map view)

**Phase 5 (Reader Engagement):**
- Comments on entries with public/private visibility and author replies
- Self-registration of readers from a share link

### Risk Mitigation Strategy

**Technical Risks:** Media handling and performance at scale → validate with realistic media sizes early.  
**Market Risks:** Viewer value unclear → focus MVP on “quick, media-first consumption.”  
**Resource Risks:** If time is limited, defer collaboration roles and maps until after core entry flow is stable.

## Functional Requirements

### Accounts & Roles (MVP + Post‑MVP)

- FR0: Lightweight creator sign-in (single account) for trip/entry management; shareable links remain public. (Phase 1)
- FR1: Admin can create user accounts. (Phase 2) — from Phase 4 via invitation email, see FR42.
- FR2: Admin can assign a user role as creator or viewer. (Phase 2)
- FR3: System can authenticate users with email and password. (Phase 2)
- FR4: Creators can sign in and access their trips and entries. (Phase 2)
- FR5: Viewers can sign in and access trips they’re allowed to view. (Phase 2)

### Trip Management

- FR6: Creators can create trips. (Phase 1)
- FR7: Creators can edit trip metadata (name, dates, cover). (Phase 1)
- FR8: Creators can delete trips. (Phase 2)
- FR9: System can display a list of trips for a creator. (Phase 1)

### Entry Management

- FR10: Creators can add a blog entry to a trip. (Phase 1)
- FR11: Creators can edit a blog entry. (Phase 1)
- FR12: Creators can delete a blog entry. (Phase 1)
- FR13: Each entry can include a text body. (Phase 1)
- FR14: Each entry can include multiple media files. (Phase 1)
- FR15: System can display entries in a trip in chronological order. (Phase 1)

### Media Handling

- FR16: Users can upload multiple media files in one entry. (Phase 1)
- FR17: System can display media‑first entry pages. (Phase 1)
- FR18: System can show media in a gallery/carousel within an entry. (Phase 1)

### Sharing & Access

- FR19: Creators can generate a shareable link to a trip. (Phase 1)
- FR20: Anyone with the shareable link can view the trip. (Phase 1)
- FR21: Creators can invite specific users to a trip as viewers. (Phase 2)
- FR22: Creators can enable a viewer to contribute to a trip. (Phase 2)
- FR23: Viewers can view trips they are invited to. (Phase 2)
- FR24: Viewers with contribution enabled can add entries to that trip. (Phase 2)
- FR25: Viewers with contribution enabled can edit entries in that trip. (Phase 2)

### Map & Location (Expansion)

- FR26: System can display a trip map view with entry locations. (Phase 3)
- FR27: System can display a timeline view tied to map locations. (Phase 3)
- FR28: System can extract coordinates from photo metadata. (Phase 3)

### Trips Page World Map (Extension)

- FR34: System can display a world map above the Trips list with all countries shown in a dark base state. (Phase 3)
- FR35: Countries with at least one **visible** trip (based on story country) render in a lighter state. (Phase 3)
- FR36: Hovering a country shows a popup list of trip titles that include at least one story in that country. (Phase 3)
- FR37: Clicking a trip in the popup navigates directly to that trip’s detail page. (Phase 3)
- FR38: Access control is enforced so countries only reflect trips visible to the current viewer. (Phase 3)
- FR39: Map navigation is additive; the existing Trips list remains fully usable. (Phase 3)

### Navigation & Viewing

- FR29: Users can view a trip overview with latest entries. (Phase 1)
- FR30: Users can open an entry in a single‑page view. (Phase 1)
- FR31: Users can navigate between entries in a trip. (Phase 1)

### Administration (Post‑MVP)

- FR32: Admin can manage user access and roles. (Phase 2)
- FR33: Admin can deactivate users. (Phase 2)

### Account Mails (Extension)

- FR40: System can send email to account holders through a configured mail server; in development and tests mail is captured instead of sent. (Phase 4)
- FR41: Users can request a password-reset link by email from the sign-in page and set a new password through it. (Phase 4)
- FR42: Admin can create an account by entering name, email, role and language; the system emails an invitation link where the new user sets their own password. (Phase 4)
- FR43: Admin can resend an invitation to an account that has not yet set a password. (Phase 4)
- FR44: Users are notified by email when they are given access to a trip. (Phase 4)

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

## Non-Functional Requirements

### Performance

- Page load time: 5–10 seconds under typical home broadband.
- Entry switching: <1 second.
- Trip switching: 2–5 seconds.
- Media upload supports multi‑file uploads for a typical entry (10–15 files) under normal consumer bandwidth.

### Security

- Use HTTPS for all traffic.
- When user management is introduced (Phase 2), passwords are stored using secure hashing.
- Shareable links are unguessable.
- Password-reset and invitation links are single-use, expire (reset: 1 hour, invitation: 7 days), and are stored only as a hash.
- Mail-sending flows never reveal whether an email address has an account, and never write passwords, tokens, links or message bodies to logs.
- Self-registration is only possible through a valid share link; a revoked or regenerated link no longer allows registration.
- Self-registration never reveals whether an email address already has an account; the response and the timing are the same in both cases.
- Comment text is stored and rendered as plain text; no HTML is interpreted.

### Scalability

- Designed for small groups (typically up to 15 viewers per trip); self-registration may exceed this and that is acceptable, not a hard limit.
- Support low concurrency: 2–3 concurrent viewers.

### Operational Requirements (Deferred)

- Storage limits: Not defined for MVP.
- Data retention: Not required for MVP.
- Monitoring/alerting: Deferred until after MVP.
- Backups: Not required for MVP; manual full-path copy is acceptable.
