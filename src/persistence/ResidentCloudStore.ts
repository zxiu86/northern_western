import { User } from 'firebase/auth';
import {
  Timestamp,
  Unsubscribe,
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { RegionId } from '../api/APIContract';
import { WorldAPI } from '../api/WorldAPI';
import { findStrictDistrictAtPoint } from '../world/DistrictDefinitions';
import {
  PersistedGroupHydrationInput,
  PersistedHouseHydrationInput,
  PopulationGroup,
  PopulationHouseType,
  PopulationSystem,
  ResidentRecord,
  encodeUsernameDocId,
  normalizeResidentUsername,
} from '../population/PopulationSystem';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  handleFirestoreError,
  signInWithGooglePopup,
  signOutFirebase,
  subscribeFirebaseAuth,
  testConnection,
} from './firebaseApp';

const LOCAL_STORAGE_KEY = 'rivercity_resident_world_v2';

interface LocalSnapshotPayload {
  version: 1;
  savedAt: string;
  groups: PersistedGroupHydrationInput[];
  houses: PersistedHouseHydrationInput[];
}

export interface CloudSyncUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}

export interface CloudSyncState {
  user: CloudSyncUser | null;
  status: 'offline-local' | 'connecting' | 'synced' | 'syncing' | 'error';
  lastSyncedAt: string | null;
  cloudGroupCount: number;
  cloudHouseCount: number;
  localHouseCount: number;
  errorMessage: string | null;
}

type CloudSyncListener = (state: CloudSyncState) => void;

function sanitizeFirestoreId(raw: string, fallback = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return (cleaned || fallback).slice(0, 128);
}

function clampString(raw: string, maxLen: number, fallback = 'item'): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val.length > 0) {
    return val;
  }
  return new Date().toISOString();
}

function buildLocalGroupInput(g: PopulationGroup): PersistedGroupHydrationInput {
  return {
    groupId: sanitizeFirestoreId(g.groupId, 'grp'),
    groupName: clampString(g.groupName, 120, g.groupId),
    region: g.region === 'south' ? 'south' : 'south',
    districtId: g.districtId,
    houseType: g.houseType,
    animationDurationSeconds: Math.min(120, Math.max(0.5, g.animationDurationSeconds || 2.5)),
    ...(g.parentGroupId
      ? { parentGroupId: sanitizeFirestoreId(g.parentGroupId, '') }
      : {}),
    splitIndex: Math.min(100, Math.max(1, Math.round(g.splitIndex || 1))),
    createdAt: g.createdAt || new Date().toISOString(),
  };
}

function buildLocalHouseInput(
  r: ResidentRecord,
  groupNameLookup: Map<string, string>
): PersistedHouseHydrationInput | null {
  if (r.status !== 'ACTIVE' || !r.assignedRegion || !r.position) {
    return null;
  }
  const norm = normalizeResidentUsername(r.normalizedUsername || r.username);
  if (!norm) return null;
  const houseId = sanitizeFirestoreId(r.id || encodeUsernameDocId(norm), encodeUsernameDocId(norm));
  const groupId = sanitizeFirestoreId(r.groupId, 'grp');
  const districtId =
    r.assignedDistrictId ?? findStrictDistrictAtPoint(r.position.x, r.position.z)?.id;
  return {
    houseId,
    elementId: sanitizeFirestoreId(r.elementId, `pop-${groupId}-${houseId}`),
    username: clampString(r.username, 80, norm),
    normalizedUsername: clampString(norm, 80, houseId),
    displayName: clampString(r.displayName || r.username, 100, r.username),
    groupId,
    groupName: clampString(groupNameLookup.get(r.groupId) || groupId, 120, groupId),
    houseType: r.houseType,
    region: 'south',
    ...(districtId ? { districtId } : {}),
    slotId: clampString(r.assignedSlotId || `${r.assignedRegion}-cluster`, 128),
    positionX: Number(r.position.x),
    positionY: Number(r.position.y),
    positionZ: Number(r.position.z),
    rotationY: Number(r.rotationY ?? 0),
    footprintWidth: Math.min(200, Math.max(1, Number(r.footprint?.width ?? 15.4))),
    footprintDepth: Math.min(200, Math.max(1, Number(r.footprint?.depth ?? 11.8))),
    color: clampString(r.color || '#ddd6ca', 32, '#ddd6ca'),
    accentColor: clampString(r.accentColor || '#5c3d28', 32, '#5c3d28'),
    size: r.size || 'medium',
    animationDurationSeconds: 2.5,
    createdAt: r.createdAt || new Date().toISOString(),
  };
}

class ResidentCloudStoreService {
  private started = false;
  private currentUser: User | null = null;
  private authUnsub: (() => void) | null = null;
  private groupsSnapUnsub: Unsubscribe | null = null;
  private housesSnapUnsub: Unsubscribe | null = null;
  private readonly cloudGroupOwners = new Map<string, string>();
  private readonly cloudHouseOwners = new Map<string, string>();
  private readonly cloudHousesById = new Map<string, PersistedHouseHydrationInput>();
  private readonly cloudGroupsById = new Map<string, PersistedGroupHydrationInput>();
  private readonly listeners = new Set<CloudSyncListener>();

  private state: CloudSyncState = {
    user: null,
    status: 'offline-local',
    lastSyncedAt: null,
    cloudGroupCount: 0,
    cloudHouseCount: 0,
    localHouseCount: 0,
    errorMessage: null,
  };

  public subscribe(listener: CloudSyncListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getState(): CloudSyncState {
    return {
      ...this.state,
      user: this.state.user ? { ...this.state.user } : null,
    };
  }

  /**
   * Initializes local recovery immediately on boot, then connects Firebase Auth & Firestore.
   */
  public start(): void {
    if (this.started) return;
    this.started = true;

    // 1. Synchronous local recovery before async Firebase auth finishes
    const localSnapshot = this.readLocalSnapshot();
    if (localSnapshot.groups.length > 0 || localSnapshot.houses.length > 0) {
      PopulationSystem.hydratePersistedWorld(localSnapshot.groups, localSnapshot.houses);
    }
    this.updateState({
      localHouseCount: localSnapshot.houses.length,
    });

    // 2. Test Firestore server connection & listen for Firebase Auth
    void testConnection();
    this.authUnsub = subscribeFirebaseAuth((user) => {
      void this.handleAuthChanged(user);
    });
  }

  public stop(): void {
    this.clearCloudSnapshots();
    if (this.authUnsub) {
      this.authUnsub();
      this.authUnsub = null;
    }
    this.started = false;
  }

  public async signInWithGoogle(): Promise<void> {
    this.updateState({ status: 'connecting', errorMessage: null });
    try {
      await signInWithGooglePopup();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      this.updateState({
        status: 'error',
        errorMessage: msg,
      });
    }
  }

  public async signOut(): Promise<void> {
    await signOutFirebase();
  }

  /**
   * Saves a newly created or split group batch to localStorage AND Firestore (if signed in).
   */
  public async persistBuiltGroupsAndResidents(
    builtGroups: PopulationGroup[],
    builtResidents: ResidentRecord[]
  ): Promise<void> {
    this.saveCurrentPopulationToLocalStorage();

    const user = this.currentUser;
    if (!user || !user.emailVerified) {
      return;
    }

    const activeResidents = builtResidents.filter(
      (r) => r.status === 'ACTIVE' && r.assignedRegion && r.position
    );
    if (builtGroups.length === 0 && activeResidents.length === 0) {
      return;
    }

    const groupMap = new Map<string, PopulationGroup>();
    for (const g of builtGroups) {
      groupMap.set(g.groupId, g);
    }
    const groupInputs = builtGroups.map(buildLocalGroupInput);
    const groupNameLookup = new Map<string, string>(
      builtGroups.map((g) => [g.groupId, g.groupName])
    );

    const houseInputs: PersistedHouseHydrationInput[] = [];
    for (const r of activeResidents) {
      const h = buildLocalHouseInput(r, groupNameLookup);
      if (h) {
        const grp = groupMap.get(r.groupId);
        if (grp) {
          h.animationDurationSeconds = Math.min(
            120,
            Math.max(0.5, grp.animationDurationSeconds || 2.5)
          );
        }
        houseInputs.push(h);
      }
    }

    await this.writeGroupsAndHousesToFirestore(user, groupInputs, houseInputs);
  }

  /**
   * Persists relocated group houses (new positions, slotIds, rotations) to localStorage AND Firestore.
   */
  public async persistRelocatedGroup(groupIdOrElementIds: string | string[]): Promise<void> {
    this.saveCurrentPopulationToLocalStorage();

    const user = this.currentUser;
    if (!user || !user.emailVerified) {
      return;
    }

    const filterElementIds = Array.isArray(groupIdOrElementIds)
      ? new Set(groupIdOrElementIds)
      : null;
    const targetGroupId = typeof groupIdOrElementIds === 'string' ? groupIdOrElementIds : null;

    const groups = PopulationSystem.listGroups();
    const groupMap = new Map(groups.map((g) => [g.groupId, g]));
    const groupNameLookup = new Map(groups.map((g) => [g.groupId, g.groupName]));

    const movedResidents = PopulationSystem.listResidents().filter((r) => {
      if (r.status !== 'ACTIVE' || !r.position) return false;
      if (filterElementIds) return filterElementIds.has(r.elementId);
      if (targetGroupId) return r.groupId === targetGroupId;
      return false;
    });

    if (movedResidents.length === 0) return;

    const touchedGroupIds = new Set(movedResidents.map((r) => r.groupId));
    const groupInputs = Array.from(touchedGroupIds)
      .map((id) => groupMap.get(id))
      .filter((g): g is PopulationGroup => Boolean(g))
      .map(buildLocalGroupInput);

    const houseInputs: PersistedHouseHydrationInput[] = [];
    for (const r of movedResidents) {
      const h = buildLocalHouseInput(r, groupNameLookup);
      if (h) {
        const grp = groupMap.get(r.groupId);
        if (grp) {
          h.animationDurationSeconds = Math.min(
            120,
            Math.max(0.5, grp.animationDurationSeconds || 2.5)
          );
        }
        houseInputs.push(h);
      }
    }

    await this.writeGroupsAndHousesToFirestore(user, groupInputs, houseInputs);
  }

  /**
   * Removes an entire group + its member houses from both localStorage and Firestore.
   */
  public async deletePersistedGroup(groupId: string): Promise<void> {
    const cleanGroupId = sanitizeFirestoreId(groupId, 'grp');
    const previousHouses = this.readLocalSnapshot().houses.filter(
      (h) => h.groupId === groupId || h.groupId === cleanGroupId
    );
    this.saveCurrentPopulationToLocalStorage();

    const user = this.currentUser;
    if (!user || !user.emailVerified) return;

    this.updateState({ status: 'syncing', errorMessage: null });
    try {
      const houseIdsToDelete = new Set<string>(previousHouses.map((h) => h.houseId));
      for (const [hid, h] of this.cloudHousesById.entries()) {
        if (h.groupId === groupId || h.groupId === cleanGroupId) {
          houseIdsToDelete.add(hid);
        }
      }

      const houseDocs = await getDocs(
        this.isAdminUser(user)
          ? query(collection(db, 'resident_houses'), where('groupId', '==', cleanGroupId))
          : query(
              collection(db, 'resident_houses'),
              where('ownerUid', '==', user.uid),
              where('groupId', '==', cleanGroupId)
            )
      );
      houseDocs.forEach((snap) => houseIdsToDelete.add(snap.id));

      const batch = writeBatch(db);
      for (const hid of houseIdsToDelete) {
        batch.delete(doc(db, 'resident_houses', hid));
      }
      batch.delete(doc(db, 'population_groups', cleanGroupId));
      await batch.commit();

      this.cloudGroupOwners.delete(cleanGroupId);
      this.cloudGroupsById.delete(cleanGroupId);
      for (const hid of houseIdsToDelete) {
        this.cloudHouseOwners.delete(hid);
        this.cloudHousesById.delete(hid);
      }

      this.updateState({
        status: 'synced',
        lastSyncedAt: new Date().toISOString(),
        cloudGroupCount: this.cloudGroupsById.size,
        cloudHouseCount: this.cloudHousesById.size,
      });
    } catch (error) {
      this.updateState({
        status: 'error',
        errorMessage: error instanceof Error ? error.message : 'Failed to delete group from Firebase.',
      });
      handleFirestoreError(error, OperationType.DELETE, `population_groups/${cleanGroupId}`);
    }
  }

  /**
   * Removes a single resident house (e.g. deleted from ElementPanel) from localStorage and Firestore.
   */
  public async deletePersistedResidentByElementId(elementId: string): Promise<void> {
    const matched = PopulationSystem.listResidents().find((r) => r.elementId === elementId);
    if (matched) {
      PopulationSystem.removeResident(matched.id);
    }

    const beforeLocal = this.readLocalSnapshot();
    const removedLocal = beforeLocal.houses.find((h) => h.elementId === elementId);
    this.saveCurrentPopulationToLocalStorage();

    const user = this.currentUser;
    if (!user || !user.emailVerified) return;

    let targetHouseId = matched?.id || removedLocal?.houseId;
    if (!targetHouseId) {
      for (const [hid, h] of this.cloudHousesById.entries()) {
        if (h.elementId === elementId) {
          targetHouseId = hid;
          break;
        }
      }
    }
    if (!targetHouseId) return;

    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'resident_houses', targetHouseId));
      await batch.commit();
      this.cloudHouseOwners.delete(targetHouseId);
      this.cloudHousesById.delete(targetHouseId);
      this.updateState({
        cloudHouseCount: this.cloudHousesById.size,
        lastSyncedAt: new Date().toISOString(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `resident_houses/${targetHouseId}`);
    }
  }

  public saveCurrentPopulationToLocalStorage(): void {
    const groups = PopulationSystem.listGroups();
    const groupNameLookup = new Map<string, string>(
      groups.map((g) => [g.groupId, g.groupName])
    );
    const groupDurationLookup = new Map<string, number>(
      groups.map((g) => [g.groupId, g.animationDurationSeconds])
    );

    const groupInputs: PersistedGroupHydrationInput[] = [];
    const seenGroups = new Set<string>();
    for (const g of groups) {
      const built = buildLocalGroupInput(g);
      if (!seenGroups.has(built.groupId)) {
        seenGroups.add(built.groupId);
        groupInputs.push(built);
      }
    }

    const houseInputs: PersistedHouseHydrationInput[] = [];
    const seenHouses = new Set<string>();
    for (const r of PopulationSystem.listResidents()) {
      const h = buildLocalHouseInput(r, groupNameLookup);
      if (!h || seenHouses.has(h.houseId)) continue;
      h.animationDurationSeconds = Math.min(
        120,
        Math.max(0.5, groupDurationLookup.get(r.groupId) || 2.5)
      );
      seenHouses.add(h.houseId);
      houseInputs.push(h);
    }

    const payload: LocalSnapshotPayload = {
      version: 1,
      savedAt: new Date().toISOString(),
      groups: groupInputs,
      houses: houseInputs,
    };

    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(payload));
      }
    } catch {
      // Ignore storage quota issues gracefully
    }

    this.updateState({ localHouseCount: houseInputs.length });
  }

  private readLocalSnapshot(): LocalSnapshotPayload {
    try {
      if (typeof window === 'undefined' || !window.localStorage) {
        return { version: 1, savedAt: new Date().toISOString(), groups: [], houses: [] };
      }
      const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!raw) {
        return { version: 1, savedAt: new Date().toISOString(), groups: [], houses: [] };
      }
      const parsed = JSON.parse(raw) as Partial<LocalSnapshotPayload>;
      return {
        version: 1,
        savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
        groups: Array.isArray(parsed.groups) ? parsed.groups : [],
        houses: Array.isArray(parsed.houses) ? parsed.houses : [],
      };
    } catch {
      return { version: 1, savedAt: new Date().toISOString(), groups: [], houses: [] };
    }
  }

  private async handleAuthChanged(user: User | null): Promise<void> {
    this.clearCloudSnapshots();
    this.currentUser = user;

    if (!user) {
      this.cloudGroupOwners.clear();
      this.cloudHouseOwners.clear();
      this.cloudGroupsById.clear();
      this.cloudHousesById.clear();
      this.updateState({
        user: null,
        status: 'offline-local',
        cloudGroupCount: 0,
        cloudHouseCount: 0,
        errorMessage: null,
      });
      return;
    }

    const syncUser: CloudSyncUser = {
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      emailVerified: user.emailVerified,
    };

    if (!user.emailVerified) {
      this.updateState({
        user: syncUser,
        status: 'error',
        errorMessage: 'Please verify your Google account email to sync with Firebase Firestore.',
      });
      return;
    }

    this.updateState({
      user: syncUser,
      status: 'connecting',
      errorMessage: null,
    });

    try {
      await this.initialCloudFetchAndReconcile(user);
      this.attachLiveCloudListeners(user);
    } catch (error) {
      this.updateState({
        status: 'error',
        errorMessage:
          error instanceof Error ? error.message : 'Unable to sync with Firebase Firestore.',
      });
    }
  }

  private isAdminUser(user: User): boolean {
    return (
      user.emailVerified &&
      typeof user.email === 'string' &&
      user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
    );
  }

  private async initialCloudFetchAndReconcile(user: User): Promise<void> {
    const isAdmin = this.isAdminUser(user);
    const groupsQuery = isAdmin
      ? query(collection(db, 'population_groups'))
      : query(collection(db, 'population_groups'), where('ownerUid', '==', user.uid));
    const housesQuery = isAdmin
      ? query(collection(db, 'resident_houses'))
      : query(collection(db, 'resident_houses'), where('ownerUid', '==', user.uid));

    let groupSnaps;
    try {
      groupSnaps = await getDocs(groupsQuery);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'population_groups');
    }

    let houseSnaps;
    try {
      houseSnaps = await getDocs(housesQuery);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'resident_houses');
    }

    this.cloudGroupOwners.clear();
    this.cloudGroupsById.clear();
    groupSnaps.forEach((docSnap) => {
      const parsed = this.parseGroupDoc(docSnap.id, docSnap.data());
      if (parsed) {
        this.cloudGroupsById.set(docSnap.id, parsed.group);
        this.cloudGroupOwners.set(docSnap.id, parsed.ownerUid);
      }
    });

    this.cloudHouseOwners.clear();
    this.cloudHousesById.clear();
    houseSnaps.forEach((docSnap) => {
      const parsed = this.parseHouseDoc(docSnap.id, docSnap.data());
      if (parsed) {
        this.cloudHousesById.set(docSnap.id, parsed.house);
        this.cloudHouseOwners.set(docSnap.id, parsed.ownerUid);
      }
    });

    // Hydrate cloud truth into Core + PopulationSystem first
    if (this.cloudGroupsById.size > 0 || this.cloudHousesById.size > 0) {
      PopulationSystem.hydratePersistedWorld(
        Array.from(this.cloudGroupsById.values()),
        Array.from(this.cloudHousesById.values())
      );
    }

    // Push any offline/local houses that aren't yet saved in Firestore
    const currentGroups = PopulationSystem.listGroups().map(buildLocalGroupInput);
    const groupNames = new Map(currentGroups.map((g) => [g.groupId, g.groupName]));
    const groupDurations = new Map(
      currentGroups.map((g) => [g.groupId, g.animationDurationSeconds])
    );

    const unsyncedHouses: PersistedHouseHydrationInput[] = [];
    for (const r of PopulationSystem.listResidents()) {
      const h = buildLocalHouseInput(r, groupNames);
      if (!h) continue;
      h.animationDurationSeconds = groupDurations.get(h.groupId) ?? 2.5;
      if (!this.cloudHousesById.has(h.houseId)) {
        unsyncedHouses.push(h);
      }
    }

    const neededGroupIds = new Set(unsyncedHouses.map((h) => h.groupId));
    const unsyncedGroups = currentGroups.filter(
      (g) => !this.cloudGroupsById.has(g.groupId) && neededGroupIds.has(g.groupId)
    );

    if (unsyncedGroups.length > 0 || unsyncedHouses.length > 0) {
      await this.writeGroupsAndHousesToFirestore(user, unsyncedGroups, unsyncedHouses);
    }

    this.saveCurrentPopulationToLocalStorage();
    this.updateState({
      status: 'synced',
      lastSyncedAt: new Date().toISOString(),
      cloudGroupCount: this.cloudGroupsById.size,
      cloudHouseCount: this.cloudHousesById.size,
    });
  }

  private attachLiveCloudListeners(user: User): void {
    const isAdmin = this.isAdminUser(user);
    const groupsQuery = isAdmin
      ? query(collection(db, 'population_groups'))
      : query(collection(db, 'population_groups'), where('ownerUid', '==', user.uid));
    const housesQuery = isAdmin
      ? query(collection(db, 'resident_houses'))
      : query(collection(db, 'resident_houses'), where('ownerUid', '==', user.uid));

    this.groupsSnapUnsub = onSnapshot(
      groupsQuery,
      (snapshot) => {
        this.cloudGroupOwners.clear();
        this.cloudGroupsById.clear();
        snapshot.forEach((docSnap) => {
          const parsed = this.parseGroupDoc(docSnap.id, docSnap.data());
          if (parsed) {
            this.cloudGroupsById.set(docSnap.id, parsed.group);
            this.cloudGroupOwners.set(docSnap.id, parsed.ownerUid);
          }
        });
        this.applyCloudToWorld();
      },
      (error) => {
        this.updateState({ status: 'error', errorMessage: error.message });
        handleFirestoreError(error, OperationType.LIST, 'population_groups');
      }
    );

    this.housesSnapUnsub = onSnapshot(
      housesQuery,
      (snapshot) => {
        this.cloudHouseOwners.clear();
        this.cloudHousesById.clear();
        snapshot.forEach((docSnap) => {
          const parsed = this.parseHouseDoc(docSnap.id, docSnap.data());
          if (parsed) {
            this.cloudHousesById.set(docSnap.id, parsed.house);
            this.cloudHouseOwners.set(docSnap.id, parsed.ownerUid);
          }
        });
        this.applyCloudToWorld();
      },
      (error) => {
        this.updateState({ status: 'error', errorMessage: error.message });
        handleFirestoreError(error, OperationType.LIST, 'resident_houses');
      }
    );
  }

  private applyCloudToWorld(): void {
    if (this.cloudGroupsById.size > 0 || this.cloudHousesById.size > 0) {
      PopulationSystem.hydratePersistedWorld(
        Array.from(this.cloudGroupsById.values()),
        Array.from(this.cloudHousesById.values())
      );
      this.saveCurrentPopulationToLocalStorage();
    }
    this.updateState({
      status: 'synced',
      lastSyncedAt: new Date().toISOString(),
      cloudGroupCount: this.cloudGroupsById.size,
      cloudHouseCount: this.cloudHousesById.size,
    });
  }

  private clearCloudSnapshots(): void {
    if (this.groupsSnapUnsub) {
      this.groupsSnapUnsub();
      this.groupsSnapUnsub = null;
    }
    if (this.housesSnapUnsub) {
      this.housesSnapUnsub();
      this.housesSnapUnsub = null;
    }
  }

  private async writeGroupsAndHousesToFirestore(
    user: User,
    groups: PersistedGroupHydrationInput[],
    houses: PersistedHouseHydrationInput[]
  ): Promise<void> {
    this.updateState({ status: 'syncing', errorMessage: null });

    type BatchAction =
      | { kind: 'group-set'; id: string; data: Record<string, unknown> }
      | { kind: 'group-update'; id: string; data: Record<string, unknown> }
      | { kind: 'house-set'; id: string; data: Record<string, unknown> }
      | { kind: 'house-update'; id: string; data: Record<string, unknown> };

    const actions: BatchAction[] = [];

    for (const g of groups) {
      const cleanGroupId = sanitizeFirestoreId(g.groupId, 'grp');
      if (this.cloudGroupOwners.has(cleanGroupId)) {
        actions.push({
          kind: 'group-update',
          id: cleanGroupId,
          data: {
            groupName: clampString(g.groupName, 120, cleanGroupId),
            animationDurationSeconds: Math.min(120, Math.max(0.5, g.animationDurationSeconds)),
            updatedAt: serverTimestamp(),
          },
        });
      } else {
        const docPayload: Record<string, unknown> = {
          groupId: cleanGroupId,
          groupName: clampString(g.groupName, 120, cleanGroupId),
          region: g.region === 'north' ? 'north' : 'south',
          houseType: g.houseType,
          animationDurationSeconds: Math.min(120, Math.max(0.5, g.animationDurationSeconds)),
          splitIndex: Math.min(100, Math.max(1, Math.round(g.splitIndex || 1))),
          ownerUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (g.parentGroupId) {
          const cleanParent = sanitizeFirestoreId(g.parentGroupId, '');
          if (cleanParent) {
            docPayload.parentGroupId = cleanParent;
          }
        }
        actions.push({ kind: 'group-set', id: cleanGroupId, data: docPayload });
      }
    }

    for (const h of houses) {
      const cleanHouseId = sanitizeFirestoreId(h.houseId, encodeUsernameDocId(h.normalizedUsername));
      const cleanGroupId = sanitizeFirestoreId(h.groupId, 'grp');
      if (this.cloudHouseOwners.has(cleanHouseId)) {
        actions.push({
          kind: 'house-update',
          id: cleanHouseId,
          data: {
            displayName: clampString(h.displayName, 100, h.username),
            groupName: clampString(h.groupName, 120, cleanGroupId),
            slotId: clampString(h.slotId, 128),
            positionX: h.positionX,
            positionY: h.positionY,
            positionZ: h.positionZ,
            rotationY: h.rotationY,
            color: clampString(h.color, 32, '#ddd6ca'),
            accentColor: clampString(h.accentColor, 32, '#5c3d28'),
            animationDurationSeconds: Math.min(120, Math.max(0.5, h.animationDurationSeconds)),
            updatedAt: serverTimestamp(),
          },
        });
      } else {
        actions.push({
          kind: 'house-set',
          id: cleanHouseId,
          data: {
            houseId: cleanHouseId,
            elementId: sanitizeFirestoreId(h.elementId, `pop-${cleanGroupId}-${cleanHouseId}`),
            username: clampString(h.username, 80, h.normalizedUsername),
            normalizedUsername: clampString(h.normalizedUsername, 80, cleanHouseId),
            displayName: clampString(h.displayName, 100, h.username),
            groupId: cleanGroupId,
            groupName: clampString(h.groupName, 120, cleanGroupId),
            houseType: h.houseType,
            region: h.region === 'north' ? 'north' : 'south',
            slotId: clampString(h.slotId, 128),
            positionX: h.positionX,
            positionY: h.positionY,
            positionZ: h.positionZ,
            rotationY: h.rotationY,
            footprintWidth: Math.min(200, Math.max(0.5, h.footprintWidth)),
            footprintDepth: Math.min(200, Math.max(0.5, h.footprintDepth)),
            color: clampString(h.color, 32, '#ddd6ca'),
            accentColor: clampString(h.accentColor, 32, '#5c3d28'),
            size: h.size,
            animationDurationSeconds: Math.min(120, Math.max(0.5, h.animationDurationSeconds)),
            ownerUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
      }
    }

    if (actions.length === 0) {
      this.updateState({ status: 'synced', lastSyncedAt: new Date().toISOString() });
      return;
    }

    // Commit in chunks of 350 keeping groups first so existsAfter(group) always succeeds
    const CHUNK_SIZE = 350;
    try {
      for (let i = 0; i < actions.length; i += CHUNK_SIZE) {
        const chunk = actions.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const act of chunk) {
          if (act.kind === 'group-set') {
            batch.set(doc(db, 'population_groups', act.id), act.data);
          } else if (act.kind === 'group-update') {
            batch.update(doc(db, 'population_groups', act.id), act.data);
          } else if (act.kind === 'house-set') {
            batch.set(doc(db, 'resident_houses', act.id), act.data);
          } else {
            batch.update(doc(db, 'resident_houses', act.id), act.data);
          }
        }
        await batch.commit();
      }

      for (const g of groups) {
        const cleanId = sanitizeFirestoreId(g.groupId, 'grp');
        this.cloudGroupsById.set(cleanId, g);
        this.cloudGroupOwners.set(cleanId, user.uid);
      }
      for (const h of houses) {
        const cleanId = sanitizeFirestoreId(h.houseId, encodeUsernameDocId(h.normalizedUsername));
        this.cloudHousesById.set(cleanId, h);
        this.cloudHouseOwners.set(cleanId, user.uid);
      }

      this.updateState({
        status: 'synced',
        lastSyncedAt: new Date().toISOString(),
        cloudGroupCount: this.cloudGroupsById.size,
        cloudHouseCount: this.cloudHousesById.size,
      });
    } catch (error) {
      this.updateState({
        status: 'error',
        errorMessage: error instanceof Error ? error.message : 'Firebase sync failed.',
      });
      handleFirestoreError(error, OperationType.WRITE, 'population_groups / resident_houses');
    }
  }

  private parseGroupDoc(
    docId: string,
    data: Record<string, unknown>
  ): { group: PersistedGroupHydrationInput; ownerUid: string } | null {
    if (typeof data.groupName !== 'string' || typeof data.ownerUid !== 'string') return null;
    const region: RegionId = 'south';
    const houseType: PopulationHouseType =
      data.houseType === 'modern-villa' ? 'modern-villa' : 'house';

    return {
      ownerUid: data.ownerUid,
      group: {
        groupId: typeof data.groupId === 'string' ? data.groupId : docId,
        groupName: data.groupName,
        region,
        houseType,
        animationDurationSeconds:
          typeof data.animationDurationSeconds === 'number'
            ? data.animationDurationSeconds
            : 2.5,
        ...(typeof data.parentGroupId === 'string' && data.parentGroupId.length > 0
          ? { parentGroupId: data.parentGroupId }
          : {}),
        splitIndex: typeof data.splitIndex === 'number' ? data.splitIndex : 1,
        createdAt: timestampToIso(data.createdAt),
      },
    };
  }

  private parseHouseDoc(
    docId: string,
    data: Record<string, unknown>
  ): { house: PersistedHouseHydrationInput; ownerUid: string } | null {
    if (
      typeof data.username !== 'string' ||
      typeof data.groupId !== 'string' ||
      typeof data.ownerUid !== 'string' ||
      typeof data.positionX !== 'number' ||
      typeof data.positionZ !== 'number'
    ) {
      return null;
    }

    // Legacy north-bank houses are filtered out since North bank is now protected green reserve
    if (data.region === 'north') {
      return null;
    }

    const region: RegionId = 'south';
    const houseType: PopulationHouseType =
      data.houseType === 'modern-villa' ? 'modern-villa' : 'house';
    const size =
      data.size === 'small' || data.size === 'large' || data.size === 'medium'
        ? data.size
        : 'medium';

    return {
      ownerUid: data.ownerUid,
      house: {
        houseId: typeof data.houseId === 'string' ? data.houseId : docId,
        elementId:
          typeof data.elementId === 'string'
            ? data.elementId
            : `pop-${data.groupId}-${docId}`.slice(0, 128),
        username: data.username,
        normalizedUsername:
          typeof data.normalizedUsername === 'string'
            ? data.normalizedUsername
            : normalizeResidentUsername(data.username),
        displayName:
          typeof data.displayName === 'string' ? data.displayName : data.username,
        groupId: data.groupId,
        groupName: typeof data.groupName === 'string' ? data.groupName : data.groupId,
        houseType,
        region,
        districtId: findStrictDistrictAtPoint(data.positionX, data.positionZ)?.id,
        slotId: typeof data.slotId === 'string' ? data.slotId : `${region}-cluster`,
        positionX: data.positionX,
        positionY: typeof data.positionY === 'number' ? data.positionY : 0,
        positionZ: data.positionZ,
        rotationY: typeof data.rotationY === 'number' ? data.rotationY : 0,
        footprintWidth: typeof data.footprintWidth === 'number' ? data.footprintWidth : 15.4,
        footprintDepth: typeof data.footprintDepth === 'number' ? data.footprintDepth : 11.8,
        color: typeof data.color === 'string' ? data.color : '#ddd6ca',
        accentColor: typeof data.accentColor === 'string' ? data.accentColor : '#5c3d28',
        size,
        animationDurationSeconds:
          typeof data.animationDurationSeconds === 'number'
            ? data.animationDurationSeconds
            : 2.5,
        createdAt: timestampToIso(data.createdAt),
      },
    };
  }

  private updateState(patch: Partial<CloudSyncState>): void {
    this.state = {
      ...this.state,
      ...patch,
    };
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

export const ResidentCloudStore = new ResidentCloudStoreService();
