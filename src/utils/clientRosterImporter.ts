import { createWorker } from 'tesseract.js';
import { ImportedMemberInput, parseMemberTextList } from './checkinLogic';

export interface ClientRosterImageInput {
  id: string;
  name: string;
  previewUrl: string;
}

/**
 * Extracts member names (and optional codes) from a pasted text message and/or
 * uploaded roster pictures 100% client-side in the browser with no backend API.
 */
export async function importMembersClientSide(params: {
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
        : `Initializing OCR for ${images.length} pictures...`
    );

    const worker = await createWorker('eng');
    try {
      for (let idx = 0; idx < images.length; idx += 1) {
        onProgress?.(
          `Reading picture ${idx + 1} of ${images.length}...`
        );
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

  return collected;
}
