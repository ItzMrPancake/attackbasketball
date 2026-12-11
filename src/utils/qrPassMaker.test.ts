import test from 'node:test';
import assert from 'node:assert/strict';
import { extractMemberCodeFromQrText } from './checkinLogic';
import { buildMemberQrPayload, generateMemberQrDataUrl } from './qrPassMaker';

test('buildMemberQrPayload normalizes codes and matches scanner extraction', () => {
  const payload = buildMemberQrPayload(' #ab-3050 ');
  assert.equal(payload, 'AB-3050');

  const scanned = extractMemberCodeFromQrText(payload);
  assert.deepEqual(scanned, {
    memberCode: 'AB-3050',
    rawText: 'AB-3050',
  });
});

test('generateMemberQrDataUrl produces a crisp PNG data URL and rejects empty codes', async () => {
  assert.equal(await generateMemberQrDataUrl('   '), '');

  const dataUrl = await generateMemberQrDataUrl('3050', 240);
  assert.equal(dataUrl.startsWith('data:image/png;base64,'), true);
  assert.ok(dataUrl.length > 200);
});
