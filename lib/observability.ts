/**
 * Gözlemlenebilirlik yardımcıları (instrumentation.ts). Günlük satırlarına kişisel veri ve gizli değer yazılmaz:
 * sorgu dizgisi atılır, yoldaki uzun belirteç benzeri parçalar gizlenir.
 */
import type { Instrumentation } from "next";

type OnRequestErrorArgs = Parameters<Instrumentation.onRequestError>;

/** Yoldaki uzun, belirteç benzeri parçalar (e-posta düğmesi, davet, QR, kimlikler) gizlenir; sorgu dizgisi atılır. */
export function redactPath(path: string): string {
  const bare = path.split(/[?#]/, 1)[0] ?? "";
  return bare
    .split("/")
    .map((seg) => (seg.length >= 16 && /^[A-Za-z0-9_-]+$/.test(seg) ? ":belirtec" : seg))
    .join("/");
}

const EMAIL_RE = /[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+\.[A-Za-z]{2,}/g;

/**
 * Günlüğe yazılabilir hata metni: e-posta adresleri gizlenir; Drizzle sorgu hatalarında sorgu ve parametreler
 * (kişisel veri içerebilir) atılır, yalnızca Postgres hatası ve kodu kalır. En fazla `max` karakter.
 */
export function safeErrorMessage(err: unknown, max = 300): string {
  if (!(err instanceof Error)) return String(err).replace(EMAIL_RE, "<e-posta>").slice(0, max);
  const isQueryError = "params" in err && "query" in err;
  const cause = err.cause instanceof Error ? err.cause : null;
  const base = isQueryError ? (cause ?? new Error("sorgu başarısız")) : err;
  const code = (base as { code?: unknown }).code;
  const message = base.message.split("\nparams:")[0].replace(/^Failed query:[\s\S]*$/, "sorgu başarısız");
  return `${base.name}${typeof code === "string" ? ` ${code}` : ""}: ${message}`.replace(EMAIL_RE, "<e-posta>").slice(0, max);
}

/** Sunucu hatası için tek satırlık JSON. */
export function formatRequestError(err: OnRequestErrorArgs[0], request: OnRequestErrorArgs[1], context: OnRequestErrorArgs[2]): string {
  const e = err instanceof Error ? err : null;
  const digest =
    typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : undefined;
  return JSON.stringify({
    level: "error",
    event: "request_error",
    route: context.routePath,
    path: redactPath(request.path),
    method: request.method,
    digest,
    name: e?.name ?? typeof err,
    message: safeErrorMessage(err),
    routeType: context.routeType,
    renderSource: context.renderSource,
    revalidateReason: context.revalidateReason,
  });
}
