/**
 * Senkron motoru (istemci; SPEC §10.3). `syncNow()` kuyruğu sırayla gönderir, ardından sunucu
 * imlecinden (`since`) beri değişenleri çeker ve bekleyen değişiklikleri onların üzerine yeniden uygular.
 *
 * Ne zaman çalışır: depo hazırlanınca (sayfa yüklenince), `online` olayında, sekme görünür olunca,
 * her kuyruk eklemesinden sonra (bağlantı varsa) ve görünürken ~60 sn'de bir (`startAutoSync`).
 * Aynı anda tek senkron: sekme içinde tek uçuş, sekmeler arasında Web Locks (varsa).
 *
 * Arayüz durumu `subscribeSyncStatus` / `getSyncStatus` ile, çakışma ve reddedilen değişiklikler
 * `onSyncEvent` ile bildirilir (bildirimleri gösteren bileşen: components/tur/sync-agent.tsx). Aynı
 * değişiklikler ayrıca cihazdaki senkron günlüğüne yazılır (lib/offline/sync-log.ts).
 */
import { todayInTz } from "@/lib/dates";
import type { SettledListItem } from "@/lib/list-settle";
import { rebaseLot, shouldAcceptServerLot } from "@/lib/sync/merge";
import {
  SYNC_MAX_MUTATIONS,
  type SyncConflict,
  type SyncErrorBody,
  type SyncMutation,
  type SyncRejection,
  type SyncResponse,
} from "@/lib/sync/protocol";
import { clearOfflineStore, getOfflineDb, type KilerOfflineDb, type QueuedMutation } from "./db";
import { onEnqueue } from "./queue";
import { recordSyncIssues, type SyncIssue } from "./sync-log";

/* ------------------------------------------------------------------ */
/* Durum ve olaylar                                                    */
/* ------------------------------------------------------------------ */

export type SyncPhase = "idle" | "syncing" | "offline" | "error" | "auth" | "forbidden";

export interface SyncStatus {
  phase: SyncPhase;
  /** Kullanıcıya gösterilebilir son hata */
  error: string | null;
  lastSyncAt: string | null;
}

export type SyncEvent =
  | { type: "synced"; householdId: string; applied: number; full: boolean }
  | { type: "conflicts"; householdId: string; items: SyncConflict[] }
  | { type: "rejected"; householdId: string; items: (SyncRejection & { mutation?: SyncMutation })[] }
  | { type: "settled"; householdId: string; items: SettledListItem[] }
  | { type: "reset"; reason: "forbidden" };

let status: SyncStatus = { phase: "idle", error: null, lastSyncAt: null };
const statusListeners = new Set<() => void>();
const eventListeners = new Set<(e: SyncEvent) => void>();

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  for (const l of statusListeners) l();
}

export function getSyncStatus(): SyncStatus {
  return status;
}

export function subscribeSyncStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

export function onSyncEvent(listener: (e: SyncEvent) => void): () => void {
  eventListeners.add(listener);
  return () => eventListeners.delete(listener);
}

/** Sorunları kalıcı günlüğe yazar; günlük yazılamasa da senkron sürer. */
async function logIssues(db: KilerOfflineDb, householdId: string, issues: SyncIssue[]) {
  try {
    await recordSyncIssues(db, householdId, issues);
  } catch (err) {
    console.error("[sync] günlük yazılamadı", err);
  }
}

function emit(e: SyncEvent) {
  for (const l of eventListeners) {
    try {
      l(e);
    } catch (err) {
      console.error("[sync] olay dinleyicisi", err);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Yapılandırma                                                        */
/* ------------------------------------------------------------------ */

export interface SyncConfig {
  db: () => KilerOfflineDb;
  fetch: typeof fetch;
  endpoint: string;
  /** Bu süreden eski tam görüntü yenilenir (silinen kayıtlar, katalog düzenlemeleri için) */
  fullEveryMs: number;
  batchSize: number;
  online: () => boolean;
  today: () => string;
}

const defaults: SyncConfig = {
  db: getOfflineDb,
  fetch: (...args) => fetch(...args),
  endpoint: "/api/sync",
  fullEveryMs: 6 * 60 * 60 * 1000,
  batchSize: 100,
  online: () => typeof navigator === "undefined" || navigator.onLine !== false,
  today: () => todayInTz(),
};
let config: SyncConfig = { ...defaults };

/** Testler ve özel ortamlar için (sahte fetch, sahte IndexedDB). */
export function configureSync(patch: Partial<SyncConfig>) {
  config = { ...config, ...patch };
}

export function resetSyncForTests() {
  config = { ...defaults };
  status = { phase: "idle", error: null, lastSyncAt: null };
  running = null;
  rerun = false;
}

/* ------------------------------------------------------------------ */
/* syncNow                                                             */
/* ------------------------------------------------------------------ */

export type SyncOutcome =
  | { ok: true; applied: number; full: boolean }
  | { ok: false; reason: "not_ready" | "offline" | "auth" | "forbidden" | "error"; error?: string };

let running: Promise<SyncOutcome> | null = null;
let rerun = false;

/**
 * Kuyruğu gönderip değişiklikleri çeker. Çalışmakta olan bir senkron varsa onu bekler ve bittikten
 * sonra bir kez daha çalışır (aradaki eklemeler kaçmasın).
 */
export function syncNow(opts: { full?: boolean } = {}): Promise<SyncOutcome> {
  if (running) {
    rerun = true;
    return running;
  }
  const run = async (): Promise<SyncOutcome> => {
    let outcome: SyncOutcome;
    let full = !!opts.full;
    do {
      rerun = false;
      outcome = await withCrossTabLock(() => syncOnce(full));
      full = false;
    } while (rerun && outcome.ok);
    return outcome;
  };
  running = run().finally(() => {
    running = null;
  });
  return running;
}

async function withCrossTabLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  if (!locks?.request) return fn();
  return locks.request("kiler-sync", fn) as Promise<T>;
}

type HttpResult = { kind: "ok"; body: SyncResponse } | { kind: "error"; status: number; body: Partial<SyncErrorBody> } | { kind: "network"; error: string };

async function post(payload: unknown): Promise<HttpResult> {
  let res: Response;
  try {
    res = await config.fetch(config.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      credentials: "same-origin",
      cache: "no-store",
      // Asılı kalan istek kilidi (ve diğer sekmeleri) sonsuza dek tutmasın.
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    return { kind: "network", error: err instanceof Error ? err.message : String(err) };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.ok && body && typeof body === "object" && "changes" in body) return { kind: "ok", body: body as SyncResponse };
  return { kind: "error", status: res.status, body: (body ?? {}) as Partial<SyncErrorBody> };
}

async function markSending(db: KilerOfflineDb, batch: QueuedMutation[], value: 0 | 1, error?: string) {
  const seqs = batch.map((b) => b.seq).filter((s): s is number => s != null);
  if (seqs.length === 0) return;
  await db.queue
    .where("seq")
    .anyOf(seqs)
    .modify((q) => {
      q.sending = value;
      if (error !== undefined) {
        q.attempts += 1;
        q.lastError = error;
      }
    });
}

async function syncOnce(forceFull: boolean): Promise<SyncOutcome> {
  const db = config.db();
  const meta = await db.meta.get("state");
  if (!meta?.householdId || !meta.userId) return { ok: false, reason: "not_ready" };
  const householdId = meta.householdId;
  if (!config.online()) {
    setStatus({ phase: "offline", error: null });
    return { ok: false, reason: "offline" };
  }
  setStatus({ phase: "syncing", error: null });

  // 1) Başka haneye ait bekleyen kayıtlar (hane değiştirilmeden önce yapılmış): yalnızca gönder.
  const others = new Set((await db.queue.toArray()).map((q) => q.householdId).filter((h) => h !== householdId));
  for (const other of others) await pushOnly(db, other);

  // 2) Etkin hane: parti parti gönder + çek.
  let needFull =
    forceFull || !meta.cursor || !meta.lastFullSyncAt || Date.now() - Date.parse(meta.lastFullSyncAt) > config.fullEveryMs;
  let appliedTotal = 0;
  let fullDone = false;
  const batchSize = Math.min(config.batchSize, SYNC_MAX_MUTATIONS);
  for (let round = 0; round < 50; round++) {
    const batch = await db.queue.where("householdId").equals(householdId).limit(batchSize).toArray();
    const cursor = (await db.meta.get("state"))?.cursor ?? null;
    const since = needFull ? null : cursor;
    await markSending(db, batch, 1);
    const res = await post({ householdId, since, mutations: batch.map((b) => b.mutation) });

    if (res.kind === "network") {
      await markSending(db, batch, 0, "network");
      const offline = !config.online();
      setStatus({ phase: offline ? "offline" : "error", error: offline ? null : "Sunucuya ulaşılamadı; değişiklikler cihazda bekliyor." });
      return { ok: false, reason: offline ? "offline" : "error", error: res.error };
    }

    if (res.kind === "error") {
      await markSending(db, batch, 0, res.body.error ?? `http_${res.status}`);
      if (res.status === 401) {
        setStatus({ phase: "auth", error: "Oturumunuzun süresi doldu. Değişiklikler cihazda bekliyor; yeniden giriş yapın." });
        return { ok: false, reason: "auth" };
      }
      if (res.status === 403 && res.body.code === "read_only") {
        // İzleyici rolündeki hesabın değişiklikleri hiçbir zaman uygulanamaz: kuyruktan çıkar, yalnızca çek.
        await dropQueued(db, batch);
        const items = batch.map((b) => ({
          mutationId: b.id,
          lotId: b.lotId,
          productId: b.mutation.entity === "product" ? b.mutation.productId : null,
          error: "İzleyici rolündesiniz; değişiklik kaydedilemedi.",
          mutation: b.mutation,
        }));
        await logIssues(db, householdId, items.map((i) => ({ kind: "rejected", ...i })));
        emit({ type: "rejected", householdId, items });
        needFull = true;
        continue;
      }
      if (res.status === 403) {
        await clearOfflineStore(db);
        setStatus({ phase: "forbidden", error: res.body.error ?? "Bu haneye erişiminiz yok." });
        emit({ type: "reset", reason: "forbidden" });
        return { ok: false, reason: "forbidden" };
      }
      if (res.status === 503 && Array.isArray(res.body.applied) && res.body.applied.length) {
        const done = new Set(res.body.applied);
        await dropQueued(db, batch.filter((b) => done.has(b.id)));
      }
      const message = res.body.error ?? "Senkron başarısız oldu; daha sonra yeniden denenecek.";
      setStatus({ phase: "error", error: message });
      return { ok: false, reason: "error", error: message };
    }

    const body = res.body;
    const applied = await applyResponse(db, body, batch);
    appliedTotal += applied;
    if (body.changes.full) fullDone = true;
    needFull = false;
    const byId = new Map(batch.map((b) => [b.id, b.mutation]));
    if (body.conflicts.length) {
      await logIssues(
        db,
        householdId,
        body.conflicts.map((c) => ({ kind: "conflict", mutationId: c.mutationId, lotId: c.lotId, fields: c.fields, mutation: byId.get(c.mutationId) })),
      );
      emit({ type: "conflicts", householdId, items: body.conflicts });
    }
    if (body.rejected.length) {
      const items = body.rejected.map((r) => ({ ...r, mutation: byId.get(r.mutationId) }));
      await logIssues(db, householdId, items.map((i) => ({ kind: "rejected", ...i })));
      emit({ type: "rejected", householdId, items });
    }
    if (body.settled?.length) emit({ type: "settled", householdId, items: body.settled });
    if (batch.length < batchSize) break;
  }

  const lastSyncAt = new Date().toISOString();
  setStatus({ phase: "idle", error: null, lastSyncAt });
  emit({ type: "synced", householdId, applied: appliedTotal, full: fullDone });
  return { ok: true, applied: appliedTotal, full: fullDone };
}

async function dropQueued(db: KilerOfflineDb, items: QueuedMutation[]) {
  const seqs = items.map((b) => b.seq).filter((s): s is number => s != null);
  if (seqs.length) await db.queue.bulkDelete(seqs);
}

/** Başka bir hanenin kuyruğunu çekmeden gönderir; üyelik bittiyse kayıtlar düşer. */
async function pushOnly(db: KilerOfflineDb, householdId: string) {
  for (let round = 0; round < 50; round++) {
    const batch = await db.queue.where("householdId").equals(householdId).limit(Math.min(config.batchSize, SYNC_MAX_MUTATIONS)).toArray();
    if (batch.length === 0) return;
    await markSending(db, batch, 1);
    const res = await post({ householdId, since: null, mutations: batch.map((b) => b.mutation), pull: false });
    if (res.kind === "ok") {
      const done = new Set([...res.body.applied, ...res.body.rejected.map((r) => r.mutationId)]);
      await dropQueued(db, batch.filter((b) => done.has(b.id)));
      await markSending(db, batch.filter((b) => !done.has(b.id)), 0);
      if (res.body.rejected.length) {
        const byId = new Map(batch.map((b) => [b.id, b.mutation]));
        const items = res.body.rejected.map((r) => ({ ...r, mutation: byId.get(r.mutationId) }));
        await logIssues(db, householdId, items.map((i) => ({ kind: "rejected", ...i })));
        emit({ type: "rejected", householdId, items });
      }
      continue;
    }
    await markSending(db, batch, 0, res.kind === "network" ? "network" : (res.body.error ?? `http_${res.status}`));
    if (res.kind === "error" && res.status === 403) await dropQueued(db, batch);
    return;
  }
}

/**
 * Yanıtı tek işlemde uygular: onaylanan/reddedilen kayıtları kuyruktan çıkarır, gelen satırları
 * (bekleyen değişiklikler yeniden uygulanmış olarak) yazar, imleci ilerletir. Onaylanan sayısını döner.
 */
async function applyResponse(db: KilerOfflineDb, body: SyncResponse, batch: QueuedMutation[]): Promise<number> {
  const today = config.today();
  return db.transaction("rw", [db.lots, db.locations, db.catalog, db.products, db.queue, db.meta], async () => {
    const done = new Set([...body.applied, ...body.rejected.map((r) => r.mutationId)]);
    await dropQueued(db, batch.filter((b) => done.has(b.id)));
    await markSending(db, batch.filter((b) => !done.has(b.id)), 0);

    const meta = await db.meta.get("state");
    // Bu arada depo başka bir haneye geçtiyse çekilen veriyi yazma.
    if (meta?.householdId !== body.householdId) return body.applied.length;

    const pending = (await db.queue.where("householdId").equals(body.householdId).toArray()).map((q) => q.mutation);
    const pendingUpdates = new Map<string, SyncMutation[]>();
    const pendingLotCreates = new Set<string>();
    const pendingProductCreates = new Set<string>();
    for (const m of pending) {
      if (m.entity === "product") pendingProductCreates.add(m.productId);
      else if (m.op === "create") pendingLotCreates.add(m.lotId);
      else pendingUpdates.set(m.lotId, [...(pendingUpdates.get(m.lotId) ?? []), m]);
    }

    const c = body.changes;
    const serverLotIds = new Set(c.lots.map((l) => l.id));
    const serverProductIds = new Set(c.products.map((p) => p.id));

    if (c.full) {
      // Sunucuda henüz olmayan (bekleyen) yerel kayıtlar korunur.
      const keepLots = (await db.lots.bulkGet([...pendingLotCreates].filter((id) => !serverLotIds.has(id)))).filter((l) => !!l);
      const keepProducts = (await db.products.bulkGet([...pendingProductCreates].filter((id) => !serverProductIds.has(id)))).filter(
        (p) => !!p,
      );
      await Promise.all([db.lots.clear(), db.products.clear(), db.catalog.clear()]);
      await db.lots.bulkPut([...c.lots.map((l) => rebaseLot(l, pendingUpdates.get(l.id) ?? [], today)), ...keepLots]);
      await db.products.bulkPut([...c.products, ...keepProducts]);
      await db.catalog.bulkPut(c.catalog);
    } else {
      const locals = await db.lots.bulkGet(c.lots.map((l) => l.id));
      const accepted = c.lots.filter((l, i) => shouldAcceptServerLot(locals[i], l));
      await db.lots.bulkPut(accepted.map((l) => rebaseLot(l, pendingUpdates.get(l.id) ?? [], today)));
      if (c.products.length) await db.products.bulkPut(c.products);
      if (c.catalog.length) await db.catalog.bulkPut(c.catalog);
    }
    // Konumlar her yanıtta eksiksizdir: silinen konumlar da düşsün.
    await db.locations.clear();
    await db.locations.bulkPut(c.locations);

    // Reddedilen "oluştur" kayıtlarının iyimser yerel kopyası (sunucuda yoksa) silinir;
    // reddedilen güncellemelerde sunucu lotun güncel halini gönderdiği için yukarıda geri alındı.
    const byId = new Map(batch.map((b) => [b.id, b.mutation]));
    for (const r of body.rejected) {
      const m = byId.get(r.mutationId);
      if (!m) continue;
      if (m.entity === "lot" && m.op === "create" && !serverLotIds.has(m.lotId) && !pendingUpdates.has(m.lotId)) {
        await db.lots.delete(m.lotId);
      } else if (m.entity === "product" && !serverProductIds.has(m.productId)) {
        await db.products.delete(m.productId);
      }
    }

    const now = new Date().toISOString();
    await db.meta.update("state", {
      cursor: body.serverTime,
      lastSyncAt: now,
      lastFullSyncAt: c.full ? now : (meta.lastFullSyncAt ?? null),
      lastError: null,
    });
    return body.applied.length;
  });
}

/* ------------------------------------------------------------------ */
/* Otomatik senkron                                                    */
/* ------------------------------------------------------------------ */

let autoRefs = 0;
let autoCleanup: (() => void) | null = null;

/**
 * Otomatik senkronu başlatır (birden çok bileşen çağırabilir; son bırakan durdurur).
 * Dönen fonksiyon bırakır.
 */
export function startAutoSync(intervalMs = 60_000): () => void {
  autoRefs += 1;
  if (autoRefs === 1 && typeof window !== "undefined") {
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const soon = (delay = 400) => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => void syncNow(), delay);
    };
    const onOnline = () => soon(0);
    const onOffline = () => setStatus({ phase: "offline", error: null });
    const onVisible = () => {
      if (document.visibilityState === "visible") soon(0);
    };
    const stopEnqueue = onEnqueue(() => {
      if (config.online()) soon();
    });
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && config.online()) void syncNow();
    }, intervalMs);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    autoCleanup = () => {
      if (debounce) clearTimeout(debounce);
      clearInterval(timer);
      stopEnqueue();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    autoRefs -= 1;
    if (autoRefs === 0) {
      autoCleanup?.();
      autoCleanup = null;
    }
  };
}
