import { ArrowRight, Lock, Smartphone, UserCheck, X } from 'lucide-react';
import { AttackLogo } from './AttackLogo';
import { SavedMobileMember } from '../utils/checkinLogic';

interface PortalSelectionScreenProps {
  savedMobileMember: SavedMobileMember | null;
  portalError?: string;
  isQuickSigningIn?: boolean;
  onSelectMobileLogin: () => void;
  onQuickMobileSignIn: () => Promise<void> | void;
  onForgetSavedMember: () => void;
  onRequestKioskLaunch: () => void;
  onRequestAdminSettings: () => void;
}

export function PortalSelectionScreen({
  savedMobileMember,
  portalError = '',
  isQuickSigningIn = false,
  onSelectMobileLogin,
  onQuickMobileSignIn,
  onForgetSavedMember,
  onRequestKioskLaunch,
  onRequestAdminSettings,
}: PortalSelectionScreenProps) {
  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6FA] text-slate-900">
      {/* Minimal branded top bar */}
      <header className="w-full bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <AttackLogo size="md" tone="dark" />
          <span className="text-sm font-medium text-slate-500 whitespace-nowrap shrink-0">
            Member Check-In
          </span>
        </div>
      </header>

      {/* Main Focal Mobile Check-In Card */}
      <main className="flex-1 flex items-center justify-center px-4 py-10 sm:px-6 lg:px-8">
        <div className="w-full max-w-lg">
          <div className="text-center mb-8">
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-[#112554] text-balance">
              Member Check-In
            </h1>
            <p className="mt-2.5 text-base text-slate-600">
              Sign in on your phone to check in at the court.
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-7 sm:p-8 shadow-sm space-y-6">
            {savedMobileMember ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#173B8F]/10 text-[#173B8F] flex items-center justify-center shrink-0">
                      <UserCheck className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {savedMobileMember.name}
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-500">
                        Saved pass · #{savedMobileMember.code}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onForgetSavedMember}
                    aria-label="Forget saved member"
                    className="min-w-[40px] min-h-[40px] rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center justify-center transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {portalError && (
                  <p role="alert" className="text-sm font-medium text-red-600">
                    {portalError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => void onQuickMobileSignIn()}
                  disabled={isQuickSigningIn}
                  className="w-full min-h-[54px] px-5 py-3 rounded-xl bg-[#F26522] hover:bg-[#D95314] disabled:opacity-60 active:scale-[0.99] text-white font-semibold text-base flex items-center justify-center gap-2.5 transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F26522]"
                >
                  <UserCheck className="w-5 h-5" aria-hidden="true" />
                  <span>
                    {isQuickSigningIn
                      ? 'Checking In...'
                      : `Quick Sign In · #${savedMobileMember.code}`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onSelectMobileLogin}
                  className="w-full min-h-[48px] px-5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <Smartphone className="w-4 h-4 text-[#173B8F]" aria-hidden="true" />
                  <span>Mobile Member Login</span>
                </button>
              </div>
            ) : (
              <div>
                <div className="w-12 h-12 rounded-xl bg-[#173B8F]/10 text-[#173B8F] flex items-center justify-center mb-5">
                  <Smartphone className="w-6 h-6" aria-hidden="true" />
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                  Mobile Member Login
                </h2>
                <p className="mt-2 text-sm sm:text-base text-slate-600 leading-relaxed">
                  Check in directly on your phone using your member number.
                </p>

                <button
                  type="button"
                  onClick={onSelectMobileLogin}
                  className="mt-7 w-full min-h-[54px] px-5 py-3 rounded-xl bg-[#173B8F] hover:bg-[#112D70] active:scale-[0.99] text-white font-semibold text-base flex items-center justify-center gap-2.5 transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173B8F]"
                >
                  <span>Mobile Member Login</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Discreet, low-profile staff triggers at bottom corners */}
      <footer className="w-full px-6 py-4 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onRequestAdminSettings}
          aria-label="Admin Settings"
          className="min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-600 hover:bg-slate-200/50 inline-flex items-center gap-1.5 opacity-65 hover:opacity-100 transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#173B8F]"
        >
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Admin</span>
        </button>

        <button
          type="button"
          onClick={onRequestKioskLaunch}
          aria-label="Kiosk Mode Launcher"
          className="min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-600 hover:bg-slate-200/50 inline-flex items-center gap-1.5 opacity-65 hover:opacity-100 transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#173B8F]"
        >
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Kiosk</span>
        </button>
      </footer>
    </div>
  );
}
