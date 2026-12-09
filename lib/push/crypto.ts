/**
 * Web Push şifreleme ve VAPID — yalnızca `node:crypto` (ek bağımlılık yok).
 *
 * - RFC 8291 (Message Encryption for Web Push): ECDH P-256 + HKDF-SHA-256, içerik kodlaması `aes128gcm`
 *   (RFC 8188); kayıt boyutu 4096, tek kayıt (son kayıt ayıracı 0x02).
 * - RFC 8292 (VAPID): ES256 imzalı JWT (`aud` = uç noktanın kökeni, `exp` ≤ 24 saat, `sub` = mailto: ya da https:),
 *   `Authorization: vapid t=<jwt>, k=<genel anahtar>` başlığı.
 *
 * Saf fonksiyonlar: test için geçici anahtar ve tuz dışarıdan verilebilir (RFC 8291 Ek A test vektörü).
 */
import { createECDH, createHmac, createPrivateKey, createPublicKey, createCipheriv, randomBytes, sign, type KeyObject } from "node:crypto";

/** Tek kaydın boyutu (RFC 8188 `rs`). Yük + ayıraç + 16 baytlık etiket bunu aşamaz. */
export const RECORD_SIZE = 4096;
/** aes128gcm başlığı: tuz (16) + rs (4) + idlen (1) + keyid (65) */
export const HEADER_SIZE = 16 + 4 + 1 + 65;
/** Tek kayıtta şifrelenebilecek en büyük açık metin: rs − etiket (16) − ayıraç (1) */
export const MAX_PLAINTEXT = RECORD_SIZE - 16 - 1;

export function b64urlEncode(buf: Uint8Array): string {
  return Buffer.from(buf).toString("base64url");
}

/** base64url (dolgusuz ya da dolgulu, standart base64 de kabul edilir) → bayt dizisi. */
export function b64urlDecode(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, ""), "base64");
}

function hmac(key: Uint8Array, data: Uint8Array): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

/** HKDF (RFC 5869) — tek blok yeterli (L ≤ 32). */
function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Buffer {
  const prk = hmac(salt, ikm);
  return hmac(prk, Buffer.concat([info, Buffer.from([1])])).subarray(0, length);
}

/** Sıkıştırılmamış P-256 genel anahtarı mı (0x04 || X || Y, 65 bayt)? */
export function isUncompressedP256(key: Uint8Array): boolean {
  return key.length === 65 && key[0] === 0x04;
}

export interface EncryptOptions {
  /** Test için: uygulama sunucusunun geçici özel anahtarı (32 bayt). Verilmezse her mesajda yenisi üretilir. */
  asPrivateKey?: Uint8Array;
  /** Test için: 16 baytlık tuz. Verilmezse rastgele. */
  salt?: Uint8Array;
  /** Açık metnin sonuna eklenecek sıfır dolgusu (bayt); uzunluğu gizlemek için. */
  padding?: number;
}

export interface EncryptedPayload {
  /** İstek gövdesi: aes128gcm başlığı + şifreli kayıt */
  body: Buffer;
  salt: Buffer;
  asPublicKey: Buffer;
}

/**
 * RFC 8291 §3–4: yükü tarayıcının anahtarlarıyla şifreler.
 * @param uaPublic tarayıcının `p256dh` anahtarı (65 bayt)
 * @param authSecret tarayıcının `auth` sırrı (16 bayt)
 */
export function encryptPayload(plaintext: Uint8Array, uaPublic: Uint8Array, authSecret: Uint8Array, opts: EncryptOptions = {}): EncryptedPayload {
  if (!isUncompressedP256(uaPublic)) throw new Error("Geçersiz p256dh anahtarı (65 baytlık P-256 bekleniyor).");
  if (authSecret.length !== 16) throw new Error("Geçersiz auth sırrı (16 bayt bekleniyor).");
  const padding = Math.max(0, Math.floor(opts.padding ?? 0));
  if (plaintext.length + padding > MAX_PLAINTEXT) throw new Error("Bildirim yükü tek kayda sığmıyor.");

  const ecdh = createECDH("prime256v1");
  if (opts.asPrivateKey) ecdh.setPrivateKey(Buffer.from(opts.asPrivateKey));
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(); // sıkıştırılmamış, 65 bayt
  const salt = Buffer.from(opts.salt ?? randomBytes(16));
  if (salt.length !== 16) throw new Error("Tuz 16 bayt olmalı.");

  const ecdhSecret = ecdh.computeSecret(Buffer.from(uaPublic));
  // key_info = "WebPush: info" || 0x00 || ua_public || as_public
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0", "latin1"), Buffer.from(uaPublic), asPublic]);
  const ikm = hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0", "latin1"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0", "latin1"), 12);

  // Tek (ve son) kayıt: açık metin || 0x02 || sıfır dolgu
  const record = Buffer.concat([Buffer.from(plaintext), Buffer.from([2]), Buffer.alloc(padding)]);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([cipher.update(record), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(HEADER_SIZE);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(asPublic.length, 20);
  asPublic.copy(header, 21);
  return { body: Buffer.concat([header, encrypted]), salt, asPublicKey: asPublic };
}

/* ------------------------------------------------------------------ */
/* VAPID (RFC 8292)                                                    */
/* ------------------------------------------------------------------ */

export interface VapidKeys {
  /** Sıkıştırılmamış P-256 genel anahtarı, base64url (87 karakter) */
  publicKey: string;
  /** Özel anahtar (d), base64url (43 karakter) */
  privateKey: string;
}

/** Yeni VAPID anahtar çifti (`pnpm vapid`). */
export function generateVapidKeys(): VapidKeys {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const priv = ecdh.getPrivateKey();
  // getPrivateKey baştaki sıfırları atabilir: 32 bayta tamamla
  const d = Buffer.concat([Buffer.alloc(32 - priv.length), priv]);
  return { publicKey: b64urlEncode(ecdh.getPublicKey()), privateKey: b64urlEncode(d) };
}

/** Anahtar çifti geçerli ve birbiriyle uyumlu mu? (Değerler hiçbir yere yazılmaz.) */
export function validateVapidKeys(keys: VapidKeys): boolean {
  try {
    const pub = b64urlDecode(keys.publicKey);
    const d = b64urlDecode(keys.privateKey);
    if (!isUncompressedP256(pub) || d.length !== 32) return false;
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(d);
    return ecdh.getPublicKey().equals(pub);
  } catch {
    return false;
  }
}

/** base64url anahtar çiftinden imzalama anahtarı (JWK üzerinden). */
export function vapidPrivateKeyObject(keys: VapidKeys): KeyObject {
  const pub = b64urlDecode(keys.publicKey);
  if (!isUncompressedP256(pub)) throw new Error("Geçersiz VAPID genel anahtarı.");
  return createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d: keys.privateKey.replace(/=+$/, ""),
      x: b64urlEncode(pub.subarray(1, 33)),
      y: b64urlEncode(pub.subarray(33, 65)),
    },
    format: "jwk",
  });
}

export function vapidPublicKeyObject(publicKey: string): KeyObject {
  const pub = b64urlDecode(publicKey);
  return createPublicKey({
    key: { kty: "EC", crv: "P-256", x: b64urlEncode(pub.subarray(1, 33)), y: b64urlEncode(pub.subarray(33, 65)) },
    format: "jwk",
  });
}

/** JWT'nin en uzun geçerlilik süresi (RFC 8292 §2: en çok 24 saat). */
export const VAPID_JWT_TTL_SECONDS = 12 * 3600;

/** Uç noktanın kökeni (`aud`): "https://fcm.googleapis.com" */
export function audienceOf(endpoint: string): string {
  const u = new URL(endpoint);
  return `${u.protocol}//${u.host}`;
}

/** ES256 imzalı VAPID JWT (`header.claims.signature`, imza r||s 64 bayt). */
export function vapidJwt(endpoint: string, subject: string, keys: VapidKeys, now = new Date(), ttlSeconds = VAPID_JWT_TTL_SECONDS): string {
  const header = b64urlEncode(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64urlEncode(
    Buffer.from(JSON.stringify({ aud: audienceOf(endpoint), exp: Math.floor(now.getTime() / 1000) + Math.min(ttlSeconds, 24 * 3600), sub: subject })),
  );
  const input = `${header}.${claims}`;
  const signature = sign("sha256", Buffer.from(input), { key: vapidPrivateKeyObject(keys), dsaEncoding: "ieee-p1363" });
  return `${input}.${b64urlEncode(signature)}`;
}

/** `Authorization` başlığı (RFC 8292 §3). */
export function vapidAuthorization(endpoint: string, subject: string, keys: VapidKeys, now = new Date()): string {
  return `vapid t=${vapidJwt(endpoint, subject, keys, now)}, k=${keys.publicKey.replace(/=+$/, "")}`;
}
