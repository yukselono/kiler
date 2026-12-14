/** Web Push testleri: tarayıcı tarafı (anahtar çifti, gövde çözme) ve sahte push hizmeti. */
import { createDecipheriv, createECDH, createHmac, randomBytes } from "node:crypto";
import { vi } from "vitest";
import { b64urlEncode } from "@/lib/push/crypto";

/** Tarayıcı tarafı: anahtar çifti + auth sırrı; gelen gövdeyi çözer. */
export function makeDevice(n = 1) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/cihaz-${n}-${randomBytes(4).toString("hex")}`,
    keys: { p256dh: b64urlEncode(ecdh.getPublicKey()), auth: b64urlEncode(auth) },
    decrypt(body: Uint8Array) {
      const buf = Buffer.from(body);
      const salt = buf.subarray(0, 16);
      const asPublic = buf.subarray(21, 86);
      const ct = buf.subarray(86);
      const h = (k: Buffer, d: Buffer) => createHmac("sha256", k).update(d).digest();
      const secret = ecdh.computeSecret(asPublic);
      const ikm = h(h(auth, secret), Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), asPublic, Buffer.from([1])]));
      const prk = h(salt, ikm);
      const d = createDecipheriv("aes-128-gcm", h(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16), h(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12));
      d.setAuthTag(ct.subarray(ct.length - 16));
      const out = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
      return JSON.parse(out.subarray(0, out.lastIndexOf(2)).toString()) as Record<string, string>;
    },
  };
}

export type Call = { url: string; init: RequestInit };
export function fakeFetch(status: number | ((url: string) => number)) {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, init: init ?? {} });
    return new Response(null, { status: typeof status === "function" ? status(u) : status });
  });
  return { fetchImpl: fn as unknown as typeof fetch, calls };
}

