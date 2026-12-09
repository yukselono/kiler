/**
 * Çevrimdışı istemci testleri: sahte IndexedDB (fake-indexeddb) üzerinde Dexie + PGlite üzerinde
 * gerçek `handleSync`. Sahte `fetch`, POST /api/sync isteğini route ile aynı şemayla doğrulayıp
 * sunucu çekirdeğine verir.
 */
import "fake-indexeddb/auto";
import { randomUUID } from "node:crypto";
import { KilerOfflineDb } from "@/lib/offline/db";
import type { Db } from "@/lib/db/client";
import { type SyncRequest, syncRequestSchema } from "@/lib/sync/protocol";
import { handleSync, type SyncActor } from "@/lib/sync/server";

export function newOfflineDb(): KilerOfflineDb {
  return new KilerOfflineDb(`kiler-test-${randomUUID()}`);
}

export interface FakeServer {
  fetch: typeof fetch;
  calls: SyncRequest[];
  /** Bir sonraki isteği işlemeden önce çalışır (ör. istek sürerken kullanıcı değişiklik yapsın). */
  beforeHandle: ((req: SyncRequest) => Promise<void> | void) | null;
}

export function fakeSyncServer(db: Db, actor: () => SyncActor): FakeServer {
  const server: FakeServer = {
    calls: [],
    beforeHandle: null,
    fetch: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const parsed = syncRequestSchema.parse(JSON.parse(String(init?.body ?? "{}")));
      server.calls.push(parsed);
      const hook = server.beforeHandle;
      server.beforeHandle = null;
      if (hook) await hook(parsed);
      const res = await handleSync(db, actor(), parsed);
      return new Response(JSON.stringify(res.body), { status: res.status, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch,
  };
  return server;
}
