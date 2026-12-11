import { createWorker } from 'tesseract.js';
import {
  ImportedMemberInput,
  MemberRecord,
  applyFormattedRoster,
  formatMemberName,
  parseMemberTextList,
} from './checkinLogic';

export interface ClientRosterImageInput {
  id: string;
  name: string;
  mimeType: string;
  data: string;
  previewUrl: string;
}

async function runClientSideFallbackImport(params: {
  message: string;
  images: ClientRosterImageInput[];
  onProgress?: (label: string) => void;
}): Promise<ImportedMemberInput[]> {
  const { message, images, onProgress } = params;
  const collected: ImportedMemberInput[] = [];

  if (message.trim()) {
    collected.push(...parseMemberTextList(message));
  }

  if (images.length > 0) {
    onProgress?.(
      images.length === 1
        ? 'Reading roster picture...'
        : `Reading ${images.length} roster pictures...`
    );

    const worker = await createWorker('eng');
    try {
      for (let idx = 0; idx < images.length; idx += 1) {
        onProgress?.(`Reading picture ${idx + 1} of ${images.length}...`);
        const result = await worker.recognize(images[idx].previewUrl);
        const ocrText = result?.data?.text ?? '';
        if (ocrText.trim()) {
          collected.push(...parseMemberTextList(ocrText));
        }
      }
    } finally {
      await worker.terminate();
    }
  }

  return collected.map((item) => ({
    ...item,
    name: formatMemberName(item.name),
  }));
}

/**
 * Extracts and formats members using server-side Gemini AI, with automatic
 * in-browser OCR + formatting fallback only when hosted statically (404/405).
 */
export async function importMembersWithAi(params: {
  message: string;
  images: ClientRosterImageInput[];
  onProgress?: (label: string) => void;
}): Promise<{ members: ImportedMemberInput[]; usedStaticFallback: boolean }> {
  const { message, images, onProgress } = params;
  onProgress?.('Formatting with AI...');

  const response = await fetch('./api/format-roster', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'import',
      message: message.trim(),
      images: images.map((img) => ({
        mimeType: img.mimeType,
        data: img.data,
      })),
    }),
  });

  if (response.status === 404 || response.status === 405) {
    const members = await runClientSideFallbackImport({ message, images, onProgress });
    return { members, usedStaticFallback: true };
  }

  const payload = (await response.json()) as {
    members?: ImportedMemberInput[];
    error?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || 'AI roster formatting failed.');
  }

  const members = Array.isArray(payload.members) ? payload.members : [];
  return { members, usedStaticFallback: false };
}

/**
 * Formats an already-saved member roster with Gemini AI (preserving IDs & codes
 * and keeping members ordered by code), falling back on 404/405 static hosting.
 */
export async function formatExistingRosterWithAi(
  roster: MemberRecord[]
): Promise<{ nextRoster: MemberRecord[]; usedStaticFallback: boolean }> {
  const response = await fetch('./api/format-roster', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'format',
      existingRoster: roster.map((m) => ({
        id: m.id,
        name: m.name,
        code: m.code,
      })),
    }),
  });

  if (response.status === 404 || response.status === 405) {
    const formatted = roster.map((m) => ({
      id: m.id,
      name: formatMemberName(m.name),
      code: m.code,
    }));
    return {
      nextRoster: applyFormattedRoster(roster, formatted),
      usedStaticFallback: true,
    };
  }

  const payload = (await response.json()) as {
    members?: Array<{ id?: string; name: string; code?: string }>;
    error?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || 'AI roster formatting failed.');
  }

  const formattedItems = Array.isArray(payload.members) ? payload.members : [];
  return {
    nextRoster: applyFormattedRoster(roster, formattedItems),
    usedStaticFallback: false,
  };
}
