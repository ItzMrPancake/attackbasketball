import React, { useEffect, useRef, useState } from 'react';
import { Delete, Lock, ShieldCheck, X } from 'lucide-react';

interface PinPromptModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  submitLabel: string;
  accentVariant?: 'royal' | 'orange';
  onVerify: (pin: string) => boolean | Promise<boolean>;
  onSuccess: () => void;
  onClose: () => void;
  errorMessage: string;
}

const PIN_LENGTH = 5;

export function PinPromptModal({
  isOpen,
  title,
  description,
  submitLabel,
  accentVariant = 'royal',
  onVerify,
  onSuccess,
  onClose,
  errorMessage,
}: PinPromptModalProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setPin('');
      setError('');
      setIsVerifying(false);
      // Focus hidden/accessible input so desktop keyboard entry works immediately
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 40);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleDigit = (digit: string) => {
    if (isVerifying || pin.length >= PIN_LENGTH) return;
    setError('');
    setPin((prev) => prev + digit);
  };

  const handleBackspace = () => {
    if (isVerifying) return;
    setError('');
    setPin((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (isVerifying) return;
    setError('');
    setPin('');
  };

  const attemptSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isVerifying) return;
    if (pin.length === 0) {
      setError('Enter the 5-digit PIN to continue.');
      setShakeKey((k) => k + 1);
      return;
    }

    setIsVerifying(true);
    try {
      const valid = await onVerify(pin);
      if (valid) {
        setError('');
        setPin('');
        onSuccess();
      } else {
        setError(errorMessage);
        setPin('');
        setShakeKey((k) => k + 1);
        inputRef.current?.focus();
      }
    } finally {
      setIsVerifying(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH);
    setError('');
    setPin(digitsOnly);
  };

  const primaryBtnClass =
    accentVariant === 'orange'
      ? 'bg-[#F26522] hover:bg-[#D95314] text-white'
      : 'bg-[#173B8F] hover:bg-[#112D70] text-white';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-modal-title"
    >
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-[#173B8F] flex items-center justify-center shrink-0">
              {accentVariant === 'orange' ? (
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Lock className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div>
              <h2
                id="pin-modal-title"
                className="font-display text-2xl font-bold tracking-tight text-slate-900"
              >
                {title}
              </h2>
              <p className="text-sm text-slate-600">{description}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close PIN prompt"
            className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors focus-visible:outline-2 focus-visible:outline-[#173B8F]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={attemptSubmit} className="p-6 space-y-5">
          {/* Accessible PIN input + 5-slot masked visual */}
          <div>
            <label htmlFor="pin-entry-input" className="sr-only">
              {title}
            </label>
            <div
              key={shakeKey}
              className={`grid grid-cols-5 gap-2.5 ${error ? 'animate-shake-x' : ''}`}
              onClick={() => inputRef.current?.focus()}
            >
              {Array.from({ length: PIN_LENGTH }).map((_, idx) => {
                const isFilled = idx < pin.length;
                const isActive = idx === pin.length;
                return (
                  <div
                    key={idx}
                    className={`h-14 rounded-xl border flex items-center justify-center transition-colors ${
                      error
                        ? 'border-red-400 bg-red-50/60'
                        : isFilled
                          ? 'border-[#173B8F] bg-slate-50'
                          : isActive
                            ? 'border-[#173B8F] bg-white ring-2 ring-[#173B8F]/15'
                            : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    {isFilled ? (
                      <span className="w-3.5 h-3.5 rounded-full bg-slate-900" />
                    ) : (
                      <span className="w-2 h-0.5 rounded-full bg-slate-300" />
                    )}
                  </div>
                );
              })}
            </div>

            <input
              ref={inputRef}
              id="pin-entry-input"
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={PIN_LENGTH}
              value={pin}
              onChange={handleInputChange}
              placeholder="Enter 5-digit PIN"
              aria-label="5-digit PIN"
              className="mt-3 w-full px-3.5 py-2.5 text-center font-mono text-base tracking-[0.35em] rounded-xl border border-slate-200 bg-slate-50 text-slate-900 focus:outline-none focus:border-[#173B8F] focus:bg-white focus:ring-2 focus:ring-[#173B8F]/15"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="text-sm font-medium text-red-600 text-center"
            >
              {error}
            </p>
          )}

          {/* Touch keypad */}
          <div className="grid grid-cols-3 gap-2.5">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => handleDigit(digit)}
                className="min-h-[52px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 font-mono text-xl font-semibold text-slate-900 transition-colors focus-visible:outline-2 focus-visible:outline-[#173B8F]"
              >
                {digit}
              </button>
            ))}

            <button
              type="button"
              onClick={handleClear}
              className="min-h-[52px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-sm font-semibold text-slate-600 transition-colors focus-visible:outline-2 focus-visible:outline-[#173B8F]"
            >
              Clear
            </button>

            <button
              type="button"
              onClick={() => handleDigit('0')}
              className="min-h-[52px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 font-mono text-xl font-semibold text-slate-900 transition-colors focus-visible:outline-2 focus-visible:outline-[#173B8F]"
            >
              0
            </button>

            <button
              type="button"
              onClick={handleBackspace}
              aria-label="Backspace"
              className="min-h-[52px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-[#173B8F]"
            >
              <Delete className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              className={`min-h-[48px] px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173B8F] ${primaryBtnClass}`}
            >
              {submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
