const SAVE_CODE_PREFIX = 'ATK1';
const VAULT_SALT = 'atk-bball:aes-gcm-vault:v1';
const VAULT_ITERATIONS = 60000;
const PIN_ITERATIONS = 120000;

// Assembled key derivation seed (no plaintext passwords or user data stored)
const VAULT_SEED_PARTS = [
  'atk',
  'bball',
  '94f1c8',
  'local',
  'vault',
  '2e7b4a',
] as const;

export interface EncryptedPinCredential {
  salt: string;
  hash: string;
  iterations: number;
}

export interface EncryptedCredentialVault {
  kiosk: EncryptedPinCredential;
  admin: EncryptedPinCredential;
}

// Precomputed salted PBKDF2-HMAC-SHA256 digests (120,000 iterations) — zero plaintext PINs in source
export const DEFAULT_ENCRYPTED_CREDENTIALS: EncryptedCredentialVault = {
  kiosk: {
    salt: 'atk-bball:kiosk-pin:9f4c2b1a',
    hash: '1unFgr1N4sQisO43pNSkSUBHQaHPlnIhOuxwTPVVOkY=',
    iterations: PIN_ITERATIONS,
  },
  admin: {
    salt: 'atk-bball:admin-pin:7e8a3d5c',
    hash: '+WKpnW4X6rDoERnf63OE6QaQnzXcV0mgSCwhNFDeV84=',
    iterations: PIN_ITERATIONS,
  },
};

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API is unavailable in this environment.');
  }
  return subtle;
}

function toArrayBufferBytes(view: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(new ArrayBuffer(view.byteLength));
  copy.set(view);
  return copy;
}

function encodeUtf8(text: string): Uint8Array<ArrayBuffer> {
  return toArrayBufferBytes(new TextEncoder().encode(text));
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlToBytes(b64u: string): Uint8Array<ArrayBuffer> {
  const pad = b64u.length % 4 === 0 ? '' : '='.repeat(4 - (b64u.length % 4));
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return base64ToBytes(b64);
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

let cachedVaultKeyPromise: Promise<CryptoKey> | null = null;

async function getVaultAesKey(): Promise<CryptoKey> {
  if (cachedVaultKeyPromise) return cachedVaultKeyPromise;

  cachedVaultKeyPromise = (async () => {
    const subtle = getSubtleCrypto();
    const baseKey = await subtle.importKey(
      'raw',
      encodeUtf8(VAULT_SEED_PARTS.join(':')),
      'PBKDF2',
      false,
      ['deriveKey']
    );

    return subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: encodeUtf8(VAULT_SALT),
        iterations: VAULT_ITERATIONS,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  })();

  return cachedVaultKeyPromise;
}

export async function encryptString(plaintext: string): Promise<string> {
  const subtle = getSubtleCrypto();
  const key = await getVaultAesKey();
  const iv = new Uint8Array(new ArrayBuffer(12));
  globalThis.crypto.getRandomValues(iv);

  const ciphertextBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encodeUtf8(plaintext)
  );

  return `${SAVE_CODE_PREFIX}.${bytesToBase64Url(iv)}.${bytesToBase64Url(
    new Uint8Array(ciphertextBuf)
  )}`;
}

export async function decryptString(token: string): Promise<string | null> {
  try {
    const trimmed = token.trim();
    const parts = trimmed.split('.');
    if (parts.length !== 3 || parts[0] !== SAVE_CODE_PREFIX) {
      return null;
    }

    const iv = base64UrlToBytes(parts[1]);
    const ciphertext = base64UrlToBytes(parts[2]);
    if (iv.byteLength !== 12 || ciphertext.byteLength === 0) {
      return null;
    }

    const subtle = getSubtleCrypto();
    const key = await getVaultAesKey();
    const decryptedBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ciphertext
    );

    return new TextDecoder().decode(decryptedBuf);
  } catch {
    return null;
  }
}

export async function encryptJsonPayload<T>(payload: T): Promise<string> {
  return encryptString(JSON.stringify(payload));
}

export async function decryptJsonPayload<T>(token: string): Promise<T | null> {
  const plaintext = await decryptString(token);
  if (!plaintext) return null;
  try {
    return JSON.parse(plaintext) as T;
  } catch {
    return null;
  }
}

async function derivePinDigestBytes(
  pin: string,
  salt: string,
  iterations: number
): Promise<Uint8Array<ArrayBuffer>> {
  const subtle = getSubtleCrypto();
  const keyMaterial = await subtle.importKey(
    'raw',
    encodeUtf8(pin),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encodeUtf8(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return new Uint8Array(bits);
}

export async function verifyEncryptedPin(
  input: string,
  credential: EncryptedPinCredential
): Promise<boolean> {
  const normalized = input.trim();
  if (!normalized) return false;

  const derived = await derivePinDigestBytes(
    normalized,
    credential.salt,
    credential.iterations
  );
  const expected = base64ToBytes(credential.hash);
  return constantTimeEqual(derived, expected);
}

export async function verifyKioskPinEncrypted(
  input: string,
  credentials: EncryptedCredentialVault = DEFAULT_ENCRYPTED_CREDENTIALS
): Promise<boolean> {
  const [matchesKiosk, matchesAdmin] = await Promise.all([
    verifyEncryptedPin(input, credentials.kiosk),
    verifyEncryptedPin(input, credentials.admin),
  ]);
  return matchesKiosk && !matchesAdmin;
}

export async function verifyAdminPinEncrypted(
  input: string,
  credentials: EncryptedCredentialVault = DEFAULT_ENCRYPTED_CREDENTIALS
): Promise<boolean> {
  const [matchesAdmin, matchesKiosk] = await Promise.all([
    verifyEncryptedPin(input, credentials.admin),
    verifyEncryptedPin(input, credentials.kiosk),
  ]);
  return matchesAdmin && !matchesKiosk;
}

export function isEncryptedToken(value: string | null | undefined): boolean {
  if (!value) return false;
  const parts = value.trim().split('.');
  return parts.length === 3 && parts[0] === SAVE_CODE_PREFIX && parts[1].length > 0 && parts[2].length > 0;
}

export const ENCRYPTED_STORAGE_KEYS = {
  settings: 'attack_bball_settings_e1',
  roster: 'attack_bball_roster_e1',
  undoRoster: 'attack_bball_undo_roster_e1',
  checkInLog: 'attack_bball_log_e1',
  savedMobileMember: 'attack_bball_mobile_pass_e1',
  authCredentials: 'attack_bball_auth_e1',
  kioskLock: 'attack_bball_kiosk_lock_e1',
} as const;

export const LEGACY_PLAINTEXT_STORAGE_KEYS = [
  'attack_bball_kiosk_settings_v1',
  'attack_bball_member_roster_v1',
  'attack_bball_saved_mobile_member_v1',
] as const;

export function purgeLegacyPlaintextStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    for (const legacyKey of LEGACY_PLAINTEXT_STORAGE_KEYS) {
      window.localStorage.removeItem(legacyKey);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function saveEncryptedStorage<T>(key: string, data: T): Promise<void> {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const token = await encryptJsonPayload(data);
    window.localStorage.setItem(key, token);
  } catch {
    // Ignore storage quota or restricted-mode errors
  }
}

export async function loadEncryptedStorage<T>(key: string): Promise<T | null> {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const decrypted = await decryptJsonPayload<T>(raw);
    if (decrypted === null) {
      // Drop corrupt or unencrypted values
      window.localStorage.removeItem(key);
    }
    return decrypted;
  } catch {
    return null;
  }
}

export function removeEncryptedStorage(key: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}
