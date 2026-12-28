# MashOS v1.8.0 Security Specification & Payload-First Rule Design

## Phase 0: Data Invariants
1. **Default-Deny Global Net**: Any unmatched Firestore path or operation is denied (`match /{document=**} { allow read, write: if false; }`).
2. **Strict Owner Isolation (`/users/{userId}/...`, `/mashos_cloud/{docId}`)**: A user can only read, create, update, or delete their own documents when `request.auth != null && request.auth.uid == userId` (or `resource.data.ownerUid == request.auth.uid`). No cross-tenant reads or writes are permitted.
3. **No Plaintext Credentials in Firestore**: No document in `/cloud_accounts`, `/users`, `/account_directory`, or `/public_profiles` may store a `password` field; writes containing `password` are explicitly rejected by `hasOnly(...)` key allowlists.
4. **Path Variable Hardening (`isValidId`)**: All document IDs (`userId`, `fileId`, `projectId`, `convId`, `msgId`, `docId`, `moId`, `aliasKey`, `accId`) must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, length `1..128`) on single-document operations.
5. **PII Isolation**: `/public_profiles/{moId}` must NEVER store `email`, `phone`, `address`, or `password`. Email/profile PII lives strictly under owner-isolated `/users/{userId}/profile/{docId}`. `/account_directory/{aliasKey}` supports single-document `get` only (`allow get: if isValidId(aliasKey); allow list: if false;`) for pre-sign-in username/MO-ID resolution and never stores passwords or personal profiles.
6. **Master Gate & Participant Scoping (`/conversations/{convId}/messages/{msgId}`)**: Direct conversations restrict `get`, `list`, `create`, and `update` strictly to users whose Firebase Auth `uid` is in `participantUids` (or `convId == 'global_mass_chat'`). `global_mass_chat` updates are restricted strictly to last-message telemetry fields (`participants`, `participantUids`, `isPublic`, `groupName` cannot be altered). Message reads/writes fetch parent conversation membership via `get()`. Messages cannot impersonate another `senderUid`.
7. **Schema & Bounds Enforcement (Anti-Update-Gap & Denial-of-Wallet Prevention)**: Every write (`create` and `update`) calls its standalone `isValid*(incoming())` helper enforcing required fields (`hasAll`), strict key allowlists (`hasOnly` — blocking shadow fields like `isAdmin` or `password`), type checks, array `.size()` limits, and string `.size()` bounds. Every `update` preserves immutable ownership (`ownerUid`/`uid`/`senderUid`) and constrains mutable fields with `affectedKeys().hasOnly(...)`.
8. **Secure List Queries**: No `allow list: if true;` or `allow list: if isSignedIn();` on user-owned or private collections; every `allow list` checks `resource.data` against `request.auth.uid` (or explicit public channel ID `global_mass_chat`).

---

## Dirty Dozen Attack Payloads (Must All Return `PERMISSION_DENIED`)
1. **Unauthenticated User Profile Read/Write**: Unauthenticated `get`/`set` on `/users/uid_alice/files/root_structure`.
2. **Cross-Tenant User Data Tampering**: Signed-in `uid_bob` attempting `get`/`set`/`delete` on `/users/uid_alice/profile/info` or `/users/uid_alice/app_playgroundc/proj1`.
3. **Plaintext Password Injection**: Writing `{ uid: 'uid_alice', ownerUid: 'uid_alice', username: 'alice', userId: 'MO1111', password: 'secret' }` into `/cloud_accounts/acc_alice` or `/account_directory/user_alice`.
4. **Shadow / Ghost Field Injection on Create/Update**: Writing `{ uid: 'uid_alice', username: 'alice', isAdmin: true, role: 'superadmin' }` into `/users/uid_alice/profile/info`.
5. **PII Injection into Public Profile**: Writing `{ userId: 'MO1111', ownerUid: 'uid_alice', name: 'Alice', email: 'alice@example.com' }` into `/public_profiles/MO1111`.
6. **Public Profile Hijack by Non-Owner**: `uid_bob` updating existing `/public_profiles/MO1111` (owned by `uid_alice`) to change `ownerUid` or `name`.
7. **Unauthorized DM Conversation Snooping / Listing**: `uid_eve` attempting `get` or `list` (collection query without matching `uid_eve in participantUids`) on `/conversations/MO1111__MO2222`.
8. **Message Sender Spoofing / Master Gate Bypass**: `uid_bob` creating a message in `/conversations/MO1111__MO2222/messages/m1` where `senderUid: 'uid_alice'`, or `uid_eve` reading/writing messages inside a private DM she does not belong to.
9. **Path ID Poisoning (1.5KB Junk Doc ID)**: Attempting `create` at `/users/uid_alice/app_board/<1500-char-id>` or `/account_directory/bad..id`.
10. **Denial-of-Wallet Oversized String / Unbounded Array**: Writing a >1MB string or `participantUids` array of size 25 into `/conversations/grp_big` (`<= 12` max).
11. **Collection Enumeration (`list` scraping)**: Unauthenticated or authenticated user calling `getDocs(collection(db, 'account_directory'))` or `getDocs(collection(db, 'public_profiles'))` or `getDocs(collection(db, 'cloud_accounts'))` as non-owner.
12. **Immutable Ownership Tampering on Update**: Authenticated user updating an existing `/mashos_cloud/fs_uid_alice` or `/users/uid_alice/app_board/b1` document to change `ownerUid` / `ownerKey` / `createdAt`.
13. **Wireless PII Isolation & Cross-Tenant Signal Snooping**: Reject writing `email`/`password` into `/wireless_peers`, reject listing non-discoverable peers of another user, reject reading/creating/deleting `/wireless_signals` where caller is neither `fromUid` nor `toUid` (or spoofing `fromUid != request.auth.uid`).
14. **Encrypted Google Account Connection Persistence (`/users/{userId}/google_connections/{accountId}`)**: Reject plaintext `accessToken`, `refreshToken`, `token`, `clientSecret`, `password`, `isAdmin`, or `role` fields; require AES-256-GCM `ciphertext` + `iv`, strict owner isolation (`isOwner(userId)` + `ownerUid == request.auth.uid`), and immutable `id`/`ownerUid`/`provider`/`email`/`connectedAt`.

