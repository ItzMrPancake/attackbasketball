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
  shouldSavePersonalQuickSignIn,
  verifyAdminPin,
  verifyKioskPin,
} from './utils/checkinLogic';

const SETTINGS_STORAGE_KEY = 'attack_bball_kiosk_settings_v1';
const ROSTER_STORAGE_KEY = 'attack_bball_member_roster_v1';
const SAVED_MOBILE_MEMBER_KEY = 'attack_bball_saved_mobile_member_v1';

function loadStoredSettings(): KioskSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<KioskSettings>;
    return {
      cameraId: parsed.cameraId ?? DEFAULT_SETTINGS.cameraId,
      cameraFacing:
        parsed.cameraFacing === 'user' || parsed.cameraFacing === 'environment'
          ? parsed.cameraFacing
          : DEFAULT_SETTINGS.cameraFacing,
      scannerEnabled:
        typeof parsed.scannerEnabled === 'boolean'
          ? parsed.scannerEnabled
          : DEFAULT_SETTINGS.scannerEnabled,
      autoResetSeconds: clampAutoResetSeconds(
        parsed.autoResetSeconds ?? DEFAULT_SETTINGS.autoResetSeconds
      ),
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_SETTINGS.soundEnabled,
      mirrorCamera:
        typeof parsed.mirrorCamera === 'boolean'
          ? parsed.mirrorCamera
          : DEFAULT_SETTINGS.mirrorCamera,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadStoredRoster(): MemberRecord[] {
  try {
    const raw = window.localStorage.getItem(ROSTER_STORAGE_KEY);
    if (!raw) return DEFAULT_MEMBER_ROSTER;
    const parsed = JSON.parse(raw) as MemberRecord[];
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_MEMBER_ROSTER;
    return parsed.filter(
      (m) => m && typeof m.id === 'string' && typeof m.name === 'string' && typeof m.code === 'string'
    );
  } catch {
    return DEFAULT_MEMBER_ROSTER;
  }
}

function loadSavedMobileMember(): SavedMobileMember | null {
  try {
    const raw = window.localStorage.getItem(SAVED_MOBILE_MEMBER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedMobileMember>;
    if (typeof parsed.code === 'string' && typeof parsed.name === 'string' && parsed.code.length > 0) {
      return { name: parsed.name, code: parsed.code };
    }
    return null;
  } catch {
    return null;
  }
}

export default function App() {
  const [screen, setScreen] = useState<ScreenView>('portal');
  const [mode, setMode] = useState<CheckInMode>('mobile');
  const [pinPrompt, setPinPrompt] = useState<'kiosk' | 'admin' | null>(null);
  const [settings, setSettings] = useState<KioskSettings>(loadStoredSettings);
  const [roster, setRoster] = useState<MemberRecord[]>(loadStoredRoster);
  const [savedMobileMember, setSavedMobileMember] = useState<SavedMobileMember | null>(
    loadSavedMobileMember
  );
  const [checkInLog, setCheckInLog] = useState<CheckInLogEntry[]>(INITIAL_CHECKIN_LOG);
  const [pendingQuickConfirmation, setPendingQuickConfirmation] = useState<{
    memberCode: string;
    memberName: string;
    method: CheckInMethod;
  } | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota or restricted-mode errors
    }
  }, [settings]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ROSTER_STORAGE_KEY, JSON.stringify(roster));
    } catch {
      // Ignore storage quota errors
    }
  }, [roster]);

  useEffect(() => {
    try {
      if (savedMobileMember) {
        window.localStorage.setItem(
          SAVED_MOBILE_MEMBER_KEY,
          JSON.stringify(savedMobileMember)
        );
      } else {
        window.localStorage.removeItem(SAVED_MOBILE_MEMBER_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [savedMobileMember]);

  const handleSelectMobileLogin = () => {
    setMode('mobile');
    setScreen('checkin');
  };

  const handleQuickMobileSignInFromPortal = () => {
    if (!savedMobileMember) return;
    const entry = createCheckInEntry({
      memberCode: savedMobileMember.code,
      memberName: savedMobileMember.name,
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
    setPinPrompt('kiosk');
  };

  const handleKioskUnlocked = () => {
    setPinPrompt(null);
    setMode('kiosk');
    setScreen('checkin');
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
  }) => {
    const entry = createCheckInEntry({
      memberCode: params.memberCode,
      memberName: params.memberName,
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
      memberCode: entry.memberCode,
      memberName: entry.memberName,
      method: entry.method,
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
    setScreen('portal');
    setMode('mobile');
  };

  return (
    <>
      {screen === 'portal' && (
        <PortalSelectionScreen
          savedMobileMember={savedMobileMember}
          onSelectMobileLogin={handleSelectMobileLogin}
          onQuickMobileSignIn={handleQuickMobileSignInFromPortal}
          onForgetSavedMember={() => setSavedMobileMember(null)}
          onRequestKioskLaunch={handleRequestKioskLaunch}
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
          onExitMobileMode={() => setScreen('portal')}
        />
      )}

      {screen === 'admin' && (
        <AdminSettingsScreen
          activeMode={mode}
          settings={settings}
          checkInLog={checkInLog}
          roster={roster}
          onUpdateSettings={handleUpdateSettings}
          onClearLog={() => setCheckInLog([])}
          onImportMembers={handleImportMembers}
          onRemoveMember={handleRemoveMember}
          onBackToCheckIn={() => setScreen('checkin')}
          onExitKioskMode={handleExitKioskMode}
        />
      )}

      {/* Kiosk Launcher PIN Prompt (20142 only) */}
      <PinPromptModal
        isOpen={pinPrompt === 'kiosk'}
        title="Kiosk Launcher PIN"
        description="Enter the 5-digit Kiosk PIN to unlock front-desk mode."
        submitLabel="Unlock Kiosk"
        accentVariant="orange"
        onVerify={verifyKioskPin}
        onSuccess={handleKioskUnlocked}
        onClose={() => setPinPrompt(null)}
        errorMessage="Incorrect Kiosk PIN. Please try again."
      />

      {/* Admin Settings PIN Prompt (20895 only) */}
      <PinPromptModal
        isOpen={pinPrompt === 'admin'}
        title="Admin Settings PIN"
        description="Enter the 5-digit Admin PIN to access kiosk controls."
        submitLabel="Open Settings"
        accentVariant="royal"
        onVerify={verifyAdminPin}
        onSuccess={handleAdminUnlocked}
        onClose={() => setPinPrompt(null)}
        errorMessage="Incorrect Admin PIN. Please try again."
      />
    </>
  );
}
