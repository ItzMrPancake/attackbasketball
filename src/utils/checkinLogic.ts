import {
  DEFAULT_ENCRYPTED_CREDENTIALS,
  EncryptedCredentialVault,
  decryptJsonPayload,
  encryptJsonPayload,
  verifyAdminPinEncrypted,
  verifyKioskPinEncrypted,
} from './cryptoVault';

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

export const DEFAULT_MEMBER_ROSTER: MemberRecord[] = [];

export const DEMO_QR_PASSES: Array<{ code: string; name: string }> = [];

export const INITIAL_CHECKIN_LOG: CheckInLogEntry[] = [];

/**
 * Verifies the Kiosk Launcher PIN against encrypted PBKDF2-SHA256 credentials.
 * Strictly rejects the Admin Settings PIN and any other input.
 */
export async function verifyKioskPin(
  input: string,
  credentials: EncryptedCredentialVault = DEFAULT_ENCRYPTED_CREDENTIALS
): Promise<boolean> {
  return verifyKioskPinEncrypted(input, credentials);
}

/**
 * Verifies the Admin Settings PIN against encrypted PBKDF2-SHA256 credentials.
 * Strictly rejects the Kiosk Launcher PIN and any other input.
 */
export async function verifyAdminPin(
  input: string,
  credentials: EncryptedCredentialVault = DEFAULT_ENCRYPTED_CREDENTIALS
): Promise<boolean> {
  return verifyAdminPinEncrypted(input, credentials);
}

export function sanitizeMemberCode(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9-]/g, '').toUpperCase().slice(0, 12);
}

export function sortRosterByCode(roster: MemberRecord[]): MemberRecord[] {
  return [...roster].sort((a, b) =>
    a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: 'base' })
  );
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

export function findRosterMemberByCode(
  rawCode: string,
  roster: MemberRecord[]
): MemberRecord | null {
  const cleaned = sanitizeMemberCode(rawCode);
  if (!cleaned) return null;
  return roster.find((m) => sanitizeMemberCode(m.code) === cleaned) ?? null;
}

export type RosterCheckInValidation =
  | { valid: true; member: MemberRecord }
  | { valid: false; code: string; error: string };

export function verifyRosterCheckIn(
  rawCode: string,
  roster: MemberRecord[]
): RosterCheckInValidation {
  const formatCheck = validateMemberCode(rawCode);
  if (!formatCheck.valid) {
    return {
      valid: false,
      code: formatCheck.code,
      error: formatCheck.error ?? 'Enter a valid member number.',
    };
  }

  if (roster.length === 0) {
    return {
      valid: false,
      code: formatCheck.code,
      error:
        'No members have been added yet. Ask staff to add your code in Admin Settings.',
    };
  }

  const member = findRosterMemberByCode(formatCheck.code, roster);
  if (!member) {
    return {
      valid: false,
      code: formatCheck.code,
      error: `Member #${formatCheck.code} is not on the roster.`,
    };
  }

  return {
    valid: true,
    member,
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
  const found = findRosterMemberByCode(code, roster);
  if (found) return found.name;
  const cleaned = sanitizeMemberCode(code);
  return `Member #${cleaned}`;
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

    nextRoster.push(record);
    addedMembers.push(record);
  }

  return {
    nextRoster: sortRosterByCode(nextRoster),
    addedMembers: sortRosterByCode(addedMembers),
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
const OCR_NOISE_LINES = new Set([
  'roster',
  'member roster',
  'members',
  'member name',
  'member code',
  'name',
  'code',
  'names',
  'players',
  'attack basketball',
  'check in',
  'check-in',
]);

export function parseMemberTextList(text: string): ImportedMemberInput[] {
  const normalized = text
    .replace(/\r\n/g, '\n')
    .replace(/[\t|│]+/g, ' - ')
    .trim();
  if (!normalized) return [];

  // Split by newlines first, then commas/semicolons
  const chunks = normalized
    .split(/[\n,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  const results: ImportedMemberInput[] = [];

  for (let chunk of chunks) {
    // Strip leading bullets or list numbers ("1. ", "2) ", "- ", "* ")
    chunk = chunk.replace(/^(?:\d+[.)]\s+|[-*•]+\s+)/, '').trim();
    if (!chunk) continue;

    // Strip common casual lead-in phrases before a colon (e.g. "Roster: Jordan Bell")
    const colonLeadMatch = chunk.match(/^[a-z\s]{2,30}:\s+(.+)$/i);
    if (colonLeadMatch && !/^#?\d{3,}/.test(chunk)) {
      chunk = colonLeadMatch[1].trim();
    }

    // Collapse repeated spaces and trim stray separator edges
    chunk = chunk.replace(/\s+/g, ' ').replace(/^[-–:]+\s*|\s*[-–:]+$/g, '').trim();
    if (!chunk) continue;

    // Ignore phone timestamps / UI headers / table titles (including multi-column headers)
    if (/^\d{1,2}:\d{2}(?:\s*[ap]m)?$/i.test(chunk)) continue;
    const headerParts = chunk
      .split(/\s+[-–]\s+/)
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean);
    if (
      OCR_NOISE_LINES.has(chunk.toLowerCase()) ||
      (headerParts.length > 0 && headerParts.every((part) => OCR_NOISE_LINES.has(part)))
    ) {
      continue;
    }

    // Match "#1042 Jordan Bell" or "1042 - Jordan Bell"
    const leadingCodeMatch = chunk.match(/^#?([A-Za-z0-9-]{3,12})\s*[-–:]?\s+([A-Za-z][A-Za-z' .-]{1,})$/);
    if (leadingCodeMatch && /\d/.test(leadingCodeMatch[1])) {
      const cleanName = leadingCodeMatch[2].replace(/\s+/g, ' ').trim();
      if (!OCR_NOISE_LINES.has(cleanName.toLowerCase())) {
        results.push({
          code: sanitizeMemberCode(leadingCodeMatch[1]),
          name: cleanName,
        });
      }
      continue;
    }

    // Match "Jordan Bell #1042" or "Jordan Bell - 1042" or "Jordan Bell (1042)"
    const trailingCodeMatch = chunk.match(/^([A-Za-z][A-Za-z' .-]{1,}?)\s*(?:[-–:(]+\s*#?|#)([A-Za-z0-9-]{3,12})\)?$/);
    if (trailingCodeMatch && /\d/.test(trailingCodeMatch[2])) {
      const cleanName = trailingCodeMatch[1].replace(/\s+/g, ' ').trim();
      if (!OCR_NOISE_LINES.has(cleanName.toLowerCase())) {
        results.push({
          name: cleanName,
          code: sanitizeMemberCode(trailingCodeMatch[2]),
        });
      }
      continue;
    }

    // Name-only entry (require at least 2 alphabetic characters and skip obvious single-char OCR noise)
    const cleanName = chunk.replace(/\s+/g, ' ').trim();
    if (/[A-Za-z]{2,}/.test(cleanName) && cleanName.length >= 3 && !OCR_NOISE_LINES.has(cleanName.toLowerCase())) {
      results.push({ name: cleanName });
    }
  }

  return results;
}

export function normalizeSettings(
  raw: Partial<KioskSettings> | null | undefined
): KioskSettings {
  if (!raw || typeof raw !== 'object') return DEFAULT_SETTINGS;
  return {
    cameraId: typeof raw.cameraId === 'string' ? raw.cameraId : DEFAULT_SETTINGS.cameraId,
    cameraFacing:
      raw.cameraFacing === 'user' || raw.cameraFacing === 'environment'
        ? raw.cameraFacing
        : DEFAULT_SETTINGS.cameraFacing,
    scannerEnabled:
      typeof raw.scannerEnabled === 'boolean'
        ? raw.scannerEnabled
        : DEFAULT_SETTINGS.scannerEnabled,
    autoResetSeconds: clampAutoResetSeconds(
      typeof raw.autoResetSeconds === 'number'
        ? raw.autoResetSeconds
        : DEFAULT_SETTINGS.autoResetSeconds
    ),
    soundEnabled:
      typeof raw.soundEnabled === 'boolean'
        ? raw.soundEnabled
        : DEFAULT_SETTINGS.soundEnabled,
    mirrorCamera:
      typeof raw.mirrorCamera === 'boolean'
        ? raw.mirrorCamera
        : DEFAULT_SETTINGS.mirrorCamera,
  };
}

export function normalizeRoster(raw: unknown): MemberRecord[] {
  if (!Array.isArray(raw)) return [];
  const valid = raw
    .filter(
      (m): m is MemberRecord =>
        Boolean(m) &&
        typeof m === 'object' &&
        typeof (m as MemberRecord).id === 'string' &&
        typeof (m as MemberRecord).name === 'string' &&
        typeof (m as MemberRecord).code === 'string'
    )
    .map((m) => ({
      id: m.id,
      name: m.name.trim(),
      code: sanitizeMemberCode(m.code),
    }))
    .filter((m) => m.name.length > 0 && m.code.length >= 3);

  return sortRosterByCode(valid);
}

export function normalizeCheckInLog(raw: unknown): CheckInLogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is CheckInLogEntry =>
      Boolean(entry) &&
      typeof entry === 'object' &&
      typeof (entry as CheckInLogEntry).id === 'string' &&
      typeof (entry as CheckInLogEntry).memberCode === 'string' &&
      typeof (entry as CheckInLogEntry).memberName === 'string' &&
      ((entry as CheckInLogEntry).method === 'qr' ||
        (entry as CheckInLogEntry).method === 'keypad') &&
      ((entry as CheckInLogEntry).mode === 'mobile' ||
        (entry as CheckInLogEntry).mode === 'kiosk') &&
      typeof (entry as CheckInLogEntry).timestamp === 'string'
  );
}

function sanitizeCsvCell(value: string): string {
  const normalized = value.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const formulaSafe = /^[=+\-@\t\r]/.test(normalized) ? `'${normalized}` : normalized;
  if (/[",\n]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export function buildCheckInLogCsv(entries: CheckInLogEntry[]): string {
  const header = ['Member Name', 'Member Code', 'Method', 'Mode', 'Time']
    .map(sanitizeCsvCell)
    .join(',');

  const rows = entries.map((entry) =>
    [
      entry.memberName,
      entry.memberCode,
      entry.method === 'qr' ? 'QR Scan' : 'Keypad',
      entry.mode === 'kiosk' ? 'Kiosk' : 'Mobile',
      entry.timestamp,
    ]
      .map(sanitizeCsvCell)
      .join(',')
  );

  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}

export interface EncryptedSaveBundle {
  v: 1;
  roster: MemberRecord[];
  checkInLog: CheckInLogEntry[];
  settings: KioskSettings;
}

export async function createEncryptedSaveCode(bundle: {
  roster: MemberRecord[];
  checkInLog: CheckInLogEntry[];
  settings: KioskSettings;
}): Promise<string> {
  const payload: EncryptedSaveBundle = {
    v: 1,
    roster: sortRosterByCode(bundle.roster),
    checkInLog: bundle.checkInLog,
    settings: normalizeSettings(bundle.settings),
  };
  return encryptJsonPayload(payload);
}

export async function parseEncryptedSaveCode(code: string): Promise<{
  roster: MemberRecord[];
  checkInLog: CheckInLogEntry[];
  settings: KioskSettings;
} | null> {
  const parsed = await decryptJsonPayload<Partial<EncryptedSaveBundle>>(code);
  if (!parsed || typeof parsed !== 'object' || parsed.v !== 1) {
    return null;
  }

  return {
    roster: normalizeRoster(parsed.roster),
    checkInLog: normalizeCheckInLog(parsed.checkInLog),
    settings: normalizeSettings(parsed.settings),
  };
}

const NAME_PARTICLES = new Set(['da', 'de', 'del', 'della', 'di', 'du', 'la', 'le', 'van', 'von']);
const NAME_SUFFIXES = new Set(['ii', 'iii', 'iv', 'jr', 'jr.', 'sr', 'sr.']);

function capitalizeWord(word: string, isFirst: boolean): string {
  const lower = word.toLowerCase();
  if (NAME_SUFFIXES.has(lower)) {
    if (lower === 'jr' || lower === 'jr.') return 'Jr.';
    if (lower === 'sr' || lower === 'sr.') return 'Sr.';
    return lower.toUpperCase();
  }
  if (!isFirst && NAME_PARTICLES.has(lower)) {
    return lower;
  }
  // Handle hyphenated or apostrophe names (O'Connor, Jean-Luc)
  return word
    .split(/(-|')/)
    .map((segment) => {
      if (segment === '-' || segment === "'") return segment;
      if (!segment) return segment;
      if (/^mc[a-z]{2,}/i.test(segment)) {
        return `Mc${segment.charAt(2).toUpperCase()}${segment.slice(3).toLowerCase()}`;
      }
      return segment.charAt(0).toUpperCase() + segment.slice(1).toLowerCase();
    })
    .join('');
}

export function formatMemberName(rawName: string): string {
  const collapsed = rawName.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  return collapsed
    .split(' ')
    .map((word, idx) => capitalizeWord(word, idx === 0))
    .join(' ');
}

export function applyFormattedRoster(
  existingRoster: MemberRecord[],
  formattedItems: Array<{ id?: string; name: string; code?: string }>
): MemberRecord[] {
  const byId = new Map<string, { name: string; code?: string }>();
  const byCode = new Map<string, { name: string; code?: string }>();

  for (const item of formattedItems) {
    const cleanName = item.name.replace(/\s+/g, ' ').trim();
    if (!cleanName) continue;
    const cleanCode = item.code ? sanitizeMemberCode(item.code) : '';
    if (item.id) {
      byId.set(item.id, { name: cleanName, code: cleanCode || undefined });
    }
    if (cleanCode) {
      byCode.set(cleanCode, { name: cleanName, code: cleanCode });
    }
  }

  const updated = existingRoster.map((member) => {
    const match = byId.get(member.id) ?? byCode.get(member.code);
    if (!match) {
      return {
        ...member,
        name: formatMemberName(member.name),
      };
    }
    return {
      ...member,
      name: match.name,
    };
  });

  return sortRosterByCode(updated);
}

