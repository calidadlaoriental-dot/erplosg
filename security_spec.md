# Security Specification — APPCC Obrador Ventilla Firestore

## 1. Data Invariants
1. **Default Deny & Membership Gate**: Every collection under `/obradores/{obradorId}/...` requires an authenticated, email-verified user who is either the bootstrapped admin (`calidad.laoriental@gmail.com`) or an active member document in `/obradores/{obradorId}/members/{request.auth.uid}`.
2. **Identity & Immutability**: `authorUid`, `ownerId`, `obradorId`, and `createdAt` are enforced against `request.auth.uid`, path variables, and `request.time` on creation, and cannot be altered on updates.
3. **PII Isolation**: Member emails live exclusively in `/obradores/{obradorId}/members/{memberUid}/private/pii`, readable and writable only by the owner UID or an obrador admin.
4. **Action-Based Updates & Terminal State Locking**: Updates only allow whitelisted `affectedKeys()` per action, re-run full schema validation, and lock records once `estado == 'Cerrada'` unless overridden by an obrador admin.
5. **Bounded Payloads & IDs**: All document IDs match `^[a-zA-Z0-9_\\-]+$` (`<= 128` chars), all strings enforce explicit `.size()` bounds, and arrays/maps are size-capped to avoid 1MB exhaustion.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read/Write**: Anonymous client attempts `get` or `create` on `/obradores/obrador_ventilla/records/r1` -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: Signed-in user with `email_verified: false` attempts to create an APPCC record -> `PERMISSION_DENIED`.
3. **Bootstrapped Email Spoofing**: User with `email: 'calidad.laoriental@gmail.com'` and `email_verified: false` attempts admin write -> `PERMISSION_DENIED`.
4. **Non-Member Read / Query Scraping**: Signed-in verified outsider not in `members` runs `list` on `/obradores/obrador_ventilla/records` -> `PERMISSION_DENIED`.
5. **Identity Spoofing**: Member `uid_a` tries to create a record with `authorUid: 'uid_b'` -> `PERMISSION_DENIED`.
6. **Privilege Escalation on Member Doc**: Non-admin member attempts to update their own `role` to `'admin'` in `/obradores/obrador_ventilla/members/uid_a` -> `PERMISSION_DENIED`.
7. **Shadow Field Injection**: Member includes extra ghost field `isVerified: true` in `records` or `settings` create/update -> `PERMISSION_DENIED`.
8. **Path Poisoning (Oversized ID)**: Client attempts `setDoc` with 500-char ID or invalid characters `../admin` -> `PERMISSION_DENIED`.
9. **Parent Mismatch (Orphaned Cross-Tenant Write)**: Client creates doc under `/obradores/obrador_ventilla/records/r1` with `obradorId: 'other_org'` -> `PERMISSION_DENIED`.
10. **Client Timestamp Tampering**: Client submits `createdAt` or `updatedAt` != `request.time` -> `PERMISSION_DENIED`.
11. **Terminal State Bypass**: Non-admin member attempts to mutate `payload` of a record with `estado == 'Cerrada'` -> `PERMISSION_DENIED`.
12. **PII Cross-Member Snooping**: Member `uid_a` attempts `get` on `/obradores/obrador_ventilla/members/uid_b/private/pii` -> `PERMISSION_DENIED`.
