export const KIOSK_LAUNCHER_PIN = '20142';
export const ADMIN_SETTINGS_PIN = '20895';

export type ScreenView = 'portal' | 'checkin' | 'admin';
export type CheckInMode = 'mobile' | 'kiosk';
export type CheckInMethod = 'qr' | 'keypad';

export interface CameraOption {
  id: string;
  label: string;
  location: string;
}

export type CameraFacing = 'environment' | 'user';

export interface KioskSettings {
  cameraId: string;
  cameraFacing: CameraFacing;
  scannerEnabled: boolean;
  autoResetSeconds: number;
  soundEnabled: boolean;
  mirrorCamera: boolean;
}

export interface MemberRecord {
  id: string;
  name: string;
  code: string;
}

export interface SavedMobileMember {
  name: string;
  code: string;
}

export interface CheckInLogEntry {
  id: string;
  memberCode: string;
  memberName: string;
  method: CheckInMethod;
  mode: CheckInMode;
  timestamp: string;
}

export const CAMERA_OPTIONS: CameraOption[] = [
  { id: 'front-desk-usb', label: 'Front-Desk Wide QR Cam', location: 'USB Port 1' },
  { id: 'overhead-scanner', label: 'Overhead Court Gate Reader', location: 'Optical Dock' },
  { id: 'device-front', label: 'Built-In Front Camera', location: 'Integrated' },
  { id: 'device-rear', label: 'Mobile Rear Camera', location: 'Integrated' },
];

export const CAMERA_FACING_OPTIONS: Array<{ id: CameraFacing; label: string }> = [
  { id: 'environment', label: 'Rear Camera (Back)' },
  { id: 'user', label: 'Front Camera (Selfie)' },
];

export const AUTO_RESET_OPTIONS = [2, 3, 5, 10] as const;

export const DEFAULT_SETTINGS: KioskSettings = {
  cameraId: 'front-desk-usb',
  cameraFacing: 'environment',
  scannerEnabled: true,
  autoResetSeconds: 3,
  soundEnabled: true,
  mirrorCamera: false,
};

export const DEFAULT_MEMBER_ROSTER: MemberRecord[] = [
  { id: 'mem-1042', name: 'Marcus Vance', code: '1042' },
  { id: 'mem-2189', name: 'Elena Brooks', code: '2189' },
  { id: 'mem-3054', name: 'Devon Carter', code: '3054' },
  { id: 'mem-4410', name: 'Jalen Brooks', code: '4410' },
  { id: 'mem-5190', name: 'Maya Lin', code: '5190' },
];

export const DEMO_QR_PASSES: Array<{ code: string; name: string }> = [
  { code: '1042', name: 'Marcus Vance' },
  { code: '2189', name: 'Elena Brooks' },
  { code: '3054', name: 'Devon Carter' },
  { code: '4410', name: 'Jalen Brooks' },
  { code: '5190', name: 'Maya Lin' },
];

export const INITIAL_CHECKIN_LOG: CheckInLogEntry[] = [
  {
    id: 'seed-1',
    memberCode: '3054',
    memberName: 'Devon Carter',
    method: 'qr',
    mode: 'kiosk',
    timestamp: '3:42 PM',
  },
  {
    id: 'seed-2',
    memberCode: '2189',
    memberName: 'Elena Brooks',
    method: 'keypad',
    mode: 'mobile',
    timestamp: '3:36 PM',
  },
  {
    id: 'seed-3',
    memberCode: '1042',
    memberName: 'Marcus Vance',
    method: 'qr',
    mode: 'kiosk',
    timestamp: '3:28 PM',
  },
  {
    id: 'seed-4',
    memberCode: '4410',
    memberName: 'Jalen Brooks',
    method: 'keypad',
    mode: 'kiosk',
    timestamp: '3:15 PM',
  },
];

/**
 * Verifies the Kiosk Launcher PIN (20142).
 * Strictly rejects the Admin Settings PIN (20895) and any other input.
 */
export function verifyKioskPin(input: string): boolean {
  const normalized = input.trim();
  if (normalized === ADMIN_SETTINGS_PIN) {
    return false;
  }
  return normalized === KIOSK_LAUNCHER_PIN;
}

/**
 * Verifies the Admin Settings PIN (20895).
 * Strictly rejects the Kiosk Launcher PIN (20142) and any other input.
 */
export function verifyAdminPin(input: string): boolean {
  const normalized = input.trim();
  if (normalized === KIOSK_LAUNCHER_PIN) {
    return false;
  }
  return normalized === ADMIN_SETTINGS_PIN;
}

export function sanitizeMemberCode(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9-]/g, '').toUpperCase().slice(0, 12);
}

export interface MemberValidationResult {
  valid: boolean;
  code: string;
  error?: string;
}

export function validateMemberCode(raw: string): MemberValidationResult {
  const cleaned = sanitizeMemberCode(raw);
  if (!cleaned) {
    return {
      valid: false,
      code: '',
      error: 'Enter your member number to check in.',
    };
  }
  if (cleaned.length < 3) {
    return {
      valid: false,
      code: cleaned,
      error: 'Member number must be at least 3 characters.',
    };
  }
  return {
    valid: true,
    code: cleaned,
  };
}

export function clampAutoResetSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_SETTINGS.autoResetSeconds;
  return Math.min(15, Math.max(1, Math.round(seconds)));
}

export function resolveMemberName(
  code: string,
  roster: MemberRecord[] = DEFAULT_MEMBER_ROSTER
): string {
  const cleaned = sanitizeMemberCode(code);
  const found = roster.find((m) => m.code === cleaned);
  return found ? found.name : `Member #${cleaned}`;
}

export function formatCheckInTime(date: Date = new Date()): string {
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function createCheckInEntry(params: {
  memberCode: string;
  memberName?: string;
  method: CheckInMethod;
  mode: CheckInMode;
  roster?: MemberRecord[];
  now?: Date;
}): CheckInLogEntry {
  const code = sanitizeMemberCode(params.memberCode);
  const now = params.now ?? new Date();
  return {
    id: `chk-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    memberCode: code,
    memberName: params.memberName ?? resolveMemberName(code, params.roster),
    method: params.method,
    mode: params.mode,
    timestamp: formatCheckInTime(now),
  };
}

export function getCameraById(cameraId: string): CameraOption {
  return CAMERA_OPTIONS.find((c) => c.id === cameraId) ?? CAMERA_OPTIONS[0];
}

/**
 * Only saves personal quick sign-in on personal Mobile Check-In.
 * Shared front-desk Kiosk mode never saves or leaks other members' codes.
 */
export function shouldSavePersonalQuickSignIn(mode: CheckInMode): boolean {
  return mode === 'mobile';
}

export function generateUniqueMemberCode(usedCodes: Set<string>): string {
  for (let attempt = 0; attempt < 500; attempt++) {
    const candidate = String(1000 + Math.floor(Math.random() * 9000));
    if (!usedCodes.has(candidate)) {
      return candidate;
    }
  }
  let seq = 10000;
  while (usedCodes.has(String(seq))) {
    seq += 1;
  }
  return String(seq);
}

export interface ImportedMemberInput {
  name: string;
  code?: string;
}

export interface MergeMembersResult {
  nextRoster: MemberRecord[];
  addedMembers: MemberRecord[];
  skippedCount: number;
}

export function mergeImportedMembers(
  existingRoster: MemberRecord[],
  imported: ImportedMemberInput[]
): MergeMembersResult {
  const nextRoster = [...existingRoster];
  const usedCodes = new Set(existingRoster.map((m) => m.code));
  const seenNames = new Set(existingRoster.map((m) => m.name.trim().toLowerCase()));
  const addedMembers: MemberRecord[] = [];
  let skippedCount = 0;

  for (const raw of imported) {
    const cleanName = raw.name.replace(/\s+/g, ' ').trim();
    if (!cleanName) {
      skippedCount += 1;
      continue;
    }

    const nameKey = cleanName.toLowerCase();
    if (seenNames.has(nameKey)) {
      skippedCount += 1;
      continue;
    }

    const explicitCode = raw.code ? sanitizeMemberCode(raw.code) : '';
    const finalCode =
      explicitCode.length >= 3 && !usedCodes.has(explicitCode)
        ? explicitCode
        : generateUniqueMemberCode(usedCodes);

    usedCodes.add(finalCode);
    seenNames.add(nameKey);

    const record: MemberRecord = {
      id: `mem-${finalCode}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      code: finalCode,
    };

    nextRoster.unshift(record);
    addedMembers.push(record);
  }

  return {
    nextRoster,
    addedMembers,
    skippedCount,
  };
}

export function extractMemberCodeFromQrText(decodedText: string): {
  memberCode: string;
  rawText: string;
} | null {
  const rawText = decodedText.trim();
  if (!rawText) return null;

  // 1. JSON payload: {"memberId":"2189"} / {"code":"2189"} / {"memberCode":"2189"}
  if (rawText.startsWith('{') && rawText.endsWith('}')) {
    try {
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const candidate =
        parsed.memberCode ?? parsed.memberId ?? parsed.code ?? parsed.id;
      if (typeof candidate === 'string' || typeof candidate === 'number') {
        const cleaned = sanitizeMemberCode(String(candidate));
        if (cleaned) {
          return { memberCode: cleaned, rawText };
        }
      }
    } catch {
      // Fall through to text/URL extraction
    }
  }

  // 2. URL payload: https://.../checkin?code=3054 or .../member/3054
  if (/^https?:\/\//i.test(rawText)) {
    try {
      const url = new URL(rawText);
      const paramCode =
        url.searchParams.get('code') ??
        url.searchParams.get('member') ??
        url.searchParams.get('id');
      if (paramCode) {
        const cleaned = sanitizeMemberCode(paramCode);
        if (cleaned) return { memberCode: cleaned, rawText };
      }
      const lastSegment = url.pathname.split('/').filter(Boolean).pop();
      if (lastSegment) {
        const cleaned = sanitizeMemberCode(lastSegment);
        if (cleaned) return { memberCode: cleaned, rawText };
      }
    } catch {
      // Fall through
    }
  }

  // 3. Prefixed text like "PASS #1042" or "MEMBER:2189"
  const prefixedMatch = rawText.match(/(?:pass|member|id|code)\s*[#:=\-]?\s*([a-z0-9-]{3,12})/i);
  if (prefixedMatch?.[1]) {
    const cleaned = sanitizeMemberCode(prefixedMatch[1]);
    if (cleaned) return { memberCode: cleaned, rawText };
  }

  // 4. Direct alphanumeric code
  const direct = sanitizeMemberCode(rawText);
  if (direct) {
    return { memberCode: direct, rawText };
  }

  return null;
}

/**
 * Parses a pasted roster message or list of names (with optional codes) locally
 * when running on static hosting such as GitHub Pages without a backend API.
 */
export function parseMemberTextList(text: string): ImportedMemberInput[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Split by newlines first, then commas/semicolons
  const chunks = normalized
    .split(/[\n,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  const results: ImportedMemberInput[] = [];

  for (let chunk of chunks) {
    // Strip leading bullets or list numbers ("1. ", "2) ", "- ", "* ")
    chunk = chunk.replace(/^(?:\d+[.)]\s+|[-*•]\s+)/, '').trim();
    if (!chunk) continue;

    // Strip common casual lead-in phrases before a colon (e.g. "Roster: Jordan Bell")
    const colonLeadMatch = chunk.match(/^[a-z\s]{2,30}:\s+(.+)$/i);
    if (colonLeadMatch && !/^#?\d{3,}/.test(chunk)) {
      chunk = colonLeadMatch[1].trim();
    }

    // Match "#1042 Jordan Bell" or "1042 - Jordan Bell"
    const leadingCodeMatch = chunk.match(/^#?([A-Za-z0-9-]{3,12})\s*[-–:]?\s+([A-Za-z][A-Za-z' .-]{1,})$/);
    if (leadingCodeMatch && /\d/.test(leadingCodeMatch[1])) {
      results.push({
        code: sanitizeMemberCode(leadingCodeMatch[1]),
        name: leadingCodeMatch[2].replace(/\s+/g, ' ').trim(),
      });
      continue;
    }

    // Match "Jordan Bell #1042" or "Jordan Bell - 1042" or "Jordan Bell (1042)"
    const trailingCodeMatch = chunk.match(/^([A-Za-z][A-Za-z' .-]{1,}?)\s*(?:[-–:(]+\s*#?|#)([A-Za-z0-9-]{3,12})\)?$/);
    if (trailingCodeMatch && /\d/.test(trailingCodeMatch[2])) {
      results.push({
        name: trailingCodeMatch[1].replace(/\s+/g, ' ').trim(),
        code: sanitizeMemberCode(trailingCodeMatch[2]),
      });
      continue;
    }

    // Name-only entry
    const cleanName = chunk.replace(/\s+/g, ' ').trim();
    if (/[A-Za-z]{2,}/.test(cleanName)) {
      results.push({ name: cleanName });
    }
  }

  return results;
}


