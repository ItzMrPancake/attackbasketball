import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  Clock,
  Cloud,
  Copy,
  Download,
  FileSpreadsheet,
  FlipHorizontal2,
  ImagePlus,
  KeyRound,
  Loader2,
  LogOut,
  QrCode,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { AttackLogo } from './AttackLogo';
import { MemberQrPassModal } from './QrPassMakerPanel';
import {
  AUTO_RESET_OPTIONS,
  CAMERA_FACING_OPTIONS,
  CheckInLogEntry,
  CheckInMode,
  ImportedMemberInput,
  KioskSettings,
  MemberRecord,
  buildCheckInLogCsv,
  createEncryptedSaveCode,
  parseEncryptedSaveCode,
} from '../utils/checkinLogic';
import {
  formatExistingRosterWithAi,
  importMembersWithAi,
} from '../utils/clientRosterImporter';

interface PendingImage {
  id: string;
  name: string;
  mimeType: string;
  data: string;
  previewUrl: string;
}

interface AdminSettingsScreenProps {
  activeMode: CheckInMode;
  settings: KioskSettings;
  checkInLog: CheckInLogEntry[];
  roster: MemberRecord[];
  clearedRosterCount: number;
  authReady?: boolean;
  cloudUserEmail?: string | null;
  isCloudSignedIn?: boolean;
  isCloudAdmin?: boolean;
  isCloudSigningIn?: boolean;
  isPushingLocalToCloud?: boolean;
  pendingLocalSyncCount?: number;
  cloudAuthError?: string;
  cloudSyncStatus?: string;
  cloudSyncError?: string;
  onCloudSignIn?: () => void;
  onCloudSignOut?: () => void;
  onPushLocalToCloud?: () => Promise<void> | void;
  onUpdateSettings: (partial: Partial<KioskSettings>) => void;
  onClearLog: () => Promise<void> | void;
  onImportMembers: (imported: ImportedMemberInput[]) =>
    | Promise<{
        addedMembers: MemberRecord[];
        skippedCount: number;
      }>
    | {
        addedMembers: MemberRecord[];
        skippedCount: number;
      };
  onRemoveMember: (id: string) => Promise<void> | void;
  onClearRoster: () => Promise<void> | void;
  onUndoClearRoster: () => Promise<void> | void;
  onDismissUndoRoster: () => void;
  onReplaceFormattedRoster: (nextRoster: MemberRecord[]) => Promise<void> | void;
  onApplyEncryptedSaveBundle: (bundle: {
    roster: MemberRecord[];
    checkInLog: CheckInLogEntry[];
    settings: KioskSettings;
  }) => Promise<void> | void;
  onBackToCheckIn: () => void;
  onExitKioskMode: () => void;
}

function readFileAsBase64(file: File): Promise<PendingImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      const data = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      resolve({
        id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        mimeType: file.type || 'image/png',
        data,
        previewUrl: result,
      });
    };
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function AdminSettingsScreen({
  activeMode,
  settings,
  checkInLog,
  roster,
  clearedRosterCount,
  authReady = true,
  cloudUserEmail = null,
  isCloudSignedIn = false,
  isCloudAdmin = false,
  isCloudSigningIn = false,
  isPushingLocalToCloud = false,
  pendingLocalSyncCount = 0,
  cloudAuthError = '',
  cloudSyncStatus = '',
  cloudSyncError = '',
  onCloudSignIn,
  onCloudSignOut,
  onPushLocalToCloud,
  onUpdateSettings,
  onClearLog,
  onImportMembers,
  onRemoveMember,
  onClearRoster,
  onUndoClearRoster,
  onDismissUndoRoster,
  onReplaceFormattedRoster,
  onApplyEncryptedSaveBundle,
  onBackToCheckIn,
  onExitKioskMode,
}: AdminSettingsScreenProps) {
  const [activeTab, setActiveTab] = useState<'station' | 'roster'>('station');
  const [logFilter, setLogFilter] = useState<'all' | 'qr' | 'keypad'>('all');
  const [activeQrModalMember, setActiveQrModalMember] = useState<MemberRecord | null>(null);

  // Roster import & AI format state
  const [importMessage, setImportMessage] = useState('');
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState('');
  const [importError, setImportError] = useState('');
  const [importStatus, setImportStatus] = useState('');
  const [isFormattingRoster, setIsFormattingRoster] = useState(false);
  const [rosterFormatStatus, setRosterFormatStatus] = useState('');
  const [rosterFormatError, setRosterFormatError] = useState('');
  const [rosterSearch, setRosterSearch] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Portable encrypted save code state
  const [generatedSaveCode, setGeneratedSaveCode] = useState('');
  const [saveCodeCopied, setSaveCodeCopied] = useState(false);
  const [restoreCodeInput, setRestoreCodeInput] = useState('');
  const [saveCodeStatus, setSaveCodeStatus] = useState('');
  const [saveCodeError, setSaveCodeError] = useState('');

  const filteredLog = checkInLog.filter((entry) => {
    if (logFilter === 'all') return true;
    return entry.method === logFilter;
  });

  const filteredRoster = roster.filter((m) => {
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return true;
    return m.name.toLowerCase().includes(q) || m.code.toLowerCase().includes(q);
  });

  const handleImagesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    setImportError('');
    setImportStatus('');
    try {
      const loaded = await Promise.all(files.map(readFileAsBase64));
      setPendingImages((prev) => [...prev, ...loaded]);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Unable to read selected images.');
    } finally {
      e.target.value = '';
    }
  };

  const handleRemovePendingImage = (id: string) => {
    setPendingImages((prev) => prev.filter((img) => img.id !== id));
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportError('');
    setImportStatus('');

    if (!importMessage.trim() && pendingImages.length === 0) {
      setImportError('Paste a message with names or add one or more roster pictures.');
      return;
    }

    setIsImporting(true);
    setImportProgress('');
    setRosterFormatError('');
    setRosterFormatStatus('');
    try {
      const { members: extracted } = await importMembersWithAi({
        message: importMessage,
        images: pendingImages.map((img) => ({
          id: img.id,
          name: img.name,
          mimeType: img.mimeType,
          data: img.data,
          previewUrl: img.previewUrl,
        })),
        onProgress: (label) => setImportProgress(label),
      });

      if (extracted.length === 0) {
        setImportError('No member names were found in the message or pictures.');
        return;
      }

      const { addedMembers, skippedCount } = await onImportMembers(extracted);
      setImportMessage('');
      setPendingImages([]);

      if (addedMembers.length === 0) {
        setImportStatus(
          `All ${skippedCount} extracted member${skippedCount === 1 ? ' was' : 's were'} already in the roster.`
        );
      } else {
        setImportStatus(
          `Formatted & imported ${addedMembers.length} member${addedMembers.length === 1 ? '' : 's'} with check-in codes${
            skippedCount > 0 ? ` (${skippedCount} duplicate skipped)` : ''
          }.`
        );
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import members.');
    } finally {
      setIsImporting(false);
      setImportProgress('');
    }
  };

  const handleAiFormatRoster = async () => {
    if (roster.length === 0 || isFormattingRoster) return;
    setRosterFormatError('');
    setRosterFormatStatus('');
    setIsFormattingRoster(true);

    try {
      const { nextRoster } = await formatExistingRosterWithAi(roster);
      await onReplaceFormattedRoster(nextRoster);
      setRosterFormatStatus(
        `Formatted ${nextRoster.length} member${nextRoster.length === 1 ? '' : 's'} with AI.`
      );
    } catch (err) {
      setRosterFormatError(
        err instanceof Error ? err.message : 'Failed to format roster with AI.'
      );
    } finally {
      setIsFormattingRoster(false);
    }
  };

  const handleGenerateSaveCode = async () => {
    setSaveCodeError('');
    setSaveCodeStatus('');
    setSaveCodeCopied(false);

    try {
      const code = await createEncryptedSaveCode({
        roster,
        checkInLog,
        settings,
      });
      setGeneratedSaveCode(code);
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(code);
          setSaveCodeCopied(true);
          setSaveCodeStatus('Encrypted save code generated and copied.');
          return;
        } catch {
          // Clipboard permission may be unavailable; display code directly
        }
      }
      setSaveCodeStatus('Encrypted save code generated below.');
    } catch {
      setSaveCodeError('Could not encrypt save code in this browser.');
    }
  };

  const handleCopyGeneratedCode = async () => {
    if (!generatedSaveCode) return;
    try {
      await navigator.clipboard?.writeText(generatedSaveCode);
      setSaveCodeCopied(true);
      setSaveCodeStatus('Encrypted save code copied.');
    } catch {
      setSaveCodeError('Copy blocked by browser—select the code text to copy.');
    }
  };

  const handleRestoreFromSaveCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveCodeError('');
    setSaveCodeStatus('');

    if (!restoreCodeInput.trim()) {
      setSaveCodeError('Paste an encrypted save code first.');
      return;
    }

    const bundle = await parseEncryptedSaveCode(restoreCodeInput.trim());
    if (!bundle) {
      setSaveCodeError('Invalid or corrupted encrypted save code.');
      return;
    }

    try {
      await onApplyEncryptedSaveBundle(bundle);
      setRestoreCodeInput('');
      setSaveCodeStatus(
        `Restored ${bundle.roster.length} member${bundle.roster.length === 1 ? '' : 's'} and ${bundle.checkInLog.length} log entries.`
      );
    } catch (err) {
      setSaveCodeError(
        err instanceof Error ? err.message : 'Failed to apply restored save code.'
      );
    }
  };

  const handleExportLogCsv = () => {
    if (checkInLog.length === 0) return;
    const csv = buildCheckInLogCsv(checkInLog);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    anchor.href = url;
    anchor.download = `attack-basketball-checkins-${dateStamp}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6FA] text-slate-900">
      {/* Header */}
      <header className="w-full bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <AttackLogo size="sm" tone="dark" />
            <div className="flex items-center gap-2 text-sm font-medium text-slate-500 whitespace-nowrap">
              <span aria-hidden="true">·</span>
              <span className="text-slate-900 font-semibold">Admin Settings</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onBackToCheckIn}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to Check-In</span>
            </button>

            <button
              type="button"
              onClick={onExitKioskMode}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>
                {activeMode === 'kiosk' ? 'Exit Kiosk Mode' : 'Exit to Portal'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-7 space-y-6">
        {/* Clean Section Switcher */}
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/80 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab('station')}
            className={`min-h-[40px] px-4 py-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'station'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Station & Log
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('roster')}
            className={`min-h-[40px] px-4 py-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'roster'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Member Roster
          </button>
        </div>

        {activeTab === 'station' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Cloud Sync, Device & Timer Settings */}
            <div className="lg:col-span-5 space-y-6">
              {/* Cloud Sync (Firebase Firestore) */}
              <section
                aria-labelledby="cloud-sync-heading"
                className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Cloud className="w-5 h-5 text-[#173B8F]" aria-hidden="true" />
                    <div>
                      <h2
                        id="cloud-sync-heading"
                        className="font-display text-xl font-bold text-slate-900"
                      >
                        Cloud Sync (Firebase Firestore)
                      </h2>
                      <p className="text-xs text-slate-500">
                        Sync member roster, recent logins, and station settings across all devices.
                      </p>
                    </div>
                  </div>
                </div>

                {!authReady ? (
                  <div className="text-xs text-slate-500 flex items-center gap-2 py-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Checking sign-in status...</span>
                  </div>
                ) : isCloudSignedIn ? (
                  <div className="space-y-3">
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                        <ShieldCheck
                          className={`w-4 h-4 shrink-0 ${
                            isCloudAdmin ? 'text-emerald-600' : 'text-amber-600'
                          }`}
                          aria-hidden="true"
                        />
                        <span>
                          {isCloudAdmin
                            ? 'Admin Sync Active'
                            : 'Signed-in Member Only'}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-slate-600 break-all">
                        {cloudUserEmail}
                      </p>
                      {!isCloudAdmin && (
                        <p className="text-xs text-amber-800 leading-relaxed pt-0.5">
                          Sign in with an admin Google account (such as{' '}
                          <span className="font-mono">blaise123bull@gmail.com</span>) to sync and
                          manage the shared roster across devices.
                        </p>
                      )}
                    </div>

                    {isCloudAdmin && pendingLocalSyncCount > 0 && onPushLocalToCloud && (
                      <button
                        type="button"
                        onClick={() => void onPushLocalToCloud()}
                        disabled={isPushingLocalToCloud}
                        className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#F26522] hover:bg-[#D95314] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        {isPushingLocalToCloud ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {isPushingLocalToCloud
                            ? 'Syncing Local Data...'
                            : `Push ${pendingLocalSyncCount} Local Item${
                                pendingLocalSyncCount === 1 ? '' : 's'
                              } to Firestore`}
                        </span>
                      </button>
                    )}

                    {cloudSyncError && (
                      <p role="alert" className="text-xs font-medium text-red-600">
                        {cloudSyncError}
                      </p>
                    )}
                    {cloudSyncStatus && (
                      <p role="status" className="text-xs font-medium text-emerald-700">
                        {cloudSyncStatus}
                      </p>
                    )}

                    {onCloudSignOut && (
                      <button
                        type="button"
                        onClick={onCloudSignOut}
                        className="w-full min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
                      >
                        Sign Out of Google Sync
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {cloudAuthError && (
                      <p role="alert" className="text-xs font-medium text-red-600">
                        {cloudAuthError}
                      </p>
                    )}
                    {onCloudSignIn && (
                      <button
                        type="button"
                        onClick={onCloudSignIn}
                        disabled={isCloudSigningIn}
                        className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#173B8F] hover:bg-[#112D70] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        {isCloudSigningIn ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Cloud className="w-4 h-4" aria-hidden="true" />
                        )}
                        <span>
                          {isCloudSigningIn ? 'Signing In...' : 'Sign in with Google'}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </section>

              {/* Camera Selection & Scanner Toggle */}
              <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5">
                    <Camera className="w-5 h-5 text-[#173B8F]" aria-hidden="true" />
                    <h2 className="font-display text-xl font-bold text-slate-900">
                      Camera QR Scanner
                    </h2>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.scannerEnabled}
                    aria-label="Camera QR Scanner"
                    onClick={() =>
                      onUpdateSettings({ scannerEnabled: !settings.scannerEnabled })
                    }
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                      settings.scannerEnabled ? 'bg-[#173B8F]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                        settings.scannerEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="space-y-2.5" role="radiogroup" aria-label="Scanner camera lens">
                  {CAMERA_FACING_OPTIONS.map((cam) => {
                    const selected = settings.cameraFacing === cam.id;
                    return (
                      <button
                        key={cam.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={!settings.scannerEnabled}
                        onClick={() => onUpdateSettings({ cameraFacing: cam.id })}
                        className={`w-full min-h-[52px] px-4 py-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors disabled:opacity-50 ${
                          selected
                            ? 'border-[#173B8F] bg-[#173B8F]/5 text-slate-900'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div>
                          <div className="text-sm font-semibold">{cam.label}</div>
                          <div className="text-xs text-slate-500">
                            {cam.id === 'environment'
                              ? 'Back / external webcam facing members'
                              : 'Front-facing device camera'}
                          </div>
                        </div>
                        <div
                          className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                            selected ? 'border-[#173B8F]' : 'border-slate-300'
                          }`}
                        >
                          {selected && (
                            <span className="w-2 h-2 rounded-full bg-[#173B8F]" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Kiosk Auto-Reset Timer & Toggles */}
              <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-6">
                <div>
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <div className="flex items-center gap-2.5">
                      <Clock className="w-5 h-5 text-[#F26522]" aria-hidden="true" />
                      <h2 className="font-display text-xl font-bold text-slate-900">
                        Kiosk Auto-Reset Timer
                      </h2>
                    </div>
                    <span className="font-mono tabular-nums text-sm font-semibold text-[#173B8F]">
                      {settings.autoResetSeconds}s
                    </span>
                  </div>

                  <div
                    className="grid grid-cols-4 gap-2 p-1 bg-slate-100 rounded-xl"
                    role="group"
                    aria-label="Auto-reset timer duration"
                  >
                    {AUTO_RESET_OPTIONS.map((sec) => {
                      const active = settings.autoResetSeconds === sec;
                      return (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => onUpdateSettings({ autoResetSeconds: sec })}
                          aria-pressed={active}
                          className={`min-h-[44px] rounded-lg font-mono tabular-nums text-sm font-semibold transition-colors ${
                            active
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {sec}s
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Hardware/Station Toggles */}
                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <div className="flex items-center justify-between gap-4 min-h-[44px]">
                    <div className="flex items-center gap-2.5">
                      <Volume2 className="w-4 h-4 text-slate-500" aria-hidden="true" />
                      <span className="text-sm font-medium text-slate-800">
                        Check-In Audio Chime
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.soundEnabled}
                      aria-label="Check-In Audio Chime"
                      onClick={() =>
                        onUpdateSettings({ soundEnabled: !settings.soundEnabled })
                      }
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                        settings.soundEnabled ? 'bg-[#173B8F]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                          settings.soundEnabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-4 min-h-[44px]">
                    <div className="flex items-center gap-2.5">
                      <FlipHorizontal2 className="w-4 h-4 text-slate-500" aria-hidden="true" />
                      <span className="text-sm font-medium text-slate-800">
                        Mirror Scanner Preview
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.mirrorCamera}
                      aria-label="Mirror Scanner Preview"
                      onClick={() =>
                        onUpdateSettings({ mirrorCamera: !settings.mirrorCamera })
                      }
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                        settings.mirrorCamera ? 'bg-[#173B8F]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                          settings.mirrorCamera ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </section>

              {/* Save & Transfer via Encrypted Code (No Database) */}
              <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
                <div className="flex items-center gap-2.5">
                  <KeyRound className="w-5 h-5 text-[#173B8F]" aria-hidden="true" />
                  <div>
                    <h2 className="font-display text-xl font-bold text-slate-900">
                      Save &amp; Restore by Code
                    </h2>
                    <p className="text-xs text-slate-500">
                      Portable AES-256 encrypted offline backup &amp; transfer code.
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={handleGenerateSaveCode}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#173B8F] hover:bg-[#112D70] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    <span>Generate Encrypted Save Code</span>
                  </button>

                  {generatedSaveCode && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={generatedSaveCode}
                          aria-label="Generated encrypted save code"
                          onFocus={(e) => e.currentTarget.select()}
                          className="flex-1 h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 font-mono text-xs text-slate-700"
                        />
                        <button
                          type="button"
                          onClick={handleCopyGeneratedCode}
                          aria-label="Copy encrypted save code"
                          className="min-w-[44px] min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 transition-colors shrink-0"
                        >
                          {saveCodeCopied ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{saveCodeCopied ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <form onSubmit={handleRestoreFromSaveCode} className="pt-3 border-t border-slate-100 space-y-2.5">
                  <label
                    htmlFor="restore-save-code-input"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Load From Encrypted Save Code
                  </label>
                  <textarea
                    id="restore-save-code-input"
                    rows={2}
                    value={restoreCodeInput}
                    onChange={(e) => {
                      setSaveCodeError('');
                      setRestoreCodeInput(e.target.value);
                    }}
                    placeholder="Paste ATK1... save code"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#173B8F] focus:bg-white"
                  />
                  {saveCodeError && (
                    <p role="alert" className="text-xs font-medium text-red-600">
                      {saveCodeError}
                    </p>
                  )}
                  {saveCodeStatus && (
                    <p role="status" className="text-xs font-medium text-emerald-700">
                      {saveCodeStatus}
                    </p>
                  )}
                  <button
                    type="submit"
                    className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold transition-colors"
                  >
                    Load Save Code
                  </button>
                </form>
              </section>
            </div>

            {/* Right Column: Check-In Log */}
            <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-6 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-bold text-slate-900">
                    Recent Check-In Log
                  </h2>
                  <p className="text-sm text-slate-500 tabular-nums">
                    {checkInLog.length} total check-ins recorded
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    {(
                      [
                        { key: 'all', label: 'All' },
                        { key: 'qr', label: 'QR Scan' },
                        { key: 'keypad', label: 'Keypad' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setLogFilter(tab.key)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          logFilter === tab.key
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleExportLogCsv}
                    disabled={checkInLog.length === 0}
                    aria-label="Export recent logins spreadsheet"
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#173B8F]/25 bg-[#173B8F]/5 hover:bg-[#173B8F]/10 disabled:opacity-45 disabled:pointer-events-none text-xs font-semibold text-[#173B8F] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Export CSV</span>
                  </button>

                  {checkInLog.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void onClearLog()}
                      aria-label="Clear check-in log"
                      className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:text-red-600 hover:border-red-200 hover:bg-red-50 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>
              </div>

              {filteredLog.length === 0 ? (
                <div className="px-6 py-16 text-center">
                  <p className="text-sm font-medium text-slate-600">
                    No check-in entries to display.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                        <th className="py-3 px-6">Member</th>
                        <th className="py-3 px-4">Code</th>
                        <th className="py-3 px-4">Method</th>
                        <th className="py-3 px-6 text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredLog.map((entry) => (
                        <tr key={entry.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3.5 px-6 font-medium text-slate-900">
                            {entry.memberName}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-slate-700">
                            #{entry.memberCode}
                          </td>
                          <td className="py-3.5 px-4 text-slate-600">
                            <span>{entry.method === 'qr' ? 'QR Scan' : 'Keypad'}</span>
                            <span className="mx-1.5 text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="capitalize">{entry.mode}</span>
                          </td>
                          <td className="py-3.5 px-6 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {entry.timestamp}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Bulk Import via Message or Pictures */}
            <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
              <div className="flex items-center gap-2.5 mb-2">
                <Upload className="w-5 h-5 text-[#F26522]" aria-hidden="true" />
                <h2 className="font-display text-2xl font-bold text-slate-900">
                  Import Member Codes
                </h2>
              </div>
              <p className="text-sm text-slate-600 mb-5">
                Upload roster pictures or paste a message with member names. Codes are assigned automatically if omitted.
              </p>

              <form onSubmit={handleImportSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="import-message-input"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Message or Name List
                  </label>
                  <textarea
                    id="import-message-input"
                    rows={4}
                    value={importMessage}
                    onChange={(e) => {
                      setImportError('');
                      setImportMessage(e.target.value);
                    }}
                    placeholder="e.g. Jordan Bell, Chris Paulson, Alex Rivera (or paste a text message)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#173B8F] focus:bg-white focus:ring-2 focus:ring-[#173B8F]/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor="import-images-input"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Roster Pictures
                  </label>
                  <input
                    ref={fileInputRef}
                    id="import-images-input"
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleImagesSelected}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full min-h-[52px] px-4 py-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 hover:border-[#173B8F] text-sm font-semibold text-slate-700 flex items-center justify-center gap-2 transition-colors"
                  >
                    <ImagePlus className="w-4 h-4 text-[#173B8F]" aria-hidden="true" />
                    <span>
                      {pendingImages.length > 0
                        ? `Add More Pictures (${pendingImages.length} selected)`
                        : 'Select Roster Pictures'}
                    </span>
                  </button>

                  {pendingImages.length > 0 && (
                    <div className="mt-3 grid grid-cols-3 gap-2.5">
                      {pendingImages.map((img) => (
                        <div
                          key={img.id}
                          className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
                        >
                          <img
                            src={img.previewUrl}
                            alt={img.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemovePendingImage(img.id)}
                            aria-label={`Remove ${img.name}`}
                            className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-slate-950/75 text-white hover:bg-red-600 flex items-center justify-center transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {importError && (
                  <p role="alert" className="text-sm font-medium text-red-600">
                    {importError}
                  </p>
                )}

                {importStatus && (
                  <p role="status" className="text-sm font-medium text-emerald-700">
                    {importStatus}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isImporting}
                  className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-[#173B8F] hover:bg-[#112D70] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  {isImporting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>{importProgress || 'Extracting Members...'}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" aria-hidden="true" />
                      <span>Import &amp; Format with AI</span>
                    </>
                  )}
                </button>
              </form>
            </section>

            {/* Right Column: Active Member Roster */}
            <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-6 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <Users className="w-5 h-5 text-[#173B8F]" aria-hidden="true" />
                  <div>
                    <h2 className="font-display text-2xl font-bold text-slate-900">
                      Member Roster
                    </h2>
                    <p className="text-sm text-slate-500 tabular-nums">
                      {roster.length} saved member{roster.length === 1 ? '' : 's'} · ordered by code
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <div className="relative flex-1 sm:w-48">
                    <Search
                      className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={rosterSearch}
                      onChange={(e) => setRosterSearch(e.target.value)}
                      placeholder="Search name or code..."
                      aria-label="Search member roster"
                      className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#173B8F] focus:bg-white"
                    />
                  </div>
                  {roster.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={handleAiFormatRoster}
                        disabled={isFormattingRoster}
                        aria-label="AI Format roster"
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#173B8F]/30 bg-[#173B8F]/5 hover:bg-[#173B8F]/10 disabled:opacity-60 text-xs font-semibold text-[#173B8F] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                      >
                        {isFormattingRoster ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{isFormattingRoster ? 'Formatting...' : 'AI Format'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setRosterFormatError('');
                          setRosterFormatStatus('');
                          void onClearRoster();
                        }}
                        aria-label="Clear member roster"
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:text-red-600 hover:border-red-200 hover:bg-red-50 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Clear</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Undo Clear Roster Banner */}
              {clearedRosterCount > 0 && (
                <div
                  role="status"
                  className="px-6 py-3.5 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3"
                >
                  <p className="text-sm font-medium text-amber-950">
                    Cleared {clearedRosterCount} member{clearedRosterCount === 1 ? '' : 's'} from the roster.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRosterFormatError('');
                        void Promise.resolve(onUndoClearRoster()).then(() => {
                          setRosterFormatStatus(
                            `Restored ${clearedRosterCount} member${clearedRosterCount === 1 ? '' : 's'}.`
                          );
                        });
                      }}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#173B8F] hover:bg-[#112D70] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Undo Clear</span>
                    </button>
                    <button
                      type="button"
                      onClick={onDismissUndoRoster}
                      aria-label="Dismiss undo banner"
                      className="min-w-[36px] min-h-[36px] rounded-lg text-amber-800 hover:bg-amber-200/60 flex items-center justify-center transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {(rosterFormatError || rosterFormatStatus) && (
                <div className="px-6 py-2.5 border-b border-slate-100 bg-slate-50/70">
                  {rosterFormatError && (
                    <p role="alert" className="text-xs font-medium text-red-600">
                      {rosterFormatError}
                    </p>
                  )}
                  {rosterFormatStatus && (
                    <p role="status" className="text-xs font-medium text-emerald-700">
                      {rosterFormatStatus}
                    </p>
                  )}
                </div>
              )}

              {filteredRoster.length === 0 ? (
                <div className="px-6 py-16 text-center">
                  <p className="text-sm font-medium text-slate-600">
                    {roster.length === 0
                      ? 'No members saved yet. Import names or a roster list on the left to save by code.'
                      : 'No matching members found.'}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500 sticky top-0">
                        <th className="py-3 px-6">Member Name</th>
                        <th className="py-3 px-4">Member Code</th>
                        <th className="py-3 px-6 text-right">Action</th>
                      </tr>
                    </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredRoster.map((member) => (
                        <tr key={member.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3.5 px-6 font-medium text-slate-900">
                            {member.name}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums font-semibold text-[#173B8F]">
                            #{member.code}
                          </td>
                          <td className="py-3.5 px-6 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setActiveQrModalMember(member)}
                                aria-label={`QR code for ${member.name}`}
                                title={`QR code for ${member.name}`}
                                className="min-w-[36px] min-h-[36px] p-1.5 rounded-lg border border-[#173B8F]/25 bg-[#173B8F]/5 text-[#173B8F] hover:bg-[#173B8F]/10 inline-flex items-center justify-center transition-colors"
                              >
                                <QrCode className="w-4 h-4" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onRemoveMember(member.id)}
                                aria-label={`Remove ${member.name}`}
                                className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors whitespace-nowrap"
                              >
                                Remove
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <MemberQrPassModal
        member={activeQrModalMember}
        onClose={() => setActiveQrModalMember(null)}
      />
    </div>
  );
}
