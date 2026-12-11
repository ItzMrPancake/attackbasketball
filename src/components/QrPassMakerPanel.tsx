import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  X,
} from 'lucide-react';
import { MemberRecord } from '../utils/checkinLogic';
import {
  QrPassStyle,
  copyMemberQrPassImage,
  downloadMemberQrPassPng,
  renderMemberQrPassToCanvas,
} from '../utils/qrPassMaker';

interface MemberQrPassModalProps {
  member: MemberRecord | null;
  onClose: () => void;
}

export function MemberQrPassModal({ member, onClose }: MemberQrPassModalProps) {
  const [passStyle, setPassStyle] = useState<QrPassStyle>('card');
  const [copiedImage, setCopiedImage] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isReady, setIsReady] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!member) return;
    setStatusMessage('');
    setErrorMessage('');
    setCopiedImage(false);
    setCopiedCode(false);

    let cancelled = false;
    const draw = async () => {
      if (!canvasRef.current) return;
      try {
        const rendered = await renderMemberQrPassToCanvas(canvasRef.current, {
          memberCode: member.code,
          memberName: member.name,
          style: passStyle,
        });
        if (!cancelled) setIsReady(rendered);
      } catch {
        if (!cancelled) setIsReady(false);
      }
    };
    draw();

    return () => {
      cancelled = true;
    };
  }, [member, passStyle]);

  useEffect(() => {
    if (!member) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [member, onClose]);

  if (!member) return null;

  const handleDownload = async () => {
    if (!canvasRef.current || !isReady) return;
    setErrorMessage('');
    try {
      await downloadMemberQrPassPng(canvasRef.current, member.code, member.name);
      setStatusMessage(`Downloaded PNG pass for ${member.name}.`);
    } catch {
      setErrorMessage('Unable to download pass image.');
    }
  };

  const handleCopyImage = async () => {
    if (!canvasRef.current || !isReady) return;
    setErrorMessage('');
    setStatusMessage('');
    const result = await copyMemberQrPassImage(canvasRef.current);
    if (result === 'copied') {
      setCopiedImage(true);
      setStatusMessage('QR pass image copied to clipboard.');
      setTimeout(() => setCopiedImage(false), 2200);
    } else {
      setErrorMessage(
        'Clipboard image copy is blocked by this browser — use Download PNG or Copy Code.'
      );
    }
  };

  const handleCopyCode = async () => {
    setErrorMessage('');
    try {
      await navigator.clipboard?.writeText(member.code);
      setCopiedCode(true);
      setStatusMessage(`Copied code ${member.code}.`);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setErrorMessage('Clipboard access blocked by browser.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="member-qr-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="member-qr-modal-title"
              className="font-display text-xl font-bold text-slate-900 truncate"
            >
              {member.name}
            </h2>
            <p className="text-xs text-slate-500 font-mono tabular-nums">
              Member Code #{member.code}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR pass modal"
            className="min-w-[40px] min-h-[40px] rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setPassStyle('card')}
              className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                passStyle === 'card'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pass Card
            </button>
            <button
              type="button"
              onClick={() => setPassStyle('qr-only')}
              className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                passStyle === 'qr-only'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              QR Code Only
            </button>
          </div>

          <div className="max-w-[260px] mx-auto rounded-2xl overflow-hidden border border-slate-200 shadow-sm bg-white">
            <canvas
              ref={canvasRef}
              aria-label={`QR check-in pass for ${member.name}`}
              className="w-full h-auto block"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleCopyImage}
              disabled={!isReady}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#173B8F] hover:bg-[#112D70] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              {copiedImage ? (
                <Check className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Copy className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{copiedImage ? 'Copied' : 'Copy Image'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownload}
              disabled={!isReady}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F26522] hover:bg-[#D95516] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Download PNG</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyCode}
            className="w-full min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {copiedCode ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{copiedCode ? 'Copied Code' : `Copy Code (${member.code})`}</span>
          </button>

          {errorMessage && (
            <p role="alert" className="text-xs font-medium text-red-600 text-center">
              {errorMessage}
            </p>
          )}
          {statusMessage && (
            <p role="status" className="text-xs font-medium text-emerald-700 text-center">
              {statusMessage}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
