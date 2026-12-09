/**
 * Web Push şifrelemesi (RFC 8291 Ek A test vektörü) ve VAPID JWT (RFC 8292) biçimi.
 */
import { createDecipheriv, createECDH, createHmac, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  audienceOf,
  b64urlDecode,
  b64urlEncode,
  encryptPayload,
  generateVapidKeys,
  HEADER_SIZE,
  MAX_PLAINTEXT,
  RECORD_SIZE,
  validateVapidKeys,
  vapidAuthorization,
  vapidJwt,
  vapidPublicKeyObject,
} from "@/lib/push/crypto";

/** RFC 8291 Ek A */
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  uaPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  authSecret: "BTBZMqHH6r4Tts7J_aSIgg",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_" +
    "yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

/** Tarayıcı tarafı: RFC 8291'e göre çözme (testin bağımsız doğrulaması). */
function decrypt(body: Buffer, uaPrivate: Buffer, uaPublic: Buffer, authSecret: Buffer): Buffer {
  const salt = body.subarray(0, 16);
  const rs = body.readUInt32BE(16);
  const idlen = body.readUInt8(20);
  const asPublic = body.subarray(21, 21 + idlen);
  const ciphertext = body.subarray(21 + idlen);
  expect(rs).toBe(4096);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(uaPrivate);
  const secret = ecdh.computeSecret(asPublic);
  const h = (k: Buffer, d: Buffer) => createHmac("sha256", k).update(d).digest();
  const ikm = h(h(authSecret, secret), Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic, Buffer.from([1])]));
  const prk = h(salt, ikm);
  const cek = h(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
  const nonce = h(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const out = Buffer.concat([d.update(ciphertext.subarray(0, ciphertext.length - 16)), d.final()]);
  // Sondaki sıfır dolguyu ve ayıracı (0x02) at
  let end = out.length - 1;
  while (end >= 0 && out[end] === 0) end--;
  expect(out[end]).toBe(2);
  return out.subarray(0, end);
}

describe("encryptPayload (RFC 8291)", () => {
  it("Ek A test vektörünü bayt bayt üretir", () => {
    const res = encryptPayload(Buffer.from(RFC.plaintext), b64urlDecode(RFC.uaPublic), b64urlDecode(RFC.authSecret), {
      asPrivateKey: b64urlDecode(RFC.asPrivate),
      salt: b64urlDecode(RFC.salt),
    });
    expect(b64urlEncode(res.asPublicKey)).toBe(RFC.asPublic);
    expect(b64urlEncode(res.body)).toBe(RFC.body);
  });

  it("başlık: tuz, rs = 4096, idlen = 65, keyid = geçici genel anahtar", () => {
    const res = encryptPayload(Buffer.from("merhaba"), b64urlDecode(RFC.uaPublic), b64urlDecode(RFC.authSecret));
    expect(res.body.subarray(0, 16).equals(res.salt)).toBe(true);
    expect(res.body.readUInt32BE(16)).toBe(RECORD_SIZE);
    expect(res.body.readUInt8(20)).toBe(65);
    expect(res.body.subarray(21, HEADER_SIZE).equals(res.asPublicKey)).toBe(true);
    // açık metin + ayıraç + etiket
    expect(res.body.length).toBe(HEADER_SIZE + 7 + 1 + 16);
  });

  it("tarayıcı anahtarıyla çözülür; her mesajda yeni tuz ve geçici anahtar", () => {
    const ua = createECDH("prime256v1");
    ua.generateKeys();
    const auth = Buffer.from("0123456789abcdef");
    const text = JSON.stringify({ title: "Kiler: don uyarısı", body: "Balkondaki su bidonlarını içeri alın — 3 °C altı" });
    const a = encryptPayload(Buffer.from(text), ua.getPublicKey(), auth, { padding: 10 });
    const b = encryptPayload(Buffer.from(text), ua.getPublicKey(), auth);
    expect(decrypt(a.body, ua.getPrivateKey(), ua.getPublicKey(), auth).toString()).toBe(text);
    expect(decrypt(b.body, ua.getPrivateKey(), ua.getPublicKey(), auth).toString()).toBe(text);
    expect(a.salt.equals(b.salt)).toBe(false);
    expect(a.asPublicKey.equals(b.asPublicKey)).toBe(false);
  });

  it("geçersiz anahtar ve tek kayda sığmayan yük reddedilir", () => {
    const auth = b64urlDecode(RFC.authSecret);
    expect(() => encryptPayload(Buffer.from("x"), Buffer.alloc(33, 2), auth)).toThrow();
    expect(() => encryptPayload(Buffer.from("x"), b64urlDecode(RFC.uaPublic), Buffer.alloc(8))).toThrow();
    expect(() => encryptPayload(Buffer.alloc(MAX_PLAINTEXT + 1), b64urlDecode(RFC.uaPublic), auth)).toThrow(/sığmıyor/);
    expect(() => encryptPayload(Buffer.alloc(MAX_PLAINTEXT), b64urlDecode(RFC.uaPublic), auth)).not.toThrow();
  });
});

describe("VAPID (RFC 8292)", () => {
  const keys = generateVapidKeys();
  const endpoint = "https://fcm.googleapis.com/fcm/send/abc123:def";
  const now = new Date("2026-12-09T09:00:00Z");

  it("üretilen anahtar çifti geçerli; uyumsuz çift reddedilir", () => {
    expect(b64urlDecode(keys.publicKey)).toHaveLength(65);
    expect(b64urlDecode(keys.privateKey)).toHaveLength(32);
    expect(validateVapidKeys(keys)).toBe(true);
    expect(validateVapidKeys({ publicKey: generateVapidKeys().publicKey, privateKey: keys.privateKey })).toBe(false);
    expect(validateVapidKeys({ publicKey: "kısa", privateKey: keys.privateKey })).toBe(false);
  });

  it("JWT: ES256 başlığı, aud = uç noktanın kökeni, exp ≤ 24 saat, sub; imza genel anahtarla doğrulanır", () => {
    const jwt = vapidJwt(endpoint, "mailto:yonetici@example.com", keys, now);
    const [h, c, s] = jwt.split(".");
    expect(JSON.parse(b64urlDecode(h).toString())).toEqual({ typ: "JWT", alg: "ES256" });
    const claims = JSON.parse(b64urlDecode(c).toString());
    expect(claims.aud).toBe("https://fcm.googleapis.com");
    expect(claims.sub).toBe("mailto:yonetici@example.com");
    const nowSec = Math.floor(now.getTime() / 1000);
    expect(claims.exp).toBeGreaterThan(nowSec);
    expect(claims.exp - nowSec).toBeLessThanOrEqual(24 * 3600);
    const sig = b64urlDecode(s);
    expect(sig).toHaveLength(64);
    expect(verify("sha256", Buffer.from(`${h}.${c}`), { key: vapidPublicKeyObject(keys.publicKey), dsaEncoding: "ieee-p1363" }, sig)).toBe(true);
    expect(verify("sha256", Buffer.from(`${h}.${c}x`), { key: vapidPublicKeyObject(keys.publicKey), dsaEncoding: "ieee-p1363" }, sig)).toBe(false);
  });

  it("Authorization başlığı: vapid t=<jwt>, k=<genel anahtar>", () => {
    const header = vapidAuthorization(endpoint, "https://kiler.example.com", keys, now);
    expect(header).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/);
    expect(header.endsWith(`k=${keys.publicKey}`)).toBe(true);
    expect(audienceOf("https://web.push.apple.com/QGuQyavXutnMH?x=1")).toBe("https://web.push.apple.com");
  });
});
