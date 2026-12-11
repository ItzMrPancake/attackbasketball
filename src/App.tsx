import { useEffect, useMemo, useRef, useState } from 'react';
import { User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { AdminSettingsScreen } from './components/AdminSettingsScreen';
import { CheckInScreen } from './components/CheckInScreen';
import { PinPromptModal } from './components/PinPromptModal';
import { PortalSelectionScreen } from './components/PortalSelectionScreen';
import { auth, googleProvider } from './firebase';
import {
  CheckInLogEntry,
  CheckInMethod,
  CheckInMode,
  DEFAULT_MEMBER_ROSTER,
  DEFAULT_SETTINGS,
  INITIAL_CHECKIN_LOG,
  ImportedMemberInput,
  KioskSettings,
  MemberRecord,
  SavedMobileMember,
  ScreenView,
  clampAutoResetSeconds,
  createCheckInEntry,
  mergeImportedMembers,
  normalizeCheckInLog,
  normalizeRoster,
  normalizeSettings,
  shouldSavePersonalQuickSignIn,
  sortRosterByCode,
  verifyAdminPin,
  verifyKioskPin,
  verifyRosterCheckIn,
} from './utils/checkinLogic';
import {
  DEFAULT_ENCRYPTED_CREDENTIALS,
  ENCRYPTED_STORAGE_KEYS,
  EncryptedCredentialVault,
  loadEncryptedStorage,
  purgeLegacyPlaintextStorage,
  removeEncryptedStorage,
  saveEncryptedStorage,
} from './utils/cryptoVault';
import {
  checkUserIsAdmin,
  clearCloudCheckIns,
  deleteCloudMember,
  deleteCloudMembersBatch,
  lookupCloudRosterMember,
  saveCloudStationSettings,
  subscribeToAdminSync,
  subscribeToUserCheckIns,
  updateCloudMemberNames,
  upsertCloudMembers,
  writeCloudCheckIn,
  writeCloudCheckInsBatch,
} from './utils/firestoreSync';

function extractReadableError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  if (err.message.startsWith('{')) {
    try {
      const parsed = JSON.parse(err.message) as { error?: string };
      if (parsed.error) return parsed.error;
    } catch {
      // fall through
    }
  }
  return err.message || fallback;
}

export default function App() {
  const [hasStoredKioskLock] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    try {
      return Boolean(window.localStorage.getItem(ENCRYPTED_STORAGE_KEYS.kioskLock));
    } catch {
      return false;
    }
  });
  const [screen, setScreen] = useState<ScreenView>('portal');
  const [mode, setMode] = useState<CheckInMode>('mobile');
  const [kioskLocked, setKioskLocked] = useState(false);
  const [pinPrompt, setPinPrompt] = useState<'kiosk' | 'exit-kiosk' | 'admin' | null>(null);
  const [storageHydrated, setStorageHydrated] = useState(false);

  const [settings, setSettings] = useState<KioskSettings>(DEFAULT_SETTINGS);
  const settingsRef = useRef<KioskSettings>(DEFAULT_SETTINGS);
  const [roster, setRoster] = useState<MemberRecord[]>(DEFAULT_MEMBER_ROSTER);
  const [clearedRosterBackup, setClearedRosterBackup] = useState<MemberRecord[] | null>(
    null
  );
  const [savedMobileMember, setSavedMobileMember] = useState<SavedMobileMember | null>(null);
  const [checkInLog, setCheckInLog] = useState<CheckInLogEntry[]>(INITIAL_CHECKIN_LOG);
  const [authCredentials, setAuthCredentials] = useState<EncryptedCredentialVault>(
    DEFAULT_ENCRYPTED_CREDENTIALS
  );

  // Firebase Auth & Cloud Firestore sync state
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [isCloudAdmin, setIsCloudAdmin] = useState(false);
  const [isCloudSigningIn, setIsCloudSigningIn] = useState(false);
  const [isPushingLocalToCloud, setIsPushingLocalToCloud] = useState(false);
  const [cloudAuthError, setCloudAuthError] = useState('');
  const [cloudSyncStatus, setCloudSyncStatus] = useState('');
  const [cloudSyncError, setCloudSyncError] = useState('');
  const [fatalSyncError, setFatalSyncError] = useState<Error | null>(null);
  const [isQuickSigningIn, setIsQuickSigningIn] = useState(false);

  const preCloudLocalRef = useRef<{
    roster: MemberRecord[];
    checkInLog: CheckInLogEntry[];
  }>({ roster: [], checkInLog: [] });
  const [localCacheSnapshot, setLocalCacheSnapshot] = useState<{
    roster: MemberRecord[];
    checkInLog: CheckInLogEntry[];
  } | null>(null);

  const [pendingQuickConfirmation, setPendingQuickConfirmation] = useState<{
    memberCode: string;
    memberName: string;
    method: CheckInMethod;
  } | null>(null);
  const [portalError, setPortalError] = useState('');

  if (fatalSyncError) {
    throw fatalSyncError;
  }

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Hydrate all state from AES-256-GCM encrypted localStorage & clear legacy plaintext data
  useEffect(() => {
    let active = true;
    purgeLegacyPlaintextStorage();

    (async () => {
      const [
        storedSettings,
        storedRoster,
        storedUndoRoster,
        storedLog,
        storedMobileMember,
        storedAuth,
        storedKioskLock,
      ] = await Promise.all([
        loadEncryptedStorage<Partial<KioskSettings>>(ENCRYPTED_STORAGE_KEYS.settings),
        loadEncryptedStorage<unknown>(ENCRYPTED_STORAGE_KEYS.roster),
        loadEncryptedStorage<unknown>(ENCRYPTED_STORAGE_KEYS.undoRoster),
        loadEncryptedStorage<unknown>(ENCRYPTED_STORAGE_KEYS.checkInLog),
        loadEncryptedStorage<Partial<SavedMobileMember>>(
          ENCRYPTED_STORAGE_KEYS.savedMobileMember
        ),
        loadEncryptedStorage<EncryptedCredentialVault>(
          ENCRYPTED_STORAGE_KEYS.authCredentials
        ),
        loadEncryptedStorage<{ locked?: boolean }>(ENCRYPTED_STORAGE_KEYS.kioskLock),
      ]);

      if (!active) return;

      if (storedSettings) {
        const normalized = normalizeSettings(storedSettings);
        settingsRef.current = normalized;
        setSettings(normalized);
      }

      if (storedRoster) {
        setRoster(normalizeRoster(storedRoster));
      }

      if (storedUndoRoster) {
        const normalizedUndo = normalizeRoster(storedUndoRoster);
        if (normalizedUndo.length > 0) {
          setClearedRosterBackup(normalizedUndo);
        }
      }

      if (storedLog) {
        setCheckInLog(normalizeCheckInLog(storedLog));
      }

      if (
        storedMobileMember &&
        typeof storedMobileMember.code === 'string' &&
        typeof storedMobileMember.name === 'string' &&
        storedMobileMember.code.length > 0
      ) {
        setSavedMobileMember({
          name: storedMobileMember.name,
          code: storedMobileMember.code,
        });
      }

      if (
        storedAuth &&
        storedAuth.kiosk?.hash &&
        storedAuth.kiosk?.salt &&
        storedAuth.admin?.hash &&
        storedAuth.admin?.salt
      ) {
        setAuthCredentials(storedAuth);
      } else {
        await saveEncryptedStorage(
          ENCRYPTED_STORAGE_KEYS.authCredentials,
          DEFAULT_ENCRYPTED_CREDENTIALS
        );
      }

      if (storedKioskLock?.locked === true) {
        setKioskLocked(true);
        setMode('kiosk');
        setScreen('checkin');
      }

      if (active) {
        setStorageHydrated(true);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  // Track offline/pre-sign-in local data so an admin can explicitly push it to Firestore if needed
  useEffect(() => {
    if (!storageHydrated || firebaseUser) return;
    preCloudLocalRef.current = { roster, checkInLog };
  }, [storageHydrated, firebaseUser, roster, checkInLog]);

  // Listen for Firebase Google Auth session changes
  useEffect(() => {
    let cancelled = false;

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (cancelled) return;

      if (!user) {
        setFirebaseUser(null);
        setIsCloudAdmin(false);
        setLocalCacheSnapshot(null);
        setCloudSyncStatus('');
        setCloudSyncError('');
        setAuthReady(true);
        return;
      }

      setFirebaseUser(user);
      setCloudAuthError('');
      setCloudSyncError('');

      try {
        const admin = await checkUserIsAdmin(user.uid, user.email, user.emailVerified);
        if (cancelled) return;
        setIsCloudAdmin(admin);
        if (
          admin &&
          (preCloudLocalRef.current.roster.length > 0 ||
            preCloudLocalRef.current.checkInLog.length > 0)
        ) {
          setLocalCacheSnapshot({
            roster: preCloudLocalRef.current.roster,
            checkInLog: preCloudLocalRef.current.checkInLog,
          });
        }
      } catch (err) {
        if (cancelled) return;
        setIsCloudAdmin(false);
        setFatalSyncError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        if (!cancelled) {
          setAuthReady(true);
        }
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // Attach real-time Firestore listeners when authenticated
  useEffect(() => {
    if (!storageHydrated || !authReady || !firebaseUser || !firebaseUser.emailVerified) {
      return;
    }

    if (isCloudAdmin) {
      return subscribeToAdminSync({
        onRoster: (nextRoster) => {
          setRoster(nextRoster);
        },
        onCheckIns: (nextLog) => {
          setCheckInLog(nextLog);
        },
        onSettings: (nextSettings) => {
          settingsRef.current = nextSettings;
          setSettings(nextSettings);
        },
        onError: (err) => {
          setFatalSyncError(err);
        },
      });
    }

    return subscribeToUserCheckIns({
      uid: firebaseUser.uid,
      onCheckIns: (nextLog) => {
        setCheckInLog(nextLog);
      },
      onSettings: (nextSettings) => {
        settingsRef.current = nextSettings;
        setSettings(nextSettings);
      },
      onError: (err) => {
        setFatalSyncError(err);
      },
    });
  }, [
    storageHydrated,
    authReady,
    firebaseUser,
    isCloudAdmin,
  ]);

  useEffect(() => {
    if (!storageHydrated) return;
    void saveEncryptedStorage(ENCRYPTED_STORAGE_KEYS.settings, settings);
  }, [settings, storageHydrated]);

  useEffect(() => {
    if (!storageHydrated) return;
    void saveEncryptedStorage(ENCRYPTED_STORAGE_KEYS.roster, roster);
  }, [roster, storageHydrated]);

  useEffect(() => {
    if (!storageHydrated) return;
    if (clearedRosterBackup && clearedRosterBackup.length > 0) {
      void saveEncryptedStorage(
        ENCRYPTED_STORAGE_KEYS.undoRoster,
        clearedRosterBackup
      );
    } else {
      removeEncryptedStorage(ENCRYPTED_STORAGE_KEYS.undoRoster);
    }
  }, [clearedRosterBackup, storageHydrated]);

  useEffect(() => {
    if (!storageHydrated) return;
    void saveEncryptedStorage(ENCRYPTED_STORAGE_KEYS.checkInLog, checkInLog);
  }, [checkInLog, storageHydrated]);

  useEffect(() => {
    if (!storageHydrated) return;
    if (savedMobileMember) {
      void saveEncryptedStorage(
        ENCRYPTED_STORAGE_KEYS.savedMobileMember,
        savedMobileMember
      );
    } else {
      removeEncryptedStorage(ENCRYPTED_STORAGE_KEYS.savedMobileMember);
    }
  }, [savedMobileMember, storageHydrated]);

  useEffect(() => {
    if (!storageHydrated) return;
    if (kioskLocked) {
      void saveEncryptedStorage(ENCRYPTED_STORAGE_KEYS.kioskLock, { locked: true });
    } else {
      removeEncryptedStorage(ENCRYPTED_STORAGE_KEYS.kioskLock);
    }
  }, [kioskLocked, storageHydrated]);

  const pendingLocalData = useMemo(() => {
    if (!isCloudAdmin || !localCacheSnapshot) {
      return { roster: [] as MemberRecord[], checkInLog: [] as CheckInLogEntry[] };
    }
    const cloudCodes = new Set(roster.map((m) => m.code));
    const cloudCheckInIds = new Set(checkInLog.map((e) => e.id));
    return {
      roster: localCacheSnapshot.roster.filter((m) => !cloudCodes.has(m.code)),
      checkInLog: localCacheSnapshot.checkInLog.filter((e) => !cloudCheckInIds.has(e.id)),
    };
  }, [isCloudAdmin, localCacheSnapshot, roster, checkInLog]);

  const pendingLocalSyncCount =
    pendingLocalData.roster.length + pendingLocalData.checkInLog.length;

  const handleCloudSignIn = async () => {
    if (isCloudSigningIn) return;
    setCloudAuthError('');
    setCloudSyncStatus('');
    setCloudSyncError('');
    setIsCloudSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        const host =
          typeof window !== 'undefined' && window.location?.hostname
            ? window.location.hostname
            : 'this domain';
        setCloudAuthError(
          `Domain "${host}" is not authorized for Google Sign-In on this Firebase project. Add "${host}" in Firebase Console (Authentication → Settings → Authorized domains), or use your own Firebase project ID / the authorized AI Studio app URL.`
        );
        return;
      }
      if (code === 'auth/popup-blocked') {
        setCloudAuthError(
          'Your browser blocked the Google Sign-In popup. Allow popups for this site and try again.'
        );
        return;
      }
      setCloudAuthError(extractReadableError(err, 'Google sign-in failed.'));
    } finally {
      setIsCloudSigningIn(false);
    }
  };

  const handleCloudSignOut = async () => {
    setCloudAuthError('');
    setCloudSyncStatus('');
    setCloudSyncError('');
    try {
      await signOut(auth);
    } catch (err) {
      setCloudSyncError(extractReadableError(err, 'Failed to sign out.'));
    }
  };

  const handlePushLocalToCloud = async () => {
    if (!firebaseUser?.emailVerified || !isCloudAdmin || isPushingLocalToCloud) return;
    setCloudSyncError('');
    setCloudSyncStatus('');
    setIsPushingLocalToCloud(true);

    try {
      if (pendingLocalData.roster.length > 0) {
        await upsertCloudMembers(pendingLocalData.roster, firebaseUser.uid);
      }

      const combinedCodes = new Set([
        ...roster.map((m) => m.code),
        ...pendingLocalData.roster.map((m) => m.code),
      ]);
      const validCheckIns = pendingLocalData.checkInLog.filter((entry) =>
        combinedCodes.has(entry.memberCode)
      );

      let pushedCheckIns = 0;
      if (validCheckIns.length > 0) {
        pushedCheckIns = await writeCloudCheckInsBatch(validCheckIns, firebaseUser.uid);
      }

      await saveCloudStationSettings(settingsRef.current, firebaseUser.uid);
      setLocalCacheSnapshot(null);
      setCloudSyncStatus(
        `Synced ${pendingLocalData.roster.length} member${
          pendingLocalData.roster.length === 1 ? '' : 's'
        } and ${pushedCheckIns} check-in${pushedCheckIns === 1 ? '' : 's'} to Firestore.`
      );
    } catch (err) {
      setCloudSyncError(
        extractReadableError(err, 'Failed to push local cache to Firestore.')
      );
    } finally {
      setIsPushingLocalToCloud(false);
    }
  };

  const performVerifiedCheckIn = async (params: {
    memberCode: string;
    method: CheckInMethod;
    targetMode: CheckInMode;
  }): Promise<
    | {
        ok: true;
        confirmation: {
          memberCode: string;
          memberName: string;
          method: CheckInMethod;
        };
      }
    | { ok: false; error: string }
  > => {
    if (firebaseUser && firebaseUser.emailVerified) {
      let verifiedMember: MemberRecord | null = null;
      if (isCloudAdmin) {
        const localMatch = verifyRosterCheckIn(params.memberCode, roster);
        if (localMatch.valid) {
          verifiedMember = localMatch.member;
        }
      }

      if (!verifiedMember) {
        try {
          verifiedMember = await lookupCloudRosterMember(params.memberCode);
        } catch (err) {
          return {
            ok: false,
            error: extractReadableError(
              err,
              'Unable to verify member code with cloud roster.'
            ),
          };
        }
      }

      if (!verifiedMember) {
        return {
          ok: false,
          error:
            'Member code not found on roster. Please check your number or ask the front desk.',
        };
      }

      const entry = createCheckInEntry({
        memberCode: verifiedMember.code,
        memberName: verifiedMember.name,
        method: params.method,
        mode: params.targetMode,
        roster: [verifiedMember],
      });

      try {
        await writeCloudCheckIn({ entry, uid: firebaseUser.uid });
      } catch (err) {
        return {
          ok: false,
          error: extractReadableError(err, 'Failed to save check-in to Firestore.'),
        };
      }

      setCheckInLog((prev) => [entry, ...prev.filter((item) => item.id !== entry.id)]);

      if (shouldSavePersonalQuickSignIn(params.targetMode)) {
        setSavedMobileMember({
          code: entry.memberCode,
          name: entry.memberName,
        });
      }

      return {
        ok: true,
        confirmation: {
          memberCode: entry.memberCode,
          memberName: entry.memberName,
          method: entry.method,
        },
      };
    }

    const rosterCheck = verifyRosterCheckIn(params.memberCode, roster);
    if (!rosterCheck.valid) {
      return {
        ok: false,
        error: rosterCheck.error,
      };
    }

    const entry = createCheckInEntry({
      memberCode: rosterCheck.member.code,
      memberName: rosterCheck.member.name,
      method: params.method,
      mode: params.targetMode,
      roster,
    });
    setCheckInLog((prev) => [entry, ...prev]);

    // Save ONLY the user's own personal check-in when using Mobile Member Login (never on shared Kiosk!)
    if (shouldSavePersonalQuickSignIn(params.targetMode)) {
      setSavedMobileMember({
        code: entry.memberCode,
        name: entry.memberName,
      });
    }

    return {
      ok: true,
      confirmation: {
        memberCode: entry.memberCode,
        memberName: entry.memberName,
        method: entry.method,
      },
    };
  };

  const handleSelectMobileLogin = () => {
    setPortalError('');
    setMode('mobile');
    setScreen('checkin');
  };

  const handleQuickMobileSignInFromPortal = async () => {
    if (!savedMobileMember || isQuickSigningIn) return;
    setPortalError('');
    setIsQuickSigningIn(true);
    try {
      const attempt = await performVerifiedCheckIn({
        memberCode: savedMobileMember.code,
        method: 'keypad',
        targetMode: 'mobile',
      });
      if (!attempt.ok) {
        setPortalError(attempt.error);
        return;
      }

      setPendingQuickConfirmation(attempt.confirmation);
      setMode('mobile');
      setScreen('checkin');
    } finally {
      setIsQuickSigningIn(false);
    }
  };

  const handleRequestKioskLaunch = () => {
    setPortalError('');
    setPinPrompt('kiosk');
  };

  const handleKioskUnlocked = () => {
    setPinPrompt(null);
    setKioskLocked(true);
    void saveEncryptedStorage(ENCRYPTED_STORAGE_KEYS.kioskLock, { locked: true });
    setMode('kiosk');
    setScreen('checkin');
  };

  const handleRequestExitKiosk = () => {
    setPinPrompt('exit-kiosk');
  };

  const handleKioskExited = () => {
    setPinPrompt(null);
    setKioskLocked(false);
    removeEncryptedStorage(ENCRYPTED_STORAGE_KEYS.kioskLock);
    setScreen('portal');
    setMode('mobile');
  };

  const handleRequestAdminSettings = () => {
    setPinPrompt('admin');
  };

  const handleAdminUnlocked = () => {
    setPinPrompt(null);
    setScreen('admin');
  };

  const handleCompleteCheckIn = async (params: {
    memberCode: string;
    memberName?: string;
    method: CheckInMethod;
  }) => {
    return performVerifiedCheckIn({
      memberCode: params.memberCode,
      method: params.method,
      targetMode: mode,
    });
  };

  const handleImportMembers = async (imported: ImportedMemberInput[]) => {
    const result = mergeImportedMembers(roster, imported);
    setRoster(result.nextRoster);

    if (firebaseUser?.emailVerified && isCloudAdmin && result.addedMembers.length > 0) {
      setCloudSyncError('');
      try {
        await upsertCloudMembers(result.addedMembers, firebaseUser.uid);
      } catch (err) {
        const msg = extractReadableError(err, 'Failed to sync new members to Firestore.');
        setCloudSyncError(msg);
        throw new Error(msg);
      }
    }

    return {
      addedMembers: result.addedMembers,
      skippedCount: result.skippedCount,
    };
  };

  const handleRemoveMember = async (id: string) => {
    const target = roster.find((m) => m.id === id);
    setRoster((prev) => prev.filter((m) => m.id !== id));

    if (firebaseUser?.emailVerified && isCloudAdmin && target) {
      setCloudSyncError('');
      try {
        await deleteCloudMember(target.code);
      } catch (err) {
        setCloudSyncError(
          extractReadableError(err, 'Failed to remove member from Firestore.')
        );
      }
    }
  };

  const handleClearRoster = async () => {
    if (roster.length === 0) return;
    const codesToDelete = roster.map((m) => m.code);
    setClearedRosterBackup(roster);
    setRoster([]);

    if (firebaseUser?.emailVerified && isCloudAdmin) {
      setCloudSyncError('');
      try {
        await deleteCloudMembersBatch(codesToDelete);
      } catch (err) {
        setCloudSyncError(
          extractReadableError(err, 'Failed to clear roster in Firestore.')
        );
      }
    }
  };

  const handleUndoClearRoster = async () => {
    if (!clearedRosterBackup || clearedRosterBackup.length === 0) return;
    const backup = clearedRosterBackup;
    if (roster.length === 0) {
      setRoster(sortRosterByCode(backup));
    } else {
      const merged = mergeImportedMembers(roster, backup);
      setRoster(merged.nextRoster);
    }
    setClearedRosterBackup(null);

    if (firebaseUser?.emailVerified && isCloudAdmin) {
      setCloudSyncError('');
      try {
        await upsertCloudMembers(backup, firebaseUser.uid);
      } catch (err) {
        setCloudSyncError(
          extractReadableError(err, 'Failed to restore roster in Firestore.')
        );
      }
    }
  };

  const handleDismissUndoRoster = () => {
    setClearedRosterBackup(null);
  };

  const handleReplaceFormattedRoster = async (nextRoster: MemberRecord[]) => {
    const sorted = sortRosterByCode(nextRoster);
    setRoster(sorted);

    if (firebaseUser?.emailVerified && isCloudAdmin && sorted.length > 0) {
      setCloudSyncError('');
      try {
        await updateCloudMemberNames(sorted, firebaseUser.uid);
      } catch (err) {
        const msg = extractReadableError(
          err,
          'Failed to sync formatted roster names to Firestore.'
        );
        setCloudSyncError(msg);
        throw new Error(msg);
      }
    }
  };

  const handleApplyEncryptedSaveBundle = async (bundle: {
    roster: MemberRecord[];
    checkInLog: CheckInLogEntry[];
    settings: KioskSettings;
  }) => {
    setRoster(bundle.roster);
    setCheckInLog(bundle.checkInLog);
    settingsRef.current = bundle.settings;
    setSettings(bundle.settings);

    if (firebaseUser?.emailVerified && isCloudAdmin) {
      setCloudSyncError('');
      try {
        if (bundle.roster.length > 0) {
          await upsertCloudMembers(bundle.roster, firebaseUser.uid);
        }
        await saveCloudStationSettings(bundle.settings, firebaseUser.uid);
        const rosterCodes = new Set(bundle.roster.map((m) => m.code));
        const validEntries = bundle.checkInLog.filter((entry) =>
          rosterCodes.has(entry.memberCode)
        );
        if (validEntries.length > 0) {
          await writeCloudCheckInsBatch(validEntries, firebaseUser.uid);
        }
      } catch (err) {
        const msg = extractReadableError(
          err,
          'Restored locally, but failed to sync save bundle to Firestore.'
        );
        setCloudSyncError(msg);
        throw new Error(msg);
      }
    }
  };

  const handleClearLog = async () => {
    const idsToDelete = checkInLog.map((entry) => entry.id);
    setCheckInLog([]);

    if (firebaseUser?.emailVerified && isCloudAdmin && idsToDelete.length > 0) {
      setCloudSyncError('');
      try {
        await clearCloudCheckIns(idsToDelete);
      } catch (err) {
        setCloudSyncError(
          extractReadableError(err, 'Failed to clear check-ins in Firestore.')
        );
      }
    }
  };

  const handleUpdateSettings = (partial: Partial<KioskSettings>) => {
    const prev = settingsRef.current;
    const next: KioskSettings = {
      ...prev,
      ...partial,
      autoResetSeconds: clampAutoResetSeconds(
        partial.autoResetSeconds ?? prev.autoResetSeconds
      ),
    };
    settingsRef.current = next;
    setSettings(next);

    if (firebaseUser?.emailVerified && isCloudAdmin) {
      void saveCloudStationSettings(next, firebaseUser.uid).catch((err) => {
        setCloudSyncError(
          extractReadableError(err, 'Failed to save station settings to Firestore.')
        );
      });
    }
  };

  const handleExitKioskMode = () => {
    if (mode === 'kiosk' || kioskLocked) {
      setPinPrompt('exit-kiosk');
      return;
    }
    setScreen('portal');
    setMode('mobile');
  };

  if (!storageHydrated && hasStoredKioskLock) {
    return <div className="min-h-screen bg-[#F4F6FA]" aria-busy="true" />;
  }

  return (
    <>
      {screen === 'portal' && (
        <PortalSelectionScreen
          savedMobileMember={savedMobileMember}
          portalError={portalError}
          isQuickSigningIn={isQuickSigningIn}
          onSelectMobileLogin={handleSelectMobileLogin}
          onQuickMobileSignIn={handleQuickMobileSignInFromPortal}
          onForgetSavedMember={() => {
            setPortalError('');
            setSavedMobileMember(null);
          }}
          onRequestKioskLaunch={handleRequestKioskLaunch}
          onRequestAdminSettings={handleRequestAdminSettings}
        />
      )}

      {screen === 'checkin' && (
        <CheckInScreen
          mode={mode}
          settings={settings}
          savedMobileMember={savedMobileMember}
          pendingQuickConfirmation={pendingQuickConfirmation}
          authReady={authReady}
          isCloudSignedIn={Boolean(firebaseUser)}
          isCloudSigningIn={isCloudSigningIn}
          cloudAuthError={cloudAuthError}
          onCloudSignIn={() => void handleCloudSignIn()}
          onClearPendingQuickConfirmation={() => setPendingQuickConfirmation(null)}
          onUpdateSettings={handleUpdateSettings}
          onCompleteCheckIn={handleCompleteCheckIn}
          onForgetSavedMember={() => setSavedMobileMember(null)}
          onRequestAdminSettings={handleRequestAdminSettings}
          onRequestExitKiosk={handleRequestExitKiosk}
          onExitMobileMode={() => setScreen('portal')}
        />
      )}

      {screen === 'admin' && (
        <AdminSettingsScreen
          activeMode={mode}
          settings={settings}
          checkInLog={checkInLog}
          roster={roster}
          clearedRosterCount={clearedRosterBackup?.length ?? 0}
          authReady={authReady}
          cloudUserEmail={firebaseUser?.email ?? null}
          isCloudSignedIn={Boolean(firebaseUser)}
          isCloudAdmin={isCloudAdmin}
          isCloudSigningIn={isCloudSigningIn}
          isPushingLocalToCloud={isPushingLocalToCloud}
          pendingLocalSyncCount={pendingLocalSyncCount}
          cloudAuthError={cloudAuthError}
          cloudSyncStatus={cloudSyncStatus}
          cloudSyncError={cloudSyncError}
          onCloudSignIn={() => void handleCloudSignIn()}
          onCloudSignOut={() => void handleCloudSignOut()}
          onPushLocalToCloud={handlePushLocalToCloud}
          onUpdateSettings={handleUpdateSettings}
          onClearLog={handleClearLog}
          onImportMembers={handleImportMembers}
          onRemoveMember={handleRemoveMember}
          onClearRoster={handleClearRoster}
          onUndoClearRoster={handleUndoClearRoster}
          onDismissUndoRoster={handleDismissUndoRoster}
          onReplaceFormattedRoster={handleReplaceFormattedRoster}
          onApplyEncryptedSaveBundle={handleApplyEncryptedSaveBundle}
          onBackToCheckIn={() => setScreen('checkin')}
          onExitKioskMode={handleExitKioskMode}
        />
      )}

      {/* Kiosk Launcher PIN Prompt */}
      <PinPromptModal
        isOpen={pinPrompt === 'kiosk'}
        title="Kiosk Launcher PIN"
        description="Enter the 5-digit Kiosk PIN to unlock front-desk mode."
        submitLabel="Unlock Kiosk"
        accentVariant="orange"
        onVerify={(pin) => verifyKioskPin(pin, authCredentials)}
        onSuccess={handleKioskUnlocked}
        onClose={() => setPinPrompt(null)}
        errorMessage="Incorrect Kiosk PIN. Please try again."
      />

      {/* Exit Kiosk Mode PIN Prompt */}
      <PinPromptModal
        isOpen={pinPrompt === 'exit-kiosk'}
        title="Exit Kiosk Mode"
        description="Enter the 5-digit Kiosk PIN to unlock and exit kiosk mode."
        submitLabel="Exit Kiosk"
        accentVariant="orange"
        onVerify={(pin) => verifyKioskPin(pin, authCredentials)}
        onSuccess={handleKioskExited}
        onClose={() => setPinPrompt(null)}
        errorMessage="Incorrect Kiosk PIN. Please try again."
      />

      {/* Admin Settings PIN Prompt */}
      <PinPromptModal
        isOpen={pinPrompt === 'admin'}
        title="Admin Settings PIN"
        description="Enter the 5-digit Admin PIN to access kiosk controls."
        submitLabel="Open Settings"
        accentVariant="royal"
        onVerify={(pin) => verifyAdminPin(pin, authCredentials)}
        onSuccess={handleAdminUnlocked}
        onClose={() => setPinPrompt(null)}
        errorMessage="Incorrect Admin PIN. Please try again."
      />
    </>
  );
}
