import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MEMBER_ROSTER,
  DEFAULT_SETTINGS,
  DEMO_QR_PASSES,
  INITIAL_CHECKIN_LOG,
  applyFormattedRoster,
  buildCheckInLogCsv,
  clampAutoResetSeconds,
  createCheckInEntry,
  createEncryptedSaveCode,
  extractMemberCodeFromQrText,
  findRosterMemberByCode,
  formatMemberName,
  mergeImportedMembers,
  parseEncryptedSaveCode,
  parseMemberTextList,
  resolveMemberName,
  sanitizeMemberCode,
  shouldSavePersonalQuickSignIn,
  sortRosterByCode,
  validateMemberCode,
  verifyAdminPin,
  verifyKioskPin,
  verifyRosterCheckIn,
} from './checkinLogic';
import {
  decryptJsonPayload,
  encryptJsonPayload,
  isEncryptedToken,
} from './cryptoVault';

test('default roster, demo passes, and check-in log start completely empty', () => {
  assert.equal(DEFAULT_MEMBER_ROSTER.length, 0);
  assert.equal(DEMO_QR_PASSES.length, 0);
  assert.equal(INITIAL_CHECKIN_LOG.length, 0);
});

test('verifyKioskPin accepts only 20142 via encrypted PBKDF2 hash and rejects 20895', async () => {
  assert.equal(await verifyKioskPin('20142'), true);
  assert.equal(await verifyKioskPin(' 20142 '), true);
  assert.equal(await verifyKioskPin('20895'), false);
  assert.equal(await verifyKioskPin('00000'), false);
  assert.equal(await verifyKioskPin(''), false);
});

test('verifyAdminPin accepts only 20895 via encrypted PBKDF2 hash and rejects 20142', async () => {
  assert.equal(await verifyAdminPin('20895'), true);
  assert.equal(await verifyAdminPin(' 20895 '), true);
  assert.equal(await verifyAdminPin('20142'), false);
  assert.equal(await verifyAdminPin('12345'), false);
  assert.equal(await verifyAdminPin(''), false);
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

test('createCheckInEntry resolves imported roster members and falls back cleanly', () => {
  const roster = [{ id: 'mem-1042', name: 'Jordan Bell', code: '1042' }];
  const known = createCheckInEntry({
    memberCode: '1042',
    method: 'qr',
    mode: 'kiosk',
    roster,
    now: new Date('2026-12-10T15:30:00'),
  });
  assert.equal(known.memberCode, '1042');
  assert.equal(known.memberName, 'Jordan Bell');
  assert.equal(known.method, 'qr');
  assert.equal(known.mode, 'kiosk');

  const custom = createCheckInEntry({
    memberCode: '9981',
    method: 'keypad',
    mode: 'mobile',
    roster,
    now: new Date('2026-12-10T15:31:00'),
  });
  assert.equal(custom.memberCode, '9981');
  assert.equal(custom.memberName, 'Member #9981');
});

test('shouldSavePersonalQuickSignIn only saves on mobile mode, never on kiosk mode', () => {
  assert.equal(shouldSavePersonalQuickSignIn('mobile'), true);
  assert.equal(shouldSavePersonalQuickSignIn('kiosk'), false);
});

test('sortRosterByCode orders members ascending by numeric-aware code', () => {
  const sorted = sortRosterByCode([
    { id: '3', name: 'Chris Paulson', code: '3050' },
    { id: '1', name: 'Alex Rivera', code: '1020' },
    { id: '2', name: 'Jordan Bell', code: '204' },
  ]);
  assert.deepEqual(
    sorted.map((m) => m.code),
    ['204', '1020', '3050']
  );
});

test('mergeImportedMembers preserves explicit codes, orders by code, assigns unique codes, and deduplicates', () => {
  const initial = [{ id: 'mem-2000', name: 'Sam Taylor', code: '2000' }];
  const result = mergeImportedMembers(initial, [
    { name: 'Jordan Bell' },
    { name: 'Chris Paulson', code: '7741' },
    { name: 'Sam Taylor' }, // duplicate of existing roster member
    { name: 'Alex Rivera', code: '2000' }, // collides with existing 2000 -> gets new unique code
    { name: 'Maya Lin', code: '1015' },
  ]);

  assert.equal(result.addedMembers.length, 4);
  assert.equal(result.skippedCount, 1);

  assert.equal(result.nextRoster[0]?.code, '1015');
  assert.equal(result.nextRoster[0]?.name, 'Maya Lin');

  const chris = result.nextRoster.find((m) => m.name === 'Chris Paulson');
  assert.equal(chris?.code, '7741');

  const alex = result.nextRoster.find((m) => m.name === 'Alex Rivera');
  assert.ok(alex && alex.code !== '2000');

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

test('parseMemberTextList cleans OCR table rows, tabs, pipes, and screenshot noise', () => {
  const parsed = parseMemberTextList(
    '9:41 AM\nMember Name | Member Code\nAlex Rivera | 1020\n2040\tChris Paulson\nJordan Bell\nAttack Basketball'
  );
  assert.deepEqual(parsed, [
    { name: 'Alex Rivera', code: '1020' },
    { code: '2040', name: 'Chris Paulson' },
    { name: 'Jordan Bell' },
  ]);
});

test('encryptJsonPayload and decryptJsonPayload encrypt with AES-GCM and reject tampering', async () => {
  const secretPayload = { name: 'Jordan Bell', code: '3050' };
  const token = await encryptJsonPayload(secretPayload);

  assert.equal(isEncryptedToken(token), true);
  assert.equal(token.includes('Jordan Bell'), false);
  assert.equal(token.includes('3050'), false);

  const restored = await decryptJsonPayload<typeof secretPayload>(token);
  assert.deepEqual(restored, secretPayload);

  // Tampering must fail authentication
  const tampered = `${token.slice(0, -4)}AAAA`;
  assert.equal(await decryptJsonPayload(tampered), null);
  assert.equal(await decryptJsonPayload('{"plain":"json"}'), null);
});

test('createEncryptedSaveCode and parseEncryptedSaveCode roundtrip code-ordered data without plaintext', async () => {
  const roster = [
    { id: 'mem-3050', name: 'Jordan Bell', code: '3050' },
    { id: 'mem-1020', name: 'Alex Rivera', code: '1020' },
  ];
  const checkInLog = [
    {
      id: 'chk-1',
      memberCode: '1020',
      memberName: 'Alex Rivera',
      method: 'keypad' as const,
      mode: 'mobile' as const,
      timestamp: '4:35 PM',
    },
  ];

  const saveCode = await createEncryptedSaveCode({
    roster,
    checkInLog,
    settings: { ...DEFAULT_SETTINGS, autoResetSeconds: 5 },
  });

  assert.equal(saveCode.startsWith('ATK1.'), true);
  assert.equal(saveCode.includes('Jordan Bell'), false);
  assert.equal(saveCode.includes('1020'), false);

  const restored = await parseEncryptedSaveCode(saveCode);
  assert.ok(restored);
  assert.deepEqual(
    restored.roster.map((m) => m.code),
    ['1020', '3050']
  );
  assert.equal(restored.checkInLog.length, 1);
  assert.equal(restored.settings.autoResetSeconds, 5);

  assert.equal(await parseEncryptedSaveCode('ATK1.invalid.code'), null);
});

test('formatMemberName normalizes casing, spacing, particles, Mc/O\' prefixes, and suffixes', () => {
  assert.equal(formatMemberName('  jordan   BELL '), 'Jordan Bell');
  assert.equal(formatMemberName("liam o'connor"), "Liam O'Connor");
  assert.equal(formatMemberName('maya mcdonald jr'), 'Maya McDonald Jr.');
  assert.equal(formatMemberName('carlos de la cruz iii'), 'Carlos de la Cruz III');
  assert.equal(formatMemberName('jean-luc picard'), 'Jean-Luc Picard');
  assert.equal(formatMemberName('   '), '');
});

test('applyFormattedRoster updates member names while preserving IDs/codes and sorting ascending by code', () => {
  const existing = [
    { id: 'mem-3050', name: '  jordan   BELL ', code: '3050' },
    { id: 'mem-1020', name: 'alex rivera', code: '1020' },
    { id: 'mem-2040', name: 'CHRIS PAULSON JR', code: '2040' },
  ];

  const formatted = applyFormattedRoster(existing, [
    { id: 'mem-3050', name: 'Jordan Bell', code: '3050' },
    { id: 'mem-1020', name: 'Alex Rivera', code: '1020' },
  ]);

  assert.deepEqual(
    formatted.map((m) => ({ id: m.id, name: m.name, code: m.code })),
    [
      { id: 'mem-1020', name: 'Alex Rivera', code: '1020' },
      { id: 'mem-2040', name: 'Chris Paulson Jr.', code: '2040' },
      { id: 'mem-3050', name: 'Jordan Bell', code: '3050' },
    ]
  );
});

test('verifyRosterCheckIn rejects empty rosters and unregistered codes, and accepts registered members', () => {
  const emptyResult = verifyRosterCheckIn('1042', []);
  assert.equal(emptyResult.valid, false);
  assert.match(emptyResult.error, /No members have been added/i);

  const roster = [
    { id: 'mem-1042', name: 'Jordan Bell', code: '1042' },
    { id: 'mem-ab88', name: 'Alex Rivera', code: 'AB-88' },
  ];

  const missingResult = verifyRosterCheckIn('9999', roster);
  assert.equal(missingResult.valid, false);
  assert.match(missingResult.error, /not on the roster/i);

  const shortResult = verifyRosterCheckIn('12', roster);
  assert.equal(shortResult.valid, false);

  const validNumeric = verifyRosterCheckIn(' #1042 ', roster);
  assert.equal(validNumeric.valid, true);
  if (validNumeric.valid) {
    assert.equal(validNumeric.member.name, 'Jordan Bell');
    assert.equal(validNumeric.member.code, '1042');
  }

  const validAlpha = findRosterMemberByCode('ab-88', roster);
  assert.equal(validAlpha?.name, 'Alex Rivera');
});

test('buildCheckInLogCsv formats spreadsheet rows cleanly and neutralizes formula prefixes', () => {
  const csv = buildCheckInLogCsv([
    {
      id: 'chk-1',
      memberCode: '1042',
      memberName: 'Bell, Jordan',
      method: 'qr',
      mode: 'kiosk',
      timestamp: '5:12 PM',
    },
    {
      id: 'chk-2',
      memberCode: '2050',
      memberName: '=SUM(A1:A2)',
      method: 'keypad',
      mode: 'mobile',
      timestamp: '5:15 PM',
    },
  ]);

  assert.equal(csv.startsWith('\uFEFF'), true);
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[0], 'Member Name,Member Code,Method,Mode,Time');
  assert.equal(lines[1], '"Bell, Jordan",1042,QR Scan,Kiosk,5:12 PM');
  assert.equal(lines[2], "'=SUM(A1:A2),2050,Keypad,Mobile,5:15 PM");
});


