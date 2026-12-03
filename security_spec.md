# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Identity & Verification**: All writes (`create`, `update`, `delete`) and reads (`get`, `list`) require an authenticated Firebase Auth session with `request.auth.token.email_verified == true`.
2. **Ownership & Admin Partition**:
   - Every `PopulationGroup` and `ResidentHouse` document binds `ownerUid` strictly to `request.auth.uid` at creation time and locks `ownerUid` and `createdAt` as immutable.
   - `isAdmin()` grants elevated read/repair access only to verified bootstrapped admin (`alsaid66900@gmail.com` with `email_verified == true`) or explicit `/admins/{uid}` documents. Users cannot write `/admins`.
3. **Referential Integrity & Atomicity**: A `ResidentHouse` cannot be created unless its parent `/population_groups/{groupId}` exists (`existsAfter`) and belongs to the same `ownerUid` (or caller is `isAdmin()`).
4. **Unique Resident Username Keying**: `ResidentHouse` documents are keyed deterministically by encoded normalized username (`houseId`), making duplicate house creation for the same username fail on duplicate `create` or overwrite-protected rules.
5. **No Ghost Fields & Strict Temporal Integrity**: Every `create` and `update` passes `isValidPopulationGroup` / `isValidResidentHouse`, enforcing `hasAll` + `hasOnly` key allowlists, explicit string `.size()` bounds matching `firebase-blueprint.json`, valid region enums (`'south' | 'north'`), and `request.time` server timestamp equality.

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unauthenticated `create` on `/population_groups/grp_evil` -> **PERMISSION_DENIED**
2. Unverified email spoofing `ownerUid` or admin `email` with `email_verified: false` -> **PERMISSION_DENIED**
3. Shadow/Ghost field injection (`isAdmin: true`, `neighborhoods: [...]`, or `extraField: "hack"`) on `PopulationGroup` create -> **PERMISSION_DENIED**
4. Shadow/Ghost field injection (`neighborhood: "x"` or `extra: 1`) on `ResidentHouse` create/update -> **PERMISSION_DENIED**
5. Client-forged `createdAt` / `updatedAt` timestamp not equal to `request.time` -> **PERMISSION_DENIED**
6. ID poisoning (`groupId` > 128 chars or containing `../$`) -> **PERMISSION_DENIED**
7. Orphaned `ResidentHouse` referencing non-existent `groupId` -> **PERMISSION_DENIED**
8. Cross-user `ResidentHouse` attached to another user's `groupId` -> **PERMISSION_DENIED**
9. Privilege escalation write to `/admins/{uid}` by non-admin -> **PERMISSION_DENIED**
10. Out-of-bounds `splitIndex` (< 1 or > 100) or invalid `region` enum on `PopulationGroup` -> **PERMISSION_DENIED**
11. Mutating immutable `ownerUid`, `houseId`, `normalizedUsername`, or `createdAt` on update -> **PERMISSION_DENIED**
12. Unscoped `list` query without `where('ownerUid', '==', auth.uid)` by non-admin -> **PERMISSION_DENIED**
