/**
 * Next.js instrumentation.
 *
 * - register: sunucu başlarken ortam değişkenlerini doğrular; eksik/hatalı adları tek satırda yazar (değerleri
 *   değil). `next build` sırasında çalışmaz ve asla hata fırlatmaz.
 * - onRequestError: sunucu hatasını tek satırlık JSON olarak yazar: rota, yöntem, digest, hata adı/mesajı, kaynak.
 *   Sorgu dizgisi ve yoldaki belirteçler yazılmaz; kişisel veri yok (lib/observability.ts).
 */
import type { Instrumentation } from "next";
import { formatRequestError } from "./lib/observability";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  try {
    const { reportEnvProblems } = await import("./lib/env");
    reportEnvProblems();
  } catch {
    // Doğrulama sunucunun açılmasını asla engellemez.
  }
}

export const onRequestError: Instrumentation.onRequestError = (err, request, context) => {
  try {
    console.error(formatRequestError(err, request, context));
  } catch {
    console.error('{"level":"error","event":"request_error"}');
  }
};
