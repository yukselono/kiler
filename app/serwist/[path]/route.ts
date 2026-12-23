import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createSerwistRoute } from "@serwist/turbopack";
import { cacheLife } from "next/cache";

// Çevrimdışı sayfanın sürümü: kaynağı değişince önbellek yenilenir (deterministik, derlemeler arasında sabit).
// Kaynak dosyanın bulunmadığı bir çalışma ortamında da modül çökmesin.
function offlineRevision() {
  try {
    return createHash("sha256")
      .update(readFileSync(path.join(process.cwd(), "app", "cevrimdisi", "page.tsx")))
      .digest("hex")
      .slice(0, 16);
  } catch {
    return process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 16) ?? "1";
  }
}

const serwist = createSerwistRoute({
  swSrc: "app/sw.ts",
  useNativeEsbuild: true,
  // iPhone açılış görselleri: her telefona yalnızca kendi boyu gerekir, onu da iOS saklar
  globIgnores: ["**/node_modules/**/*", "public/splash/**/*"],
  additionalPrecacheEntries: [{ url: "/cevrimdisi", revision: offlineRevision() }],
});

const FILES = new Set(["sw.js", "sw.js.map"]);

export const generateStaticParams = serwist.generateStaticParams;

/**
 * `/serwist/sw.js` (+ kaynak haritası). Cache Components açıkken route segment ayarları (`dynamic`…) kullanılamaz ve
 * esbuild ile paketleme (eşzamansız dosya erişimi) ön-üretimi durdurur; bu yüzden paketleme `use cache` içinde
 * yapılır ve dosya derleme anında statik olarak üretilir.
 */
export async function GET(_req: Request, ctx: RouteContext<"/serwist/[path]">) {
  const { path: file } = await ctx.params;
  if (!FILES.has(file)) return new Response("Bulunamadı", { status: 404 });
  const { body, type } = await buildServiceWorkerFile(file);
  return new Response(body, {
    headers: { "Content-Type": type, "Service-Worker-Allowed": "/", "Cache-Control": "public, max-age=0, must-revalidate" },
  });
}

async function buildServiceWorkerFile(file: string) {
  "use cache";
  cacheLife("max");
  const res = await serwist.GET(new Request(`http://localhost/serwist/${file}`), { params: Promise.resolve({ path: file }) });
  return { body: await res.text(), type: res.headers.get("Content-Type") ?? "application/javascript" };
}
