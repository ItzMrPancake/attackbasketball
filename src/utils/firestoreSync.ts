import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import {
  CheckInLogEntry,
  DEFAULT_SETTINGS,
  KioskSettings,
  MemberRecord,
  clampAutoResetSeconds,
  formatCheckInTime,
  normalizeSettings,
  sanitizeMemberCode,
  sortRosterByCode,
} from './checkinLogic';

const OWNER_ADMIN_EMAIL = 'blaise123bull@gmail.com';
const BATCH_CHUNK_LIMIT = 400;

export async function checkUserIsAdmin(
  uid: string,
  email: string | null | undefined,
  emailVerified: boolean
): Promise<boolean> {
  if (!uid || !emailVerified) return false;
  if (email?.toLowerCase() === OWNER_ADMIN_EMAIL) {
    return true;
  }

  const path = `admins/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

function clampString(value: string, maxLength: number): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function sanitizeDocId(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned.length >= 3 ? cleaned : `id_${Date.now()}`;
}

function toTimestampMs(value: unknown): number {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis: unknown }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function subscribeToAdminSync(params: {
  onRoster: (members: MemberRecord[]) => void;
  onCheckIns: (entries: CheckInLogEntry[]) => void;
  onSettings: (settings: KioskSettings) => void;
  onError: (err: Error) => void;
}): () => void {
  const membersQuery = query(
    collection(db, 'members'),
    orderBy('code', 'asc'),
    limit(500)
  );
  const checkInsQuery = query(
    collection(db, 'checkins'),
    orderBy('createdAt', 'desc'),
    limit(200)
  );
  const stationSettingsRef = doc(db, 'settings', 'station');

  const unsubMembers = onSnapshot(
    membersQuery,
    (snapshot) => {
      const next: MemberRecord[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        const code = sanitizeMemberCode(String(data.code ?? docSnap.id));
        const name = typeof data.name === 'string' ? data.name.trim() : '';
        if (code.length >= 3 && name.length > 0) {
          next.push({
            id: code,
            code,
            name,
          });
        }
      });
      params.onRoster(sortRosterByCode(next));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'members');
      } catch (wrapped) {
        params.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  const unsubCheckIns = onSnapshot(
    checkInsQuery,
    (snapshot) => {
      const next: CheckInLogEntry[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        const memberCode = sanitizeMemberCode(String(data.memberCode ?? ''));
        const memberName =
          typeof data.memberName === 'string' ? data.memberName.trim() : '';
        const method = data.method === 'qr' ? 'qr' : 'keypad';
        const mode = data.mode === 'kiosk' ? 'kiosk' : 'mobile';
        const timestampLabel =
          typeof data.timestampLabel === 'string' && data.timestampLabel.trim()
            ? data.timestampLabel.trim()
            : formatCheckInTime();

        if (memberCode.length >= 3 && memberName.length > 0) {
          next.push({
            id: docSnap.id,
            memberCode,
            memberName,
            method,
            mode,
            timestamp: timestampLabel,
          });
        }
      });
      params.onCheckIns(next);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'checkins');
      } catch (wrapped) {
        params.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  const unsubSettings = onSnapshot(
    stationSettingsRef,
    (docSnap) => {
      if (!docSnap.exists()) return;
      params.onSettings(normalizeSettings(docSnap.data() as Partial<KioskSettings>));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, 'settings/station');
      } catch (wrapped) {
        params.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  return () => {
    unsubMembers();
    unsubCheckIns();
    unsubSettings();
  };
}

export function subscribeToUserCheckIns(params: {
  uid: string;
  onCheckIns: (entries: CheckInLogEntry[]) => void;
  onSettings: (settings: KioskSettings) => void;
  onError: (err: Error) => void;
}): () => void {
  const userCheckInsQuery = query(
    collection(db, 'checkins'),
    where('createdByUid', '==', params.uid),
    limit(50)
  );
  const stationSettingsRef = doc(db, 'settings', 'station');

  const unsubCheckIns = onSnapshot(
    userCheckInsQuery,
    (snapshot) => {
      const items: Array<{ entry: CheckInLogEntry; sortMs: number }> = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        const memberCode = sanitizeMemberCode(String(data.memberCode ?? ''));
        const memberName =
          typeof data.memberName === 'string' ? data.memberName.trim() : '';
        const method = data.method === 'qr' ? 'qr' : 'keypad';
        const mode = data.mode === 'kiosk' ? 'kiosk' : 'mobile';
        const timestampLabel =
          typeof data.timestampLabel === 'string' && data.timestampLabel.trim()
            ? data.timestampLabel.trim()
            : formatCheckInTime();

        if (memberCode.length >= 3 && memberName.length > 0) {
          items.push({
            entry: {
              id: docSnap.id,
              memberCode,
              memberName,
              method,
              mode,
              timestamp: timestampLabel,
            },
            sortMs: toTimestampMs(data.createdAt),
          });
        }
      });

      items.sort((a, b) => b.sortMs - a.sortMs);
      params.onCheckIns(items.map((item) => item.entry));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'checkins');
      } catch (wrapped) {
        params.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  const unsubSettings = onSnapshot(
    stationSettingsRef,
    (docSnap) => {
      if (!docSnap.exists()) return;
      params.onSettings(normalizeSettings(docSnap.data() as Partial<KioskSettings>));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, 'settings/station');
      } catch (wrapped) {
        params.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  return () => {
    unsubCheckIns();
    unsubSettings();
  };
}

export async function lookupCloudRosterMember(
  rawCode: string
): Promise<MemberRecord | null> {
  const cleanCode = sanitizeMemberCode(rawCode);
  if (cleanCode.length < 3) return null;

  const path = `members/${cleanCode}`;
  try {
    const snap = await getDoc(doc(db, 'members', cleanCode));
    if (!snap.exists()) return null;
    const data = snap.data();
    const name = typeof data.name === 'string' ? data.name.trim() : '';
    if (!name) return null;
    return {
      id: cleanCode,
      code: cleanCode,
      name,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function writeCloudCheckIn(params: {
  entry: CheckInLogEntry;
  uid: string;
}): Promise<void> {
  const cleanId = sanitizeDocId(params.entry.id);
  const cleanCode = sanitizeMemberCode(params.entry.memberCode);
  const cleanName = clampString(params.entry.memberName, 80) || `Member #${cleanCode}`;
  const cleanTime = clampString(params.entry.timestamp, 32) || formatCheckInTime();
  const path = `checkins/${cleanId}`;

  try {
    await setDoc(doc(db, 'checkins', cleanId), {
      id: cleanId,
      memberCode: cleanCode,
      memberName: cleanName,
      method: params.entry.method === 'qr' ? 'qr' : 'keypad',
      mode: params.entry.mode === 'kiosk' ? 'kiosk' : 'mobile',
      timestampLabel: cleanTime,
      createdByUid: params.uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function upsertCloudMembers(
  members: MemberRecord[],
  uid: string
): Promise<void> {
  if (members.length === 0) return;

  for (let i = 0; i < members.length; i += BATCH_CHUNK_LIMIT) {
    const chunk = members.slice(i, i + BATCH_CHUNK_LIMIT);
    const sanitized = chunk
      .map((member) => ({
        cleanCode: sanitizeMemberCode(member.code),
        cleanName: clampString(member.name, 80),
      }))
      .filter((item) => item.cleanCode.length >= 3 && item.cleanName.length > 0);

    if (sanitized.length === 0) continue;

    let existenceChecks: boolean[] = [];
    try {
      existenceChecks = await Promise.all(
        sanitized.map(async (item) => {
          const snap = await getDoc(doc(db, 'members', item.cleanCode));
          return snap.exists();
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, 'members');
    }

    const batch = writeBatch(db);
    sanitized.forEach((item, idx) => {
      const ref = doc(db, 'members', item.cleanCode);
      if (existenceChecks[idx]) {
        batch.update(ref, {
          name: item.cleanName,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          code: item.cleanCode,
          name: item.cleanName,
          updatedBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'members');
    }
  }
}

export async function writeCloudCheckInsBatch(
  entries: CheckInLogEntry[],
  uid: string
): Promise<number> {
  if (entries.length === 0) return 0;
  let written = 0;

  for (let i = 0; i < entries.length; i += BATCH_CHUNK_LIMIT) {
    const chunk = entries.slice(i, i + BATCH_CHUNK_LIMIT);
    const prepared = chunk
      .map((entry) => ({
        cleanId: sanitizeDocId(entry.id),
        cleanCode: sanitizeMemberCode(entry.memberCode),
        cleanName: clampString(entry.memberName, 80) || `Member #${entry.memberCode}`,
        method: entry.method === 'qr' ? 'qr' : 'keypad',
        mode: entry.mode === 'kiosk' ? 'kiosk' : 'mobile',
        cleanTime: clampString(entry.timestamp, 32) || formatCheckInTime(),
      }))
      .filter((item) => item.cleanCode.length >= 3 && item.cleanId.length >= 3);

    if (prepared.length === 0) continue;

    let existenceChecks: boolean[] = [];
    try {
      existenceChecks = await Promise.all(
        prepared.map(async (item) => {
          const snap = await getDoc(doc(db, 'checkins', item.cleanId));
          return snap.exists();
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, 'checkins');
    }

    const toCreate = prepared.filter((_, idx) => !existenceChecks[idx]);
    if (toCreate.length === 0) continue;

    const batch = writeBatch(db);
    for (const item of toCreate) {
      batch.set(doc(db, 'checkins', item.cleanId), {
        id: item.cleanId,
        memberCode: item.cleanCode,
        memberName: item.cleanName,
        method: item.method,
        mode: item.mode,
        timestampLabel: item.cleanTime,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      written += toCreate.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'checkins');
    }
  }

  return written;
}

export async function updateCloudMemberNames(
  members: MemberRecord[],
  uid: string
): Promise<void> {
  if (members.length === 0) return;

  for (let i = 0; i < members.length; i += BATCH_CHUNK_LIMIT) {
    const chunk = members.slice(i, i + BATCH_CHUNK_LIMIT);
    const batch = writeBatch(db);
    for (const member of chunk) {
      const cleanCode = sanitizeMemberCode(member.code);
      const cleanName = clampString(member.name, 80);
      if (cleanCode.length < 3 || !cleanName) continue;

      batch.update(doc(db, 'members', cleanCode), {
        name: cleanName,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'members');
    }
  }
}

export async function deleteCloudMember(rawCode: string): Promise<void> {
  const cleanCode = sanitizeMemberCode(rawCode);
  if (cleanCode.length < 3) return;
  const path = `members/${cleanCode}`;

  try {
    await deleteDoc(doc(db, 'members', cleanCode));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteCloudMembersBatch(codes: string[]): Promise<void> {
  if (codes.length === 0) return;

  for (let i = 0; i < codes.length; i += BATCH_CHUNK_LIMIT) {
    const chunk = codes.slice(i, i + BATCH_CHUNK_LIMIT);
    const batch = writeBatch(db);
    for (const rawCode of chunk) {
      const cleanCode = sanitizeMemberCode(rawCode);
      if (cleanCode.length < 3) continue;
      batch.delete(doc(db, 'members', cleanCode));
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'members');
    }
  }
}

export async function clearCloudCheckIns(checkinIds: string[]): Promise<void> {
  if (checkinIds.length === 0) return;

  for (let i = 0; i < checkinIds.length; i += BATCH_CHUNK_LIMIT) {
    const chunk = checkinIds.slice(i, i + BATCH_CHUNK_LIMIT);
    const batch = writeBatch(db);
    for (const id of chunk) {
      const cleanId = sanitizeDocId(id);
      batch.delete(doc(db, 'checkins', cleanId));
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'checkins');
    }
  }
}

export async function saveCloudStationSettings(
  settings: KioskSettings,
  uid: string
): Promise<void> {
  const normalized = normalizeSettings(settings ?? DEFAULT_SETTINGS);
  const path = 'settings/station';

  try {
    await setDoc(doc(db, 'settings', 'station'), {
      cameraFacing: normalized.cameraFacing === 'user' ? 'user' : 'environment',
      scannerEnabled: Boolean(normalized.scannerEnabled),
      autoResetSeconds: clampAutoResetSeconds(normalized.autoResetSeconds),
      soundEnabled: Boolean(normalized.soundEnabled),
      mirrorCamera: Boolean(normalized.mirrorCamera),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
