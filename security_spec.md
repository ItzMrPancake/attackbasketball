# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants & Master Source of Truth
- **Default-Deny Baseline**: Catch-all `match /{document=**} { allow read, write: if false; }` denies every undeclared path.
- **Identity & Role Integrity**:
  - `isVerifiedUser()` requires `request.auth != null && request.auth.token.email_verified == true`.
  - `isAdmin()` requires `isVerifiedUser()` AND either the bootstrapped owner email (`blaise123bull@gmail.com`) or existence of `/admins/$(request.auth.uid)`.
- **Roster Master Source of Truth (`/members/{memberCode}`)**:
  - Only `isAdmin()` can list, create, update, or delete members.
  - Verified users may perform single-document `get` lookups by exact `memberCode` (no bulk `list` scraping) to verify membership on mobile check-in.
  - `memberCode` must match `^[A-Z0-9-]+$` (length 3..12) and equal `incoming().code`.
- **Check-In Referential & Auth Integrity (`/checkins/{checkinId}`)**:
  - Creating a check-in requires `isVerifiedUser()`, `incoming().createdByUid == request.auth.uid`, `incoming().createdAt == request.time`, and `exists(/databases/$(database)/documents/members/$(incoming().memberCode))`.
  - `allow list` restricts non-admin queries strictly via `resource.data.createdByUid == request.auth.uid`; admins may list all check-ins.
  - Check-ins are immutable (`allow update: if false`), and only `isAdmin()` may clear/delete logs.
- **Station Settings (`/settings/station`) & Admins (`/admins/{adminUid}`)**:
  - Only `isAdmin()` can write settings or add/remove staff admins; an admin cannot delete their own `/admins/{uid}` document.

## 2. The "Dirty Dozen" Attack Payloads (All Must Yield PERMISSION_DENIED)
1. **Unauthenticated Member Read**: Unauthenticated `get` or `list` on `/members/3050`.
2. **Member Roster Scraping by Non-Admin**: Non-admin verified user calling `list` on `/members`.
3. **Shadow Ghost Field on Member Create**: Admin or user sending `{ code: "3050", name: "Jordan Bell", updatedBy: uid, createdAt: serverTimestamp, updatedAt: serverTimestamp, role: "admin" }`.
4. **Email Spoofing Admin Bypass**: Token with `email: "blaise123bull@gmail.com"` and `email_verified: false` writing `/members/3050`.
5. **Unregistered Member Check-In**: Verified user creating `/checkins/chk_1` with `memberCode: "9999"` when `/members/9999` does not exist.
6. **Impersonated Check-In UID**: Verified user creating `/checkins/chk_1` with `createdByUid: "other-uid"`.
7. **Forged Client Timestamp**: Verified user creating `/checkins/chk_1` with a backdated `createdAt` instead of `request.time`.
8. **Check-In Log Tampering**: Non-admin or admin attempting `update` on `/checkins/chk_1` to alter `memberCode` or `memberName`.
9. **Check-In List Scraping by Non-Admin**: Non-admin calling `list` on `/checkins` without scoping `where('createdByUid', '==', uid)` (matches documents owned by another user).
10. **Path ID Poisoning**: Creating `/members/bad$id_too_long_...` or `/members/1042` with mismatched `code: "9999"`.
11. **Non-Admin Settings Override**: Non-admin updating `/settings/station` (`autoResetSeconds: 1`).
12. **Self-Privilege Escalation**: Non-admin verified user creating `/admins/$(request.auth.uid)`.
