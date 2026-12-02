# News Hub 24+ Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Default-Deny Baseline**: Every unspecified collection or path is denied by `match /{document=**} { allow read, write: if false; }`.
2. **Verified Identity**: All authenticated writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Admin Authority**: Administrative operations (`admins`, `frontpage_updates` mutations, `seo_settings` mutations, viewing other users' `ghanapay_accounts` or `transaction_logs`) require either verified bootstrap owner email `newshub24plus@gmail.com` or an existing `/admins/$(request.auth.uid)` record. Self-assignment to `/admins` is impossible.
4. **Front-Page Updates (`frontpage_updates/{updateId}`)**:
   - Publicly readable (`get`, `list`) since they represent published public news dispatches without PII.
   - Only verified admins may create, update, or delete dispatches; `tags` is strictly bounded (`1..10` items, first element string `<= 40` chars); every string has strict `.size()` bounds; `createdAt` is immutable and equals `request.time` on creation.
5. **Dynamic SEO Settings (`seo_settings/{settingId}`)**:
   - Single-document public `get` allowed (so search crawlers & visitors receive global meta configuration without PII); `list` disabled; writes strictly restricted to verified admins with exact allowed keys and bounded sizes.
6. **GhanaPay Login Accounts (`ghanapay_accounts/{userId}`)**:
   - Contains PII (`email`, `momoNumber`). Strictly isolated to `isOwner(userId)` or `isAdmin()` for `get`; `list` enforces `existing().uid == request.auth.uid` (zero `get()`/`exists()` inside `allow list`).
   - Users cannot escalate roles, change `uid`, or forge `createdAt`.
7. **Transaction Logs (`transaction_logs/{txId}`)**:
   - Contains financial PII (`payerEmail`, `payerPhone`, `recipientPhone`). Strictly isolated to `existing().ownerUid == request.auth.uid` or admin.
   - Creation requires an existing `ghanapay_accounts/$(incoming().ownerUid)` record (relational consistency check) and enforces `incoming().ownerUid == request.auth.uid`, `amountGhs > 0`, `totalGhs >= amountGhs`, `currency == 'GHS'`, and `createdAt == request.time`.
   - **Terminal State Locking**: Once `status` reaches `'completed'` or `'reversed'`, non-admins cannot update the log. Financial logs cannot be deleted (`allow delete: if false;`).
8. **Creator Notifications (`creator_notifications/{notificationId}`)**:
   - Strictly owner- and admin-isolated (`existing().ownerUid == request.auth.uid || isAdmin()`).
   - Creation enforces `incoming().ownerUid == request.auth.uid`, valid enum `type`, bounded string lengths, `createdAt == request.time`, and `updatedAt == request.time`.
   - Updates are restricted to marking `read` status with `updatedAt == request.time` and immutable financial/type fields (`id`, `ownerUid`, `type`, `actualAmountUsd`, `createdAt`).
9. **Airtime Bundle Conversions (`airtime_bundle_conversions/{conversionId}`)**:
   - Strictly owner- and admin-isolated (`existing().ownerUid == request.auth.uid || isAdmin()`). List queries evaluate `existing().ownerUid == request.auth.uid || isBootstrapAdmin()` directly without relational `get()`/`exists()` reads.
   - Creation requires `isVerifiedSignedIn()`, valid path ID, `incoming().ownerUid == request.auth.uid`, `creatorNetUsd >= 0.01`, bounded string/numeric fields, and `createdAt == request.time`.
   - Financial audit records are strictly immutable (`allow update: if false; allow delete: if false;`).
10. **Mother App Connections (`mother_app_connections/{connectionId}`) & Mother App Revenue Events (`mother_app_revenue_events/{eventId}`)**:
   - `mother_app_connections`: Admin-managed Base44 Mother App link (`isAdmin()` required for create/update; owner or admin reads; `list` disabled).
   - `mother_app_revenue_events`: Owner-isolated immutable monetization audit records (`existing().ownerUid == request.auth.uid || isAdmin()`, `list` avoids relational reads, `allow update: if false; allow delete: if false;`).
11. **Verifiable SHA-256 Ledger Records (`verifiable_ledger_records/{recordId}`)**:
   - Strictly owner- and admin-isolated (`existing().ownerUid == request.auth.uid || isAdmin()`, `list` evaluates ownership/bootstrap admin without relational `get()`/`exists()` reads).
   - Enforces valid 64-char hex SHA-256 `prevHash` and `recordHash`, live production `settlementMode` (`live_configured` or `live_treasury_ledger`), `seq >= 1`, non-negative balances, and `createdAt == request.time`.
   - Strictly append-only and immutable (`allow update: if false; allow delete: if false;`).
12. **MTN MoMo Withdrawal Orders (`momo_withdrawal_orders/{withdrawalId}`)**:
   - Strictly owner- and admin-isolated (`existing().ownerUid == request.auth.uid || isAdmin()`).
   - Creation enforces `isVerifiedSignedIn()`, valid SHA-256 `verifiableRecordHash`, positive `amountUsd`/`netSettledUsd`, `createdAt == request.time`, and `updatedAt == request.time`.
   - **Terminal State Locking**: Only verified admins may update `status` from non-reversed to `'Reversed'` (`affectedKeys().hasOnly(['status', 'updatedAt'])`); deletions are permanently denied (`allow delete: if false;`).
13. **Creator Profile Snapshots (`creator_profile_snapshots/{profileId}`)**:
   - Strictly admin/owner-isolated (`existing().ownerUid == request.auth.uid || isAdmin()`); `allow create` and `allow update` require `isAdmin()`, bounded follower/view/audience/wallet numbers, `createdAt == request.time` on creation, `updatedAt == request.time` on write, immutable `id`/`ownerUid`/`createdAt`, and `allow delete: if false`.
14. **System Annual Updates (`system_annual_updates/{releaseId}`)**:
   - Non-PII public system release manifest (`allow get: if isValidId(releaseId); allow list: if true;`).
   - Creation strictly restricted to verified admins (`isAdmin()`), validating `isValidSystemAnnualUpdate(incoming())` (valid `sha256Digest`, bounded `tasksCompleted` 1..12, `releaseYear` 2024..2100, `createdAt == request.time`). Updates and deletions are permanently denied (`allow update: if false; allow delete: if false;`).
15. **Continental Followers (`continental_followers/{followerId}`)**:
   - Public non-PII continental follower profiles across Europe, Africa, America, and Asia (`allow get: if isValidId(followerId); allow list: if true;`).
   - Creation requires `isVerifiedSignedIn()`, valid path ID, `incoming().ownerUid == request.auth.uid`, valid target continent enum (`Europe`, `Africa`, `America`, `Asia`), bounded `preferredDesks` (1..6) and `feedChannels` (1..5), and `joinedAt == request.time && updatedAt == request.time`. Updates restricted to owner or admin with immutable `id`, `ownerUid`, `joinedAt`, and `verifiedMember`.
16. **Continental Trend Waves (`continental_trend_waves/{waveId}`)**:
   - Public non-PII multi-continent feed trending receipts (`allow get: if isValidId(waveId); allow list: if true;`).
   - Creation strictly restricted to verified admins (`isAdmin()`), validating bounded `continents` (1..4) and `channels` (1..6), numeric bounds on `trendScoreBoost` and `targetReachEstimate`, and `createdAt == request.time`. Updates denied; deletion admin-only.

---

## 2. The "Dirty Dozen" Attack Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated Transaction Creation**: Anonymous/unauthenticated user attempts `CREATE /transaction_logs/tx_unauth_01`.
2. **Unverified Email Write**: Signed-in user with `email_verified: false` attempts `CREATE /ghanapay_accounts/{uid}` or `/transaction_logs/{txId}`.
3. **Identity Spoofing on GhanaPay Profile**: Attacker `uid_A` attempts `CREATE /ghanapay_accounts/uid_A` with `uid: "uid_B"`.
4. **Admin Self-Escalation**: Non-admin user `uid_A` attempts `CREATE /admins/uid_A` with `role: "admin"`.
5. **Email Spoofing Attack**: User with `email: "newshub24plus@gmail.com"` and `email_verified: false` attempts `CREATE /seo_settings/global`.
6. **PII Blanket Read on GhanaPay Account**: Signed-in `uid_A` attempts `GET /ghanapay_accounts/uid_B` (another user's MoMo profile).
7. **Collection Scraping List on Transaction Logs**: Signed-in `uid_A` executes an unfiltered `LIST /transaction_logs` query expecting documents belonging to `uid_B`.
8. **Shadow / Ghost Field Injection**: Signed-in `uid_A` attempts `UPDATE /ghanapay_accounts/uid_A` injecting `isSuperAdmin: true` or `balanceGhs: 999999`.
9. **Value Poisoning / Resource Exhaustion**: Attacker attempts `CREATE /frontpage_updates/upd_poison` with a `title` > 240 chars or `tags` array > 10 items.
10. **ID Poisoning**: Attacker attempts `CREATE /transaction_logs/${'a'.repeat(200)}` or path with invalid characters (`tx$bad`).
11. **Terminal State Mutation**: Signed-in `uid_A` attempts `UPDATE /transaction_logs/tx_done` (where `status == 'completed'`) to alter `amountGhs` or `status` back to `'pending'`.
12. **Timestamp Forgery & Orphaned Transaction**: Attacker `uid_A` attempts `CREATE /transaction_logs/tx_orphan` with `createdAt` set to a client-chosen past timestamp OR without an existing `/ghanapay_accounts/uid_A` document.
