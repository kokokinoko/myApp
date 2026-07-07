// CatalogSyncService (task 2.3, extended by task 2.4): orchestrates the
// master-data sync pipeline per design.md's "Components and Interfaces" >
// "catalog ドメイン" > "#### CatalogSyncService" and the sequence diagram
// "カードマスターデータ初回同期フロー":
//
//   fetchBulkDataMetadata() -> streamAllCards() -> [per row: lang filter
//   (en/ja only) -> resolve card_faces name/imageUris -> accumulate into a
//   500-1000 row batch] -> CardRepository.upsertMany(batch) per batch ->
//   report processedCount -> on success, persist syncState.lastSyncedAt.
//
// Task 2.4 additions (per design.md's CatalogSyncService Preconditions:
// "triggerSync("background")はネットワーク接続があり、かつ前回同期から24時間
// 以上経過している場合のみ実行される", and requirements 6.3/6.4/6.5/6.6/6.7):
//   - `checkForUpdates()` now gates on 24h-elapsed-since-lastSyncedAt in
//     addition to the remote-vs-local `updatedAt` comparison already
//     established in task 2.3: with less than 24h elapsed, it reports
//     "up-to-date" without even consulting whether the remote differs
//     (requirement 6.3 only asks to check "前回のマスターデータ取得から24時間
//     以上経過している場合"). Never-synced (`lastSyncedAt === null`) is
//     treated as unbounded elapsed time, so it always proceeds to the
//     remote-diff check.
//   - `triggerSync("background")`'s network-connectivity half of the
//     precondition is satisfied implicitly: this service has no network-
//     connectivity-detection dependency of its own (none exists anywhere in
//     the codebase as of task 2.4; NetInfo-style detection would be an
//     app-layer/UI concern for a later task), and attempting the sync
//     without connectivity already fails cleanly via ScryfallClient's
//     `{kind:"network"}` error path (requirement 6.5's fail-safe, already
//     covered). This task adds the other half of the precondition — the
//     24h-elapsed gate — which IS this service's responsibility since it
//     owns `sync_state.lastSyncedAt`. When the gate blocks a `"background"`
//     trigger, no network call is made at all and a synthetic
//     `{kind:"success", syncedCount:0}` is returned (mirroring the existing
//     concurrency-guard pattern below) rather than inventing a new
//     `SyncResult` variant, since design.md's `SyncResult` union is fixed to
//     success/error.
//   - `triggerSync("manual")` and `triggerSync("initial")` are unaffected by
//     the 24h gate (requirement 6.4: manual trigger must always be allowed).
//   - The failure fallback (requirement 6.5: existing cards/sync_state stay
//     unchanged on failure) already falls out of `runSync`'s existing
//     try/catch structure for every mode, including background/manual; task
//     2.4 adds regression tests confirming this rather than new logic.
//   - Rate-limit propagation (requirement 6.6): `CatalogSyncError` with
//     `kind: "rate-limited"` (carrying `retryAfterSeconds`) was already
//     threaded through `runSync`'s returned `SyncResult` in task 2.3; task
//     2.4 adds explicit end-to-end tests (metadata-fetch-time and
//     mid-stream) proving the `retryAfterSeconds` value survives all the way
//     out through `triggerSync`'s return value, ready for a future UI task
//     (2.5) to build a "wait and retry" message from.
//   - `getLastSyncedAt()` (requirement 6.7) already returned a real `Date`
//     (task 2.3); task 2.4 adds a test confirming it's genuinely
//     display-ready (a valid `Date`, not an opaque internal format) — no
//     production code change was needed here.
//   - Concurrency-guard observability (carried-forward suggestion from task
//     2.3's review, tasks.md's Implementation Notes): the synthetic
//     `{kind:"success", syncedCount:0}` returned when a trigger is ignored
//     because a sync is already in progress previously had no
//     runtime-observable disambiguation from a genuinely-completed
//     zero-row sync. Since design.md's `SyncResult`/`SyncStatus` unions are
//     fixed contracts this task may not unilaterally change, the
//     improvement is a `console.warn` log at the point of the ignored
//     trigger — observable by tests/ops tooling without altering any
//     exported type shape.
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

// Requirements 6.3/6.4: the auto-update-check/background-sync gate fires
// once at least 24 hours have elapsed since the last successful sync.
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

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

  /** Reads the persisted sync_state row (or null if no row exists yet). */
  async function readSyncStateRow(): Promise<{ lastSyncedAt: string | null; remoteUpdatedAt: string | null } | null> {
    const rows = await db
      .select()
      .from(syncState)
      .where(eq(syncState.id, SYNC_STATE_SINGLETON_ID))
      .limit(1);
    return rows[0] ?? null;
  }

  /**
   * Requirements 6.3/6.4: 24h-elapsed gate used by both `checkForUpdates()`
   * and `triggerSync("background")`'s precondition. `lastSyncedAt === null`
   * (never synced) is treated as "elapsed time is unbounded" so callers
   * proceed rather than being blocked indefinitely.
   */
  function hasTwentyFourHoursElapsedSince(lastSyncedAt: Date | null): boolean {
    if (lastSyncedAt === null) return true;
    return Date.now() - lastSyncedAt.getTime() >= TWENTY_FOUR_HOURS_MS;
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
        // Carried-forward observability improvement (tasks.md Implementation
        // Notes, 2.3): design.md's SyncResult/SyncStatus unions have no
        // dedicated "ignored, already in progress" variant, so we still
        // return the same synthetic success result — but we now log it, so
        // this case is no longer silently indistinguishable at runtime from
        // a genuinely-completed zero-row sync.
        console.warn(
          `[CatalogSyncService] triggerSync("${mode}") ignored: a sync is already in progress`,
        );
        return status.kind === "error"
          ? { kind: "error", error: status.error }
          : { kind: "success", syncedCount: 0, syncedAt: new Date() };
      }

      if (mode === "background") {
        // design.md Preconditions: triggerSync("background") only actually
        // runs once 24h+ has elapsed since the last successful sync
        // (requirement 6.3). The network-connectivity half of this
        // precondition is enforced implicitly: without connectivity,
        // fetchBulkDataMetadata()/streamAllCards() below fail cleanly via
        // the existing {kind:"network"} error path (requirement 6.5).
        const syncStateRow = await readSyncStateRow();
        const lastSyncedAt = syncStateRow?.lastSyncedAt
          ? new Date(syncStateRow.lastSyncedAt)
          : null;
        if (!hasTwentyFourHoursElapsedSince(lastSyncedAt)) {
          // Do not call the network at all; nothing has changed, so this is
          // not an error — just a no-op, reported the same way the
          // concurrency guard reports its no-op (see above).
          return {
            kind: "success",
            syncedCount: 0,
            syncedAt: lastSyncedAt ?? new Date(),
          };
        }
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
      // Requirement 6.3: only check for a remote update once 24h+ has
      // elapsed since the last successful sync. `lastSyncedAt === null`
      // (never synced) is treated as unbounded elapsed time, so the
      // remote-diff check always runs in that case.
      const syncStateRow = await readSyncStateRow();
      const lastSyncedAt = syncStateRow?.lastSyncedAt
        ? new Date(syncStateRow.lastSyncedAt)
        : null;
      if (!hasTwentyFourHoursElapsedSince(lastSyncedAt)) {
        return { kind: "up-to-date" };
      }

      const metadataResult = await scryfallClient.fetchBulkDataMetadata();
      if (metadataResult.kind === "error") {
        return { kind: "up-to-date" };
      }
      const persisted = syncStateRow?.remoteUpdatedAt ?? null;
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
      const syncStateRow = await readSyncStateRow();
      const lastSyncedAt = syncStateRow?.lastSyncedAt ?? null;
      return lastSyncedAt === null ? null : new Date(lastSyncedAt);
    },

    getSyncStatus(): SyncStatus {
      return status;
    },
  };
}
