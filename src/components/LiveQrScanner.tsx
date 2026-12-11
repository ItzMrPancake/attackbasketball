import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, RefreshCw, VideoOff } from 'lucide-react';
import { CAMERA_FACING_OPTIONS, CameraFacing } from '../utils/checkinLogic';

interface Html5QrcodeInstance {
  isScanning: boolean;
  start: (
    cameraIdOrConfig: string | { facingMode: string },
    configuration: {
      fps: number;
      qrbox?: { width: number; height: number };
      aspectRatio?: number;
    },
    qrCodeSuccessCallback: (decodedText: string) => void,
    qrCodeErrorCallback?: (errorMessage: string) => void
  ) => Promise<null>;
  stop: () => Promise<void>;
  clear: () => void;
}

interface Html5QrcodeConstructor {
  new (elementId: string): Html5QrcodeInstance;
}

declare global {
  interface Window {
    Html5Qrcode?: Html5QrcodeConstructor;
  }
}

interface LiveQrScannerProps {
  enabled: boolean;
  paused: boolean;
  cameraFacing: CameraFacing;
  mirrorCamera: boolean;
  onChangeCameraFacing: (facing: CameraFacing) => void;
  onQrDetected: (decodedText: string) => void;
}

type ScannerStatus = 'disabled' | 'starting' | 'active' | 'error';

interface CameraErrorInfo {
  title: string;
  detail: string;
}

function classifyCameraError(err: unknown): CameraErrorInfo {
  const raw =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'string'
        ? err
        : String(err ?? '');
  const lower = raw.toLowerCase();

  if (
    lower.includes('notallowed') ||
    lower.includes('permission') ||
    lower.includes('denied')
  ) {
    return {
      title: 'Camera Access Blocked',
      detail:
        'Allow camera permissions in your browser settings or use the member keypad to check in.',
    };
  }

  if (
    lower.includes('notfound') ||
    lower.includes('no camera') ||
    lower.includes('requested device not found') ||
    lower.includes('overconstrained')
  ) {
    return {
      title: 'Camera Unavailable',
      detail:
        'No usable camera was detected on this device. Switch cameras above or enter your member number on the keypad.',
    };
  }

  if (lower.includes('notreadable') || lower.includes('trackstart')) {
    return {
      title: 'Camera In Use',
      detail:
        'Another application is currently using the camera. Close it and retry, or use the member keypad.',
    };
  }

  if (lower.includes('html5qrcode')) {
    return {
      title: 'Scanner Unavailable',
      detail:
        'The QR scanner script could not initialize. Retry or enter your member number on the keypad.',
    };
  }

  return {
    title: 'Camera Unavailable',
    detail:
      'Unable to start the live camera feed. Retry below or enter your member number on the keypad.',
  };
}

export function LiveQrScanner({
  enabled,
  paused,
  cameraFacing,
  mirrorCamera,
  onChangeCameraFacing,
  onQrDetected,
}: LiveQrScannerProps) {
  const [status, setStatus] = useState<ScannerStatus>(enabled ? 'starting' : 'disabled');
  const [errorInfo, setErrorInfo] = useState<CameraErrorInfo | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const scannerRef = useRef<Html5QrcodeInstance | null>(null);
  const runIdRef = useRef(0);
  const onQrDetectedRef = useRef(onQrDetected);
  onQrDetectedRef.current = onQrDetected;

  const stopAndCleanup = useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (!instance) return;

    try {
      if (instance.isScanning) {
        await instance.stop();
      }
    } catch {
      // Ignore stop errors if stream already closed
    }

    try {
      instance.clear();
    } catch {
      // Ignore DOM clear errors
    }
  }, []);

  useEffect(() => {
    const currentRun = ++runIdRef.current;

    if (!enabled) {
      setStatus('disabled');
      setErrorInfo(null);
      void stopAndCleanup();
      return;
    }

    if (paused) {
      void stopAndCleanup();
      return;
    }

    let cancelled = false;

    const startCamera = async () => {
      setStatus('starting');
      setErrorInfo(null);
      await stopAndCleanup();

      if (cancelled || currentRun !== runIdRef.current) return;

      // Wait briefly if CDN script is still finishing initial parse
      let Html5QrcodeClass = window.Html5Qrcode;
      if (!Html5QrcodeClass) {
        for (let i = 0; i < 12; i++) {
          await new Promise((r) => setTimeout(r, 150));
          if (cancelled || currentRun !== runIdRef.current) return;
          if (window.Html5Qrcode) {
            Html5QrcodeClass = window.Html5Qrcode;
            break;
          }
        }
      }

      if (!Html5QrcodeClass) {
        if (!cancelled && currentRun === runIdRef.current) {
          setStatus('error');
          setErrorInfo(classifyCameraError('html5qrcode not loaded'));
        }
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (!cancelled && currentRun === runIdRef.current) {
          setStatus('error');
          setErrorInfo(classifyCameraError('NotFoundError: no camera mediaDevices'));
        }
        return;
      }

      const instance = new Html5QrcodeClass('attack-qr-reader');
      scannerRef.current = instance;

      try {
        await instance.start(
          { facingMode: cameraFacing },
          {
            fps: 10,
            qrbox: { width: 220, height: 220 },
          },
          (decodedText: string) => {
            if (cancelled || currentRun !== runIdRef.current) return;
            onQrDetectedRef.current(decodedText);
          },
          () => {
            // Ignore per-frame decode misses
          }
        );

        if (cancelled || currentRun !== runIdRef.current) {
          await stopAndCleanup();
          return;
        }

        setStatus('active');
      } catch (err) {
        await stopAndCleanup();
        if (!cancelled && currentRun === runIdRef.current) {
          setStatus('error');
          setErrorInfo(classifyCameraError(err));
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      void stopAndCleanup();
    };
  }, [enabled, paused, cameraFacing, retryToken, stopAndCleanup]);

  return (
    <section
      aria-labelledby="qr-scanner-heading"
      className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 flex flex-col justify-between shadow-sm"
    >
      <div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-4">
          <h2
            id="qr-scanner-heading"
            className="font-display text-2xl font-bold text-slate-900 tracking-tight whitespace-nowrap"
          >
            QR Code Scanner
          </h2>

          {/* Front / Rear Camera Switcher */}
          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="camera-facing-select" className="sr-only">
              Select camera
            </label>
            <div className="relative flex items-center">
              <Camera
                className="w-4 h-4 text-[#173B8F] absolute left-3 pointer-events-none"
                aria-hidden="true"
              />
              <select
                id="camera-facing-select"
                value={cameraFacing}
                disabled={!enabled}
                onChange={(e) => onChangeCameraFacing(e.target.value as CameraFacing)}
                className="min-h-[40px] pl-9 pr-8 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-xs sm:text-sm font-medium text-slate-700 focus:outline-none focus:border-[#173B8F] transition-colors"
              >
                {CAMERA_FACING_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Camera Viewfinder Box */}
        <div
          className="relative aspect-[4/3] w-full rounded-xl bg-[#0D1B3E] overflow-hidden border border-slate-800"
          data-scanner-status={status}
        >
          {/* Dedicated wrapper so html5-qrcode's inline position:relative stays strictly inset-0 */}
          <div
            className={`absolute inset-0 w-full h-full ${
              mirrorCamera ? '-scale-x-100' : ''
            } ${status === 'active' ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
          >
            <div id="attack-qr-reader" className="w-full h-full" />
          </div>

          {/* Reticle overlay when camera is active */}
          {status === 'active' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-44 h-44 sm:w-52 sm:h-52 relative">
                <span className="absolute top-0 left-0 w-7 h-7 border-t-4 border-l-4 border-[#F26522] rounded-tl-lg" />
                <span className="absolute top-0 right-0 w-7 h-7 border-t-4 border-r-4 border-[#F26522] rounded-tr-lg" />
                <span className="absolute bottom-0 left-0 w-7 h-7 border-b-4 border-l-4 border-[#F26522] rounded-bl-lg" />
                <span className="absolute bottom-0 right-0 w-7 h-7 border-b-4 border-r-4 border-[#F26522] rounded-br-lg" />
                <div
                  className="absolute inset-x-2 top-2 h-0.5 bg-[#F26522] shadow-[0_0_12px_2px_rgba(242,101,34,0.8)] animate-scan-sweep"
                  aria-hidden="true"
                />
              </div>
            </div>
          )}

          {/* Starting State */}
          {status === 'starting' && (
            <div className="absolute inset-0 z-10 flex items-center justify-center p-6">
              <div className="text-center text-white space-y-2 max-w-xs">
                <Camera className="w-10 h-10 text-[#F26522] mx-auto" aria-hidden="true" />
                <p className="text-sm font-semibold">Starting Camera Scanner...</p>
                <p className="text-xs text-slate-300">
                  Point your QR pass at the viewfinder when ready.
                </p>
              </div>
            </div>
          )}

          {/* Disabled in Admin Settings State */}
          {status === 'disabled' && (
            <div
              className="absolute inset-0 z-10 flex items-center justify-center p-6"
              data-testid="scanner-disabled-state"
            >
              <div className="text-center text-white max-w-xs space-y-2.5">
                <div className="w-12 h-12 rounded-xl bg-white/10 text-slate-300 flex items-center justify-center mx-auto">
                  <VideoOff className="w-6 h-6" aria-hidden="true" />
                </div>
                <p className="text-base font-semibold">Camera Scanner Off</p>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Turned off in Admin Settings. Enter your member number on the keypad to check in.
                </p>
              </div>
            </div>
          )}

          {/* Permission Blocked / Unavailable Fallback */}
          {status === 'error' && errorInfo && (
            <div
              role="alert"
              className="absolute inset-0 z-10 flex items-center justify-center p-6"
              data-testid="scanner-fallback-alert"
            >
              <div className="text-center text-white max-w-sm space-y-3">
                <div className="w-12 h-12 rounded-xl bg-[#F26522]/15 text-[#F26522] flex items-center justify-center mx-auto">
                  <CameraOff className="w-6 h-6" aria-hidden="true" />
                </div>
                <p className="text-base font-semibold">{errorInfo.title}</p>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {errorInfo.detail}
                </p>
                <button
                  type="button"
                  onClick={() => setRetryToken((t) => t + 1)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                >
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  <span>Retry Camera</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Scanner Status Footer */}
      <div className="mt-4 flex items-center justify-between gap-3 text-xs sm:text-sm text-slate-600">
        <span>
          {status === 'active'
            ? 'Scanner active — hold QR code inside frame'
            : status === 'disabled'
              ? 'Camera scanner disabled by admin'
              : status === 'starting'
                ? 'Connecting to camera...'
                : 'Use manual keypad or retry camera'}
        </span>
      </div>
    </section>
  );
}
