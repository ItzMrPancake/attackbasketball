import QRCode from 'qrcode';
import { sanitizeMemberCode } from './checkinLogic';

export type QrPassStyle = 'card' | 'qr-only';

export function buildMemberQrPayload(rawCode: string): string {
  return sanitizeMemberCode(rawCode);
}

export async function generateMemberQrDataUrl(
  rawCode: string,
  width = 360
): Promise<string> {
  const cleanCode = buildMemberQrPayload(rawCode);
  if (!cleanCode) return '';

  return QRCode.toDataURL(cleanCode, {
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function renderMemberQrPassToCanvas(
  canvas: HTMLCanvasElement,
  options: {
    memberCode: string;
    memberName?: string;
    style?: QrPassStyle;
  }
): Promise<boolean> {
  const cleanCode = buildMemberQrPayload(options.memberCode);
  if (!cleanCode) return false;

  const style: QrPassStyle = options.style ?? 'card';
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  if (style === 'qr-only') {
    const size = 560;
    canvas.width = size;
    canvas.height = size;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);

    const qrCanvas = document.createElement('canvas');
    await QRCode.toCanvas(qrCanvas, cleanCode, {
      width: 480,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    });

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrCanvas, 40, 40, 480, 480);
    return true;
  }

  const width = 640;
  const height = 820;
  canvas.width = width;
  canvas.height = height;

  // Crisp white card background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Subtle outer frame
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  // Top Attack Basketball brand header
  const headerHeight = 132;
  const headerGrad = ctx.createLinearGradient(0, 0, width, headerHeight);
  headerGrad.addColorStop(0, '#112554');
  headerGrad.addColorStop(1, '#173B8F');
  ctx.fillStyle = headerGrad;
  ctx.fillRect(0, 0, width, headerHeight);

  // Court-orange accent rule at bottom of header
  ctx.fillStyle = '#F26522';
  ctx.fillRect(0, headerHeight - 6, width, 6);

  // Brand lockup text
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 34px "Barlow Condensed", "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('ATTACK BASKETBALL', width / 2, 52);

  ctx.fillStyle = '#FDBA74';
  ctx.font = '600 17px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('MEMBER CHECK-IN PASS', width / 2, 92);

  // Center QR code frame with generous quiet zone
  const qrBoxSize = 404;
  const qrBoxX = (width - qrBoxSize) / 2;
  const qrBoxY = 172;

  drawRoundedRectPath(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 20);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  const qrSize = 356;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, cleanCode, {
    width: qrSize,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    qrCanvas,
    qrBoxX + (qrBoxSize - qrSize) / 2,
    qrBoxY + (qrBoxSize - qrSize) / 2,
    qrSize,
    qrSize
  );
  ctx.imageSmoothingEnabled = true;

  // Member name
  const displayName = options.memberName?.replace(/\s+/g, ' ').trim();
  if (displayName) {
    ctx.fillStyle = '#0F172A';
    let fontSize = 34;
    ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    while (fontSize > 22 && ctx.measureText(displayName).width > width - 88) {
      fontSize -= 2;
      ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    }
    ctx.fillText(displayName, width / 2, 622);
  } else {
    ctx.fillStyle = '#475569';
    ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Member Check-In Code', width / 2, 622);
  }

  // Member code badge box
  const codeBoxW = 300;
  const codeBoxH = 74;
  const codeBoxX = (width - codeBoxW) / 2;
  const codeBoxY = 656;

  drawRoundedRectPath(ctx, codeBoxX, codeBoxY, codeBoxW, codeBoxH, 14);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#173B8F';
  ctx.font = '700 34px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(`#${cleanCode}`, width / 2, codeBoxY + codeBoxH / 2 + 1);

  // Clean instructional footer
  ctx.fillStyle = '#64748B';
  ctx.font = '500 15px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Scan QR code or type member number at check-in', width / 2, 774);

  return true;
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode QR pass image.'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}

export async function downloadMemberQrPassPng(
  canvas: HTMLCanvasElement,
  memberCode: string,
  memberName?: string
): Promise<void> {
  const cleanCode = buildMemberQrPayload(memberCode) || 'pass';
  const cleanSlug = memberName
    ?.trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const filename = cleanSlug
    ? `attack-pass-${cleanSlug}-${cleanCode}.png`
    : `attack-pass-${cleanCode}.png`;

  const blob = await canvasToPngBlob(canvas);
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function copyMemberQrPassImage(
  canvas: HTMLCanvasElement
): Promise<'copied' | 'unsupported'> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    return 'unsupported';
  }

  try {
    const blob = await canvasToPngBlob(canvas);
    await navigator.clipboard.write([
      new ClipboardItem({
        'image/png': blob,
      }),
    ]);
    return 'copied';
  } catch {
    return 'unsupported';
  }
}
