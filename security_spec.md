# Firestore Security Specification — RR 教練更新排程與名單管理系統

## 1. Data Invariants

1. **Default-Deny Baseline**: Every path not explicitly matched is denied for both read and write.
2. **Verified Identity Mandate**: All write operations require `request.auth != null && request.auth.token.email_verified == true`.
3. **Atomic Capacity Integrity (`rr_sessions` <-> `registrations`)**:
   - A coach registration cannot be created unless the referenced `rr_sessions/{sessionId}` exists, is published (`isPublished == true`), is `open`, and its `bookedCount` increments by exactly `+1` (along with the matching `branchACount` or `branchBCount`) in the same atomic transaction/batch.
   - A coach registration cannot be cancelled (deleted) by a coach unless the referenced `rr_sessions/{sessionId}` is not `closed` and its `bookedCount` decrements by exactly `-1` in the same atomic transaction/batch.
   - `bookedCount == branchACount + branchBCount` and `0 <= bookedCount <= capacity` must hold on every write.
4. **Terminal State Locking**: Once an admin sets `rr_sessions/{sessionId}.status == 'closed'`, coaches cannot book or cancel registrations for that session; only admins can modify or reopen it.
5. **PII Isolation**:
   - `/users/{userId}` contains private email and profile details; readable and writable only by the owning user (and admins for `get`).
   - `/registrations/{registrationId}` contains coach names, emails, and remarks; readable only by the owning coach (`resource.data.coachUid == request.auth.uid`) or authorized staff (`isBootstrappedAdmin()` / `isStaffOnDoc(resource.data)`). Coaches can never scrape other coaches' personal details.
6. **Zero-Lookup List Queries**: `allow list` rules never invoke `get()` or `exists()`; they strictly validate `resource.data` against `request.auth.uid`, `resource.data.isPublished`, `isBootstrappedAdmin()`, or bounded `resource.data.staffEmails`.
7. **Temporal & Structural Integrity**:
   - Every document ID path variable is validated by `isValidId()` (`^[a-zA-Z0-9_\-]+$`, length 1..128) on single-document operations (`get`, `create`, `update`, `delete`).
   - Every string field enforces `.size()` bounds matching `firebase-blueprint.json`.
   - Every `create` requires `createdAt == request.time && updatedAt == request.time`; every `update` preserves `createdAt` and requires `updatedAt == request.time`.

## 2. Relationship Map

- `/settings/organization`: Master configuration (branch labels, announcement, bounded `staffEmails` <= 10). Only editable by Admins; readable via `get` by signed-in users.
- `/users/{userId}`: Private profile keyed by Firebase Auth UID. Owned strictly by `userId`.
- `/rr_sessions/{sessionId}`: Master source of truth for available RR dates and aggregate capacity counters (`capacity`, `bookedCount`, `branchACount`, `branchBCount`).
- `/registrations/{registrationId}`: Child booking referencing `sessionId` and owned by `coachUid` (with deterministic ID `{sessionId}_{coachUid}` for coach self-bookings to prevent duplicates).

## 3. The "Dirty Dozen" Adversarial Payloads

1. **Identity Spoofing on Registration Create**: Coach A (`uid: coachA`) tries to create `/registrations/sess1_coachB` with `coachUid: "coachB"`. Expected: `PERMISSION_DENIED`.
2. **Shadow / Ghost Field Injection**: Coach A tries to create a registration with an extra field `isAdmin: true`. Expected: `PERMISSION_DENIED`.
3. **Orphaned Capacity Bypass (Non-Atomic Registration)**: Coach A creates `/registrations/sess1_coachA` without incrementing `rr_sessions/sess1.bookedCount` in the same batch/transaction. Expected: `PERMISSION_DENIED`.
4. **Orphaned Counter Tampering (Non-Atomic Session Update)**: Coach A increments `rr_sessions/sess1.bookedCount` directly without creating `/registrations/sess1_coachA`. Expected: `PERMISSION_DENIED`.
5. **Over-Capacity Booking**: Coach A tries to book when `bookedCount == capacity` or set `bookedCount > capacity`. Expected: `PERMISSION_DENIED`.
6. **Closed Session Mutation (Terminal State Violation)**: Coach A attempts to book or cancel a session whose `status` is `'closed'`. Expected: `PERMISSION_DENIED`.
7. **Privilege Escalation via Settings**: Non-admin Coach A attempts to write `/settings/organization` to add their email to `staffEmails`. Expected: `PERMISSION_DENIED`.
8. **Email Spoofing (Unverified Admin Email)**: User with `email: "b5200345@gmail.com"` but `email_verified: false` attempts to list all registrations or create a session. Expected: `PERMISSION_DENIED`.
9. **PII Scraping (`registrations` List)**: Coach A attempts to `list` all documents in `/registrations` without restricting to `coachUid == coachA`. Expected: `PERMISSION_DENIED`.
10. **PII Cross-User `get` (`/users`)**: Coach A attempts to `get` `/users/coachB`. Expected: `PERMISSION_DENIED`.
11. **Resource / ID Poisoning**: Attacker attempts to write to `/rr_sessions/` with a 500-character document ID or a 5,000-character `notes` string. Expected: `PERMISSION_DENIED`.
12. **Timestamp Forgery & Immutable Field Mutation**: Coach A attempts to update their registration with a client-forged `updatedAt` timestamp or mutate `createdAt` / `sessionId` / `branch`. Expected: `PERMISSION_DENIED`.
