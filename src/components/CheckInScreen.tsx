import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Cloud,
  Delete,
  Lock,
  UserCheck,
  X,
} from 'lucide-react';
import { AttackLogo } from './AttackLogo';
import { LiveQrScanner } from './LiveQrScanner';
import {
  CameraFacing,
  CheckInMethod,
  CheckInMode,
  KioskSettings,
  SavedMobileMember,
  extractMemberCodeFromQrText,
  sanitizeMemberCode,
  validateMemberCode,
} from '../utils/checkinLogic';
import { playCheckInChime } from '../utils/audioChime';

interface CheckInConfirmation {
  memberCode: string;
  memberName: string;
  method: CheckInMethod;
  rawQrText?: string;
}

type CompleteCheckInResult =
  | { ok: true; confirmation: CheckInConfirmation }
  | { ok: false; error: string };

interface CheckInScreenProps {
  mode: CheckInMode;
  settings: KioskSettings;
  savedMobileMember: SavedMobileMember | null;
  pendingQuickConfirmation?: CheckInConfirmation | null;
  authReady?: boolean;
  isCloudSignedIn?: boolean;
  isCloudSigningIn?: boolean;
  cloudAuthError?: string;
  onCloudSignIn?: () => void;
  onClearPendingQuickConfirmation?: () => void;
  onUpdateSettings: (partial: Partial<KioskSettings>) => void;
  onCompleteCheckIn: (params: {
    memberCode: string;
    memberName?: string;
    method: CheckInMethod;
  }) => Promise<CompleteCheckInResult> | CompleteCheckInResult;
  onForgetSavedMember: () => void;
  onRequestAdminSettings: () => void;
  onRequestExitKiosk: () => void;
  onExitMobileMode: () => void;
}

export function CheckInScreen({
  mode,
  settings,
  savedMobileMember,
  pendingQuickConfirmation = null,
  authReady = true,
  isCloudSignedIn = false,
  isCloudSigningIn = false,
  cloudAuthError = '',
  onCloudSignIn,
  onClearPendingQuickConfirmation,
  onUpdateSettings,
  onCompleteCheckIn,
  onForgetSavedMember,
  onRequestAdminSettings,
  onRequestExitKiosk,
  onExitMobileMode,
}: CheckInScreenProps) {
  const [memberInput, setMemberInput] = useState('');
  const [inputError, setInputError] = useState('');
  const [qrError, setQrError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = React.useRef(false);
  const lastRejectedQrRef = React.useRef<{ code: string; at: number } | null>(null);
  const [confirmation, setConfirmation] = useState<CheckInConfirmation | null>(
    pendingQuickConfirmation
  );
  const [secondsRemaining, setSecondsRemaining] = useState(settings.autoResetSeconds);

  useEffect(() => {
    if (pendingQuickConfirmation) {
      setConfirmation(pendingQuickConfirmation);
      if (settings.soundEnabled) playCheckInChime();
      onClearPendingQuickConfirmation?.();
    }
  }, [pendingQuickConfirmation, settings.soundEnabled, onClearPendingQuickConfirmation]);

  // Automatic countdown & reset after check-in confirmation
  useEffect(() => {
    if (!confirmation) return;

    setSecondsRemaining(settings.autoResetSeconds);

    const interval = window.setInterval(() => {
      setSecondsRemaining((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);

    const timeout = window.setTimeout(() => {
      setConfirmation(null);
      setMemberInput('');
      setInputError('');
      setQrError('');
    }, settings.autoResetSeconds * 1000);

    return () => {
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, [confirmation, settings.autoResetSeconds]);

  useEffect(() => {
    if (!qrError) return;
    const timeout = window.setTimeout(() => setQrError(''), 4000);
    return () => window.clearTimeout(timeout);
  }, [qrError]);

  const handleDigitPress = (digit: string) => {
    if (confirmation) return;
    setInputError('');
    setQrError('');
    setMemberInput((prev) => sanitizeMemberCode(prev + digit));
  };

  const handleBackspace = () => {
    if (confirmation) return;
    setInputError('');
    setQrError('');
    setMemberInput((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (confirmation) return;
    setInputError('');
    setQrError('');
    setMemberInput('');
  };

  const handleKeypadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (confirmation || submittingRef.current) return;

    const validation = validateMemberCode(memberInput);
    if (!validation.valid) {
      setInputError(validation.error ?? 'Enter a valid member number.');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const attempt = await onCompleteCheckIn({
        memberCode: validation.code,
        method: 'keypad',
      });
      if (!attempt.ok) {
        setInputError(attempt.error);
        return;
      }

      setInputError('');
      setQrError('');
      if (settings.soundEnabled) playCheckInChime();
      setConfirmation(attempt.confirmation);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleQuickSignIn = async () => {
    if (!savedMobileMember || mode !== 'mobile' || confirmation || submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const attempt = await onCompleteCheckIn({
        memberCode: savedMobileMember.code,
        memberName: savedMobileMember.name,
        method: 'keypad',
      });
      if (!attempt.ok) {
        setInputError(attempt.error);
        return;
      }

      setInputError('');
      setQrError('');
      if (settings.soundEnabled) playCheckInChime();
      setConfirmation(attempt.confirmation);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleQrDetected = useCallback(
    async (decodedText: string) => {
      if (mode !== 'kiosk' || confirmation || submittingRef.current) return;
      const extracted = extractMemberCodeFromQrText(decodedText);
      if (!extracted) return;

      submittingRef.current = true;
      setIsSubmitting(true);
      try {
        const attempt = await onCompleteCheckIn({
          memberCode: extracted.memberCode,
          method: 'qr',
        });
        if (!attempt.ok) {
          const now = Date.now();
          const prev = lastRejectedQrRef.current;
          if (!prev || prev.code !== extracted.memberCode || now - prev.at > 2500) {
            lastRejectedQrRef.current = { code: extracted.memberCode, at: now };
            setQrError(attempt.error);
          }
          return;
        }

        lastRejectedQrRef.current = null;
        setInputError('');
        setQrError('');
        if (settings.soundEnabled) playCheckInChime();
        setConfirmation({
          ...attempt.confirmation,
          rawQrText: extracted.rawText,
        });
      } finally {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    },
    [confirmation, mode, onCompleteCheckIn, settings.soundEnabled]
  );

  const handleManualReset = () => {
    setConfirmation(null);
    setMemberInput('');
    setInputError('');
    setQrError('');
  };

  const handleCameraFacingChange = (facing: CameraFacing) => {
    onUpdateSettings({ cameraFacing: facing });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6FA] text-slate-900">
      {/* Top Bar */}
      <header className="w-full bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <AttackLogo size="sm" tone="dark" />
            <div className="hidden sm:flex items-center gap-2 text-xs font-medium text-slate-500 whitespace-nowrap">
              <span aria-hidden="true">·</span>
              <span>{mode === 'kiosk' ? 'Front-Desk Kiosk' : 'Mobile Check-In'}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {mode === 'mobile' && (
              <button
                type="button"
                onClick={onExitMobileMode}
                aria-label="Back to Portal"
                className="min-w-[44px] min-h-[44px] px-2.5 sm:px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs sm:text-sm font-medium text-slate-700 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Portal</span>
              </button>
            )}

            {mode === 'kiosk' && (
              <button
                type="button"
                onClick={onRequestExitKiosk}
                aria-label="Exit Kiosk Mode"
                className="min-h-[44px] px-3 sm:px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs sm:text-sm font-medium text-slate-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#173B8F]"
              >
                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                <span>Exit Kiosk</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Check-In Content */}
      <main className="flex-1 flex items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
        <div className={`w-full ${mode === 'kiosk' ? 'max-w-5xl' : 'max-w-lg'}`}>
          <div className="mb-6 sm:mb-8 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#112554]">
                Member Check-In
              </h1>
              <p className="mt-1 text-sm sm:text-base text-slate-600">
                {mode === 'kiosk'
                  ? 'Scan your QR member pass or enter your member number below.'
                  : 'Enter your member number below to check in.'}
              </p>
            </div>
          </div>

          {/* Personal Quick Sign-In Banner: strictly shown ONLY in personal Mobile mode */}
          {mode === 'mobile' && savedMobileMember && (
            <div
              data-testid="mobile-quick-signin-banner"
              className="mb-6 bg-white rounded-2xl border border-[#173B8F]/25 p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-[#173B8F]/10 text-[#173B8F] flex items-center justify-center shrink-0">
                  <UserCheck className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    Saved for this phone: {savedMobileMember.name}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500">
                    Member #{savedMobileMember.code}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleQuickSignIn()}
                  disabled={Boolean(confirmation) || isSubmitting}
                  className="flex-1 sm:flex-initial min-h-[46px] px-5 py-2.5 rounded-xl bg-[#F26522] hover:bg-[#D95314] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <UserCheck className="w-4 h-4" aria-hidden="true" />
                  <span>{isSubmitting ? 'Checking In...' : 'Quick Sign In'}</span>
                </button>
                <button
                  type="button"
                  onClick={onForgetSavedMember}
                  aria-label="Forget saved member"
                  className="min-w-[44px] min-h-[46px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                  <span>Forget</span>
                </button>
              </div>
            </div>
          )}

          {/* Optional Mobile Cloud Sign-In prompt when not signed into Google */}
          {mode === 'mobile' && authReady && !isCloudSignedIn && onCloudSignIn && (
            <div className="mb-6 bg-white rounded-2xl border border-slate-200 px-4 py-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Cloud className="w-4 h-4 text-[#173B8F] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-700">
                    Sign in with Google to sync your check-in with the front desk.
                  </p>
                  {cloudAuthError && (
                    <p role="alert" className="text-xs font-medium text-red-600 mt-0.5">
                      {cloudAuthError}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={onCloudSignIn}
                disabled={isCloudSigningIn}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#173B8F] hover:bg-[#112D70] disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
              >
                {isCloudSigningIn ? 'Signing In...' : 'Sign in with Google'}
              </button>
            </div>
          )}

          <div
            className={
              mode === 'kiosk'
                ? 'grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch'
                : 'grid grid-cols-1 gap-6'
            }
          >
            {/* Live Camera QR Code Scanner (Kiosk mode only) */}
            {mode === 'kiosk' && (
              <div className="flex flex-col">
                <LiveQrScanner
                  enabled={settings.scannerEnabled}
                  paused={Boolean(confirmation)}
                  cameraFacing={settings.cameraFacing}
                  mirrorCamera={settings.mirrorCamera}
                  onChangeCameraFacing={handleCameraFacingChange}
                  onQrDetected={(text) => void handleQrDetected(text)}
                />
                {qrError && (
                  <p role="alert" className="mt-2.5 px-1 text-sm font-medium text-red-600">
                    {qrError}
                  </p>
                )}
              </div>
            )}

            {/* Member Code Keypad Card */}
            <section
              aria-labelledby="keypad-heading"
              className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 flex flex-col justify-between shadow-sm"
            >
              <form onSubmit={handleKeypadSubmit} className="flex flex-col h-full justify-between">
                <div>
                  <h2
                    id="keypad-heading"
                    className="font-display text-2xl font-bold text-slate-900 tracking-tight mb-4"
                  >
                    Member Code Entry
                  </h2>

                  <div>
                    <label
                      htmlFor="member-code-input"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Member Number
                    </label>
                    <input
                      id="member-code-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      value={memberInput}
                      onChange={(e) => {
                        setInputError('');
                        setMemberInput(sanitizeMemberCode(e.target.value));
                      }}
                      placeholder="Enter member number"
                      className="w-full h-14 px-4 rounded-xl border border-slate-300 bg-slate-50 font-mono tabular-nums text-2xl font-semibold tracking-wider text-slate-900 placeholder:text-slate-400 placeholder:text-base placeholder:font-sans placeholder:tracking-normal focus:outline-none focus:border-[#173B8F] focus:bg-white focus:ring-2 focus:ring-[#173B8F]/15"
                    />
                    {inputError && (
                      <p role="alert" className="mt-2 text-sm font-medium text-red-600">
                        {inputError}
                      </p>
                    )}
                  </div>

                  {/* Numeric Keypad */}
                  <div className="grid grid-cols-3 gap-2.5 mt-4">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                      <button
                        key={digit}
                        type="button"
                        onClick={() => handleDigitPress(digit)}
                        className="min-h-[52px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:bg-slate-200 font-mono text-xl font-semibold text-slate-900 transition-colors focus-visible:outline-2 focus-visible:outline-[#173B8F]"
                      >
                        {digit}
                      </button>
                    ))}

                    <button
                      type="button"
                      onClick={handleClear}
                      className="min-h-[52px] rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-sm font-semibold text-slate-600 transition-colors focus-visible:outline-2 focus-visible:outline-[#173B8F]"
                    >
                      Clear
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDigitPress('0')}
                      className="min-h-[52px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:bg-slate-200 font-mono text-xl font-semibold text-slate-900 transition-colors focus-visible:outline-2 focus-visible:outline-[#173B8F]"
                    >
                      0
                    </button>

                    <button
                      type="button"
                      onClick={handleBackspace}
                      aria-label="Backspace digit"
                      className="min-h-[52px] rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-[#173B8F]"
                    >
                      <Delete className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                <div className="mt-5">
                  <button
                    type="submit"
                    disabled={Boolean(confirmation) || isSubmitting}
                    className="w-full min-h-[52px] px-5 py-3 rounded-xl bg-[#F26522] hover:bg-[#D95314] active:scale-[0.99] disabled:opacity-60 text-white font-semibold text-base transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F26522]"
                  >
                    {isSubmitting ? 'Checking In...' : 'Check In'}
                  </button>
                </div>
              </form>
            </section>
          </div>
        </div>
      </main>

      {/* Discreet, low-profile Admin Settings trigger at bottom-left */}
      <footer className="w-full px-6 py-4 flex items-center justify-start">
        <button
          type="button"
          onClick={onRequestAdminSettings}
          aria-label="Admin Settings"
          className="min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-600 hover:bg-slate-200/50 inline-flex items-center gap-1.5 opacity-65 hover:opacity-100 transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#173B8F]"
        >
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Admin</span>
        </button>
      </footer>

      {/* Confirmation Popup ("Checked In!") with automatic 3s reset */}
      {confirmation && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="checked-in-title"
          data-testid="checkin-confirmation"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-2xl">
            <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-5">
              <CheckCircle2 className="w-10 h-10" aria-hidden="true" />
            </div>

            <h2
              id="checked-in-title"
              className="font-display text-4xl font-extrabold tracking-tight text-slate-900"
            >
              Checked In!
            </h2>

            <p className="mt-2 text-lg font-semibold text-[#173B8F]">
              {confirmation.memberName}
            </p>

            <div className="mt-2 flex items-center justify-center gap-2 text-sm text-slate-600 font-mono tabular-nums">
              <span>#{confirmation.memberCode}</span>
              <span aria-hidden="true">·</span>
              <span className="font-sans">
                {confirmation.method === 'qr' ? 'QR Scan' : 'Member Code'}
              </span>
            </div>

            {confirmation.rawQrText && confirmation.rawQrText !== confirmation.memberCode && (
              <p className="mt-1.5 text-xs text-slate-400 font-mono truncate">
                QR: {confirmation.rawQrText}
              </p>
            )}

            {/* Auto-reset countdown indicator */}
            <div className="mt-6 pt-5 border-t border-slate-100">
              <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mb-3">
                <div
                  className="h-full bg-emerald-500 transition-[width] duration-700 ease-linear"
                  style={{
                    width: `${Math.max(
                      0,
                      Math.min(100, (secondsRemaining / settings.autoResetSeconds) * 100)
                    )}%`,
                  }}
                />
              </div>
              <p className="text-sm font-medium text-slate-600 tabular-nums">
                Resetting for next member in{' '}
                <span className="font-bold text-slate-900">{secondsRemaining}s</span>...
              </p>

              <button
                type="button"
                onClick={handleManualReset}
                className="mt-4 w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-sm font-semibold text-slate-700 transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
