import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const SALT_BYTES = 16;
const HASH_BYTES = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password) {
  if (typeof password !== 'string') throw new TypeError('password must be a string');
  const salt = randomBytes(SALT_BYTES);
  const derivedKey = await scrypt(password, salt, HASH_BYTES, SCRYPT_OPTIONS);
  return [
    'scrypt',
    String(SCRYPT_OPTIONS.N),
    String(SCRYPT_OPTIONS.r),
    String(SCRYPT_OPTIONS.p),
    salt.toString('base64url'),
    derivedKey.toString('base64url'),
  ].join('$');
}

function decodeBase64Url(value, expectedBytes) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return undefined;
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.length !== expectedBytes || decoded.toString('base64url') !== value) {
    return undefined;
  }
  return decoded;
}

export async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const [algorithm, n, r, p, saltValue, hashValue, extra] = storedHash.split('$');
  if (
    algorithm !== 'scrypt' ||
    n !== String(SCRYPT_OPTIONS.N) ||
    r !== String(SCRYPT_OPTIONS.r) ||
    p !== String(SCRYPT_OPTIONS.p) ||
    extra !== undefined
  ) return false;

  const salt = decodeBase64Url(saltValue ?? '', SALT_BYTES);
  const expected = decodeBase64Url(hashValue ?? '', HASH_BYTES);
  if (!salt || !expected) return false;

  const actual = await scrypt(password, salt, HASH_BYTES, SCRYPT_OPTIONS);
  return timingSafeEqual(actual, expected);
}
