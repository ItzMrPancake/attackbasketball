import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_SETTINGS_PIN,
  DEFAULT_MEMBER_ROSTER,
  KIOSK_LAUNCHER_PIN,
  clampAutoResetSeconds,
  createCheckInEntry,
  extractMemberCodeFromQrText,
  mergeImportedMembers,
  parseMemberTextList,
  resolveMemberName,
  sanitizeMemberCode,
  shouldSavePersonalQuickSignIn,
  validateMemberCode,
  verifyAdminPin,
  verifyKioskPin,
} from './checkinLogic';

test('PIN constants are distinct 5-digit codes', () => {
  assert.equal(KIOSK_LAUNCHER_PIN, '20142');
  assert.equal(ADMIN_SETTINGS_PIN, '20895');
  assert.notEqual(KIOSK_LAUNCHER_PIN, ADMIN_SETTINGS_PIN);
});

test('verifyKioskPin accepts only 20142 and rejects 20895', () => {
  assert.equal(verifyKioskPin('20142'), true);
  assert.equal(verifyKioskPin(' 20142 '), true);
  assert.equal(verifyKioskPin('20895'), false);
  assert.equal(verifyKioskPin('00000'), false);
  assert.equal(verifyKioskPin(''), false);
});

test('verifyAdminPin accepts only 20895 and rejects 20142', () => {
  assert.equal(verifyAdminPin('20895'), true);
  assert.equal(verifyAdminPin(' 20895 '), true);
  assert.equal(verifyAdminPin('20142'), false);
  assert.equal(verifyAdminPin('12345'), false);
  assert.equal(verifyAdminPin(''), false);
});

test('validateMemberCode rejects empty or short codes and accepts valid ones', () => {
  assert.equal(validateMemberCode('').valid, false);
  assert.equal(validateMemberCode('  ').valid, false);
  assert.equal(validateMemberCode('12').valid, false);
  const res = validateMemberCode('ab-4082');
  assert.equal(res.valid, true);
  assert.equal(res.code, 'AB-4082');
});

test('sanitizeMemberCode strips invalid characters and caps length', () => {
  assert.equal(sanitizeMemberCode(' #4082! '), '4082');
  assert.equal(sanitizeMemberCode('123456789012345'), '123456789012');
});

test('clampAutoResetSeconds bounds values between 1 and 15', () => {
  assert.equal(clampAutoResetSeconds(3), 3);
  assert.equal(clampAutoResetSeconds(0), 1);
  assert.equal(clampAutoResetSeconds(99), 15);
  assert.equal(clampAutoResetSeconds(Number.NaN), 3);
});

test('createCheckInEntry resolves roster members and falls back cleanly', () => {
  const known = createCheckInEntry({
    memberCode: '1042',
    method: 'qr',
    mode: 'kiosk',
    now: new Date('2026-12-10T15:30:00'),
  });
  assert.equal(known.memberCode, '1042');
  assert.equal(known.memberName, 'Marcus Vance');
  assert.equal(known.method, 'qr');
  assert.equal(known.mode, 'kiosk');

  const custom = createCheckInEntry({
    memberCode: '9981',
    method: 'keypad',
    mode: 'mobile',
    now: new Date('2026-12-10T15:31:00'),
  });
  assert.equal(custom.memberCode, '9981');
  assert.equal(custom.memberName, 'Member #9981');
});

test('shouldSavePersonalQuickSignIn only saves on mobile mode, never on kiosk mode', () => {
  assert.equal(shouldSavePersonalQuickSignIn('mobile'), true);
  assert.equal(shouldSavePersonalQuickSignIn('kiosk'), false);
});

test('mergeImportedMembers preserves explicit codes, assigns unique codes to name-only entries, and deduplicates', () => {
  const result = mergeImportedMembers(DEFAULT_MEMBER_ROSTER, [
    { name: 'Jordan Bell' },
    { name: 'Chris Paulson', code: '7741' },
    { name: 'Marcus Vance' }, // duplicate of existing roster member
    { name: 'Alex Rivera', code: '1042' }, // collides with existing 1042 -> gets new unique code
  ]);

  assert.equal(result.addedMembers.length, 3);
  assert.equal(result.skippedCount, 1);

  const chris = result.nextRoster.find((m) => m.name === 'Chris Paulson');
  assert.equal(chris?.code, '7741');

  const jordan = result.nextRoster.find((m) => m.name === 'Jordan Bell');
  assert.ok(jordan && jordan.code.length >= 4);

  const alex = result.nextRoster.find((m) => m.name === 'Alex Rivera');
  assert.ok(alex && alex.code !== '1042');

  const allCodes = result.nextRoster.map((m) => m.code);
  assert.equal(new Set(allCodes).size, allCodes.length);

  assert.equal(resolveMemberName('7741', result.nextRoster), 'Chris Paulson');
});

test('extractMemberCodeFromQrText parses plain, prefixed, JSON, and URL QR payloads', () => {
  assert.deepEqual(extractMemberCodeFromQrText('1042'), {
    memberCode: '1042',
    rawText: '1042',
  });
  assert.deepEqual(extractMemberCodeFromQrText('PASS #2189'), {
    memberCode: '2189',
    rawText: 'PASS #2189',
  });
  assert.deepEqual(extractMemberCodeFromQrText('{"memberId":"3054"}'), {
    memberCode: '3054',
    rawText: '{"memberId":"3054"}',
  });
  assert.deepEqual(extractMemberCodeFromQrText('https://attackbball.com/checkin?code=4410'), {
    memberCode: '4410',
    rawText: 'https://attackbball.com/checkin?code=4410',
  });
  assert.equal(extractMemberCodeFromQrText('   '), null);
});

test('parseMemberTextList parses comma, newline, numbered, and code-paired text lists', () => {
  const parsed = parseMemberTextList(
    'Roster: Jordan Bell, 2. Chris Paulson - 7741\n#8812 Alex Rivera\n- Maya Lin (#5190)'
  );
  assert.deepEqual(parsed, [
    { name: 'Jordan Bell' },
    { name: 'Chris Paulson', code: '7741' },
    { code: '8812', name: 'Alex Rivera' },
    { name: 'Maya Lin', code: '5190' },
  ]);
});
