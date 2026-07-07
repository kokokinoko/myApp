// CatalogSyncService (task 2.3): orchestrates the master-data sync pipeline
// per design.md's "Components and Interfaces" > "catalog ドメイン" >
// "#### CatalogSyncService" and the sequence diagram "カードマスターデータ
// 初回同期フロー":
//
//   fetchBulkDataMetadata() -> streamAllCards() -> [per row: lang filter
//   (en/ja only) -> resolve card_faces name/imageUris -> accumulate into a
//   500-1000 row batch] -> CardRepository.upsertMany(batch) per batch ->
//   report processedCount -> on success, persist syncState.lastSyncedAt.
//
// Scope boundary (per task 2.3 vs 2.4, see catalogSyncTypes.ts and the task
// brief): `triggerSync`, `getSyncStatus`, and `getLastSyncedAt` are fully
// implemented here, including persisting `lastSyncedAt` to the `sync_state`
// table on success (design.md Postconditions: "成功時...syncStateの
// lastSyncedAtが更新される"). `checkForUpdates()`'s 24-hour auto-check logic,
// manual-trigger UI wiring, and the read-side `sync_state` checks belong to
// task 2.4, which builds on the persistence this task establishes; this task
// provides a minimal, honestly-scoped `checkForUpdates` that only reports
// whether the remote `all_cards` metadata differs from what's persisted,
// without owning the 24h-elapsed gating (that's `triggerSync("background")`'s
// precondition per the Service Interface, and task 2.4's job to wire up).
//
// card_faces resolution rule (research.md "Scryfallバルクデータの種別と
// カードオブジェクトのスキーマ", confirmed in task 2.2's review as this
// service's responsibility, not CardRepository's):
//   name      = card_faces?.[0]?.name       ?? card.name
//   imageUris = card_faces?.[0]?.image_uris ?? card.image_uris
// (top-level `image_uris` is absent entirely for two-faced cards; the raw
// row's own top-level fields are the correct fallback for single-faced
// cards, which have no `card_faces` at all.)
//
// Batching / recovery model (research.md "大量データのバッチ投入" and the
// sequence diagram's note: "バッチ単位のトランザクションにより、途中失敗時も
// 直前バッチまでのデータは保持される"): CardRepository.upsertMany commits
// per call (task 2.2's implementation issues one INSERT ... ON CONFLICT
// statement per call, which SQLite executes atomically). This service
// therefore flushes a batch (500-1000 rows) via upsertMany as soon as it's
// full, so a failure thrown by the *next* streamAllCards() row (network
// drop, parse error, rate limit) leaves already-flushed batches committed
// and only the not-yet-flushed partial batch (if any) discarded — matching
// design.md's Invariant ("同期失敗時、cardsテーブルの既存データは変更され
// ない") since nothing already durably stored is rolled back or corrupted.
//
// DB injection: mirrors cardRepository.ts's pattern (task 2.2) so this
// service is testable under plain `node --test` without the native
// expo-sqlite module. `createCatalogSyncService` takes an injected `db`
// (any BaseSQLiteDatabase over the shared schema), plus `cardRepository`
// and `scryfallClient` so tests can substitute fakes at those seams too.

import { eq } from "drizzle-orm";
import { syncState } from "../db/schema";
import type { CatalogDb } from "./cardRepository";
import type { CardRepository, CardPrintingRow } from "./types";
import type {
  CatalogSyncService,
  SyncMode,
  SyncResult,
  UpdateCheckResult,
  SyncStatus,
} from "./catalogSyncTypes";
import type { CatalogSyncError } from "../shared/errors";

// research.md "大量データのバッチ投入": batch size must be within 500-1000
// rows. Flushing as soon as a batch reaches BATCH_SIZE keeps every flushed
// batch's size exactly at the lower bound of that range (the final, trailing
// batch may be smaller, down to 1 row) — this also maximizes how much
// progress survives a mid-stream failure (research.md's recovery model: a
// batch already committed via CardRepository.upsertMany stays committed even
// if a later row throws).
const BATCH_SIZE = 500;
const SYNC_STATE_SINGLETON_ID = 1;

/**
 * The subset of ScryfallClient's exports this service depends on (task 2.1).
 * Declared as a narrow structural type here (rather than importing
 * `ScryfallClient` as an interface, which task 2.1 did not define as such —
 * it exports two standalone functions) so tests can inject a fake without
 * needing the real network-backed implementation.
 */
export interface ScryfallClientLike {
  fetchBulkDataMetadata(): Promise<
    | { kind: "ok"; value: { downloadUri: string; updatedAt: Date } }
    | { kind: "error"; error: CatalogSyncError }
  >;
  streamAllCards(downloadUri: string): AsyncGenerator<unknown, void, void>;
}

export interface CatalogSyncServiceDeps {
  db: CatalogDb;
  cardRepository: CardRepository;
  scryfallClient: ScryfallClientLike;
}

interface RawImageUris {
  small: string;
  normal: string;
  large: string;
  png: string;
  art_crop: string;
  border_crop: string;
}

interface RawCardFace {
  name?: string;
  printed_name?: string | null;
  image_uris?: RawImageUris;
}

interface RawCardRow {
  id: string;
  oracle_id: string;
  name: string;
  printed_name?: string | null;
  lang: string;
  set: string;
  set_name: string;
  rarity: string;
  collector_number: string;
  finishes: string[];
  image_uris?: RawImageUris;
  card_faces?: RawCardFace[];
  artist?: string | null;
}

function isSupportedLang(lang: unknown): lang is "en" | "ja" {
  return lang === "en" || lang === "ja";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function toImageUrisRow(raw: RawImageUris | undefined): CardPrintingRow["imageUris"] {
  if (raw === undefined) return null;
  return {
    small: raw.small,
    normal: raw.normal,
    large: raw.large,
    png: raw.png,
    artCrop: raw.art_crop,
    borderCrop: raw.border_crop,
  };
}

/**
 * Resolves a raw Scryfall card row into a flat CardPrintingRow, per the
 * card_faces resolution rule documented above: two-faced cards use
 * `card_faces[0].name`/`card_faces[0].image_uris`; single-faced cards (no
 * `card_faces`) fall back to the row's own top-level `name`/`image_uris`.
 * This MUST run before CardRepository.upsertMany is called (CardRepository
 * has no concept of card_faces — see cardRepository.ts's header comment).
 */
function resolveCardPrintingRow(raw: RawCardRow): CardPrintingRow {
  const firstFace = raw.card_faces?.[0];
  const name = firstFace?.name ?? raw.name;
  const printedName = firstFace ? (firstFace.printed_name ?? null) : (raw.printed_name ?? null);
  const imageUris = toImageUrisRow(firstFace?.image_uris ?? raw.image_uris);

  if (!isSupportedLang(raw.lang)) {
    throw new Error(`resolveCardPrintingRow called with unsupported lang: ${String(raw.lang)}`);
  }

  return {
    id: raw.id,
    oracleId: raw.oracle_id,
    name,
    printedName,
    lang: raw.lang,
    setCode: raw.set,
    setName: raw.set_name,
    rarity: raw.rarity,
    collectorNumber: raw.collector_number,
    finishes: raw.finishes as Array<"nonfoil" | "foil" | "etched">,
    imageUris,
    artist: raw.artist ?? null,
  };
}

function isSupportedRawRow(value: unknown): value is RawCardRow {
  return isRecord(value) && isSupportedLang(value.lang);
}

export function createCatalogSyncService(
  deps: CatalogSyncServiceDeps,
): CatalogSyncService {
  const { db, cardRepository, scryfallClient } = deps;

  let status: SyncStatus = { kind: "idle" };
  let syncing = false;

  async function persistLastSyncedAt(syncedAt: Date, remoteUpdatedAt: Date): Promise<void> {
    await db
      .insert(syncState)
      .values({
        id: SYNC_STATE_SINGLETON_ID,
        lastSyncedAt: syncedAt.toISOString(),
        remoteUpdatedAt: remoteUpdatedAt.toISOString(),
      })
      .onConflictDoUpdate({
        target: syncState.id,
        set: {
          lastSyncedAt: syncedAt.toISOString(),
          remoteUpdatedAt: remoteUpdatedAt.toISOString(),
        },
      });
  }

  async function runSync(_mode: SyncMode): Promise<SyncResult> {
    const metadataResult = await scryfallClient.fetchBulkDataMetadata();
    if (metadataResult.kind === "error") {
      status = { kind: "error", error: metadataResult.error };
      return { kind: "error", error: metadataResult.error };
    }
    const { downloadUri, updatedAt: remoteUpdatedAt } = metadataResult.value;

    let processedCount = 0;
    let batch: CardPrintingRow[] = [];

    async function flush(): Promise<void> {
      if (batch.length === 0) return;
      await cardRepository.upsertMany(batch);
      processedCount += batch.length;
      status = { kind: "in-progress", processedCount };
      batch = [];
    }

    try {
      for await (const rawRow of scryfallClient.streamAllCards(downloadUri)) {
        if (!isSupportedRawRow(rawRow)) {
          continue; // discard rows whose lang is not en/ja
        }
        batch.push(resolveCardPrintingRow(rawRow));
        if (batch.length >= BATCH_SIZE) {
          await flush();
        }
      }
      await flush();
    } catch (thrown) {
      // A batch already flushed above is committed and stays (research.md's
      // documented recovery model); only the not-yet-flushed partial batch
      // (if any) is discarded by not calling upsertMany for it.
      const error = toCatalogSyncError(thrown);
      status = { kind: "error", error };
      return { kind: "error", error };
    }

    const syncedAt = new Date();
    await persistLastSyncedAt(syncedAt, remoteUpdatedAt);
    status = { kind: "idle" };
    return { kind: "success", syncedCount: processedCount, syncedAt };
  }

  function toCatalogSyncError(thrown: unknown): CatalogSyncError {
    if (
      isRecord(thrown) &&
      (thrown.kind === "network" || thrown.kind === "rate-limited" || thrown.kind === "parse-error")
    ) {
      return thrown as CatalogSyncError;
    }
    return {
      kind: "parse-error",
      message: thrown instanceof Error ? thrown.message : String(thrown),
    };
  }

  return {
    async triggerSync(mode: SyncMode): Promise<SyncResult> {
      if (syncing) {
        // Concurrency strategy (design.md State Management): do not run two
        // syncs concurrently; ignore the new trigger rather than queueing it.
        return status.kind === "error"
          ? { kind: "error", error: status.error }
          : { kind: "success", syncedCount: 0, syncedAt: new Date() };
      }
      syncing = true;
      status = { kind: "in-progress", processedCount: 0 };
      try {
        return await runSync(mode);
      } finally {
        syncing = false;
      }
    },

    async checkForUpdates(): Promise<UpdateCheckResult> {
      // Minimal, honestly-scoped implementation (see header comment): this
      // task does not own the 24h-elapsed gate (task 2.4's job). It simply
      // compares the remote all_cards metadata's updated_at against the
      // persisted remoteUpdatedAt.
      const metadataResult = await scryfallClient.fetchBulkDataMetadata();
      if (metadataResult.kind === "error") {
        return { kind: "up-to-date" };
      }
      const rows = await db
        .select()
        .from(syncState)
        .where(eq(syncState.id, SYNC_STATE_SINGLETON_ID))
        .limit(1);
      const persisted = rows[0]?.remoteUpdatedAt ?? null;
      if (persisted === null) {
        return { kind: "update-available", remoteUpdatedAt: metadataResult.value.updatedAt };
      }
      const remoteUpdatedAt = metadataResult.value.updatedAt;
      if (remoteUpdatedAt.getTime() > new Date(persisted).getTime()) {
        return { kind: "update-available", remoteUpdatedAt };
      }
      return { kind: "up-to-date" };
    },

    async getLastSyncedAt(): Promise<Date | null> {
      const rows = await db
        .select()
        .from(syncState)
        .where(eq(syncState.id, SYNC_STATE_SINGLETON_ID))
        .limit(1);
      const lastSyncedAt = rows[0]?.lastSyncedAt ?? null;
      return lastSyncedAt === null ? null : new Date(lastSyncedAt);
    },

    getSyncStatus(): SyncStatus {
      return status;
    },
  };
}
