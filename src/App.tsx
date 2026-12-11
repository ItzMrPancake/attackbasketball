import { useEffect, useState } from 'react';
import { AdminSettingsScreen } from './components/AdminSettingsScreen';
import { CheckInScreen } from './components/CheckInScreen';
import { PinPromptModal } from './components/PinPromptModal';
import { PortalSelectionScreen } from './components/PortalSelectionScreen';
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
  const [roster, setRoster] = useState<MemberRecord[]>(DEFAULT_MEMBER_ROSTER);
  const [clearedRosterBackup, setClearedRosterBackup] = useState<MemberRecord[] | null>(
    null
  );
  const [savedMobileMember, setSavedMobileMember] = useState<SavedMobileMember | null>(null);
  const [checkInLog, setCheckInLog] = useState<CheckInLogEntry[]>(INITIAL_CHECKIN_LOG);
  const [authCredentials, setAuthCredentials] = useState<EncryptedCredentialVault>(
    DEFAULT_ENCRYPTED_CREDENTIALS
  );

  const [pendingQuickConfirmation, setPendingQuickConfirmation] = useState<{
    memberCode: string;
    memberName: string;
    method: CheckInMethod;
  } | null>(null);
  const [portalError, setPortalError] = useState('');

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
        setSettings(normalizeSettings(storedSettings));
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

  const handleSelectMobileLogin = () => {
    setPortalError('');
    setMode('mobile');
    setScreen('checkin');
  };

  const handleQuickMobileSignInFromPortal = () => {
    if (!savedMobileMember) return;
    const rosterCheck = verifyRosterCheckIn(savedMobileMember.code, roster);
    if (!rosterCheck.valid) {
      setPortalError(rosterCheck.error);
      return;
    }

    setPortalError('');
    const entry = createCheckInEntry({
      memberCode: rosterCheck.member.code,
      memberName: rosterCheck.member.name,
      method: 'keypad',
      mode: 'mobile',
      roster,
    });
    setCheckInLog((prev) => [entry, ...prev]);
    setPendingQuickConfirmation({
      memberCode: entry.memberCode,
      memberName: entry.memberName,
      method: entry.method,
    });
    setMode('mobile');
    setScreen('checkin');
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

  const handleCompleteCheckIn = (params: {
    memberCode: string;
    memberName?: string;
    method: CheckInMethod;
  }):
    | {
        ok: true;
        confirmation: {
          memberCode: string;
          memberName: string;
          method: CheckInMethod;
        };
      }
    | { ok: false; error: string } => {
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
      mode,
      roster,
    });
    setCheckInLog((prev) => [entry, ...prev]);

    // Save ONLY the user's own personal check-in when using Mobile Member Login (never on shared Kiosk!)
    if (shouldSavePersonalQuickSignIn(mode)) {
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

  const handleImportMembers = (imported: ImportedMemberInput[]) => {
    const result = mergeImportedMembers(roster, imported);
    setRoster(result.nextRoster);
    return {
      addedMembers: result.addedMembers,
      skippedCount: result.skippedCount,
    };
  };

  const handleRemoveMember = (id: string) => {
    setRoster((prev) => prev.filter((m) => m.id !== id));
  };

  const handleClearRoster = () => {
    if (roster.length === 0) return;
    setClearedRosterBackup(roster);
    setRoster([]);
  };

  const handleUndoClearRoster = () => {
    if (!clearedRosterBackup || clearedRosterBackup.length === 0) return;
    if (roster.length === 0) {
      setRoster(sortRosterByCode(clearedRosterBackup));
    } else {
      const merged = mergeImportedMembers(roster, clearedRosterBackup);
      setRoster(merged.nextRoster);
    }
    setClearedRosterBackup(null);
  };

  const handleDismissUndoRoster = () => {
    setClearedRosterBackup(null);
  };

  const handleReplaceFormattedRoster = (nextRoster: MemberRecord[]) => {
    setRoster(sortRosterByCode(nextRoster));
  };

  const handleApplyEncryptedSaveBundle = (bundle: {
    roster: MemberRecord[];
    checkInLog: CheckInLogEntry[];
    settings: KioskSettings;
  }) => {
    setRoster(bundle.roster);
    setCheckInLog(bundle.checkInLog);
    setSettings(bundle.settings);
  };

  const handleUpdateSettings = (partial: Partial<KioskSettings>) => {
    setSettings((prev) => ({
      ...prev,
      ...partial,
      autoResetSeconds: clampAutoResetSeconds(
        partial.autoResetSeconds ?? prev.autoResetSeconds
      ),
    }));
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
          onUpdateSettings={handleUpdateSettings}
          onClearLog={() => setCheckInLog([])}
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
