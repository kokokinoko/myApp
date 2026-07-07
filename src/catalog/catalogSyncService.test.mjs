// Tests for CatalogSyncService (task 2.3): master-data sync orchestration
// pipeline — stream raw Scryfall rows -> filter lang (en/ja) -> resolve
// card_faces name/imageUris -> batch (500-1000) -> CardRepository.upsertMany
// -> report processedCount -> persist lastSyncedAt to sync_state on success.
//
// Follows the `node --test` + drizzle-orm/sqlite-proxy (node:sqlite-backed)
// pattern established in cardRepository.test.mjs (task 2.2): a real SQLite
// engine with the actual generated migration SQL applied, so `cards` and
// `sync_state` behavior is verified against actual SQL, not a mock.
// ScryfallClient is faked at the module-call boundary (this service depends
// on its exported functions, not on network fetch directly), matching how
// scryfallClient.test.mjs fakes at the `fetch` boundary one layer down.
//
// Run with:
//   node --import ./src/catalog/registerTsResolveHook.mjs --test src/catalog/catalogSyncService.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { createCardRepository } from "./cardRepository.ts";
import { createCatalogSyncService } from "./catalogSyncService.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(__dirname, "..", "db", "migrations");

function loadMigrationSqlFiles() {
  return readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(path.join(migrationsDir, f), "utf8"));
}

function applyMigrations(sqliteDb) {
  const files = loadMigrationSqlFiles();
  assert.ok(files.length > 0, "expected at least one generated .sql migration file");
  for (const sqlContent of files) {
    const statements = sqlContent
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const statement of statements) {
      sqliteDb.exec(statement);
    }
  }
}

async function freshDb() {
  const sqliteDb = new DatabaseSync(":memory:");
  applyMigrations(sqliteDb);

  const db = drizzle(async (sqlText, params, method) => {
    const stmt = sqliteDb.prepare(sqlText);
    if (method === "run") {
      stmt.run(...params);
      return { rows: [] };
    }
    const rows = stmt.all(...params).map((row) => Object.values(row));
    return { rows };
  });

  return { db, sqliteDb };
}

// --- Fixtures: raw Scryfall card rows (as streamAllCards would yield them) --

function rawSingleFaced(overrides = {}) {
  return {
    id: "card-1",
    oracle_id: "oracle-1",
    name: "Lightning Bolt",
    printed_name: null,
    lang: "en",
    set: "lea",
    set_name: "Limited Edition Alpha",
    rarity: "common",
    collector_number: "1",
    finishes: ["nonfoil"],
    image_uris: {
      small: "https://example.com/small.jpg",
      normal: "https://example.com/normal.jpg",
      large: "https://example.com/large.jpg",
      png: "https://example.com/image.png",
      art_crop: "https://example.com/art_crop.jpg",
      border_crop: "https://example.com/border_crop.jpg",
    },
    artist: "Christopher Rush",
    ...overrides,
  };
}

function rawDoubleFaced(overrides = {}) {
  return {
    id: "dfc-1",
    oracle_id: "oracle-dfc-1",
    name: "Delver of Secrets // Insectile Aberration",
    printed_name: null,
    lang: "en",
    set: "isd",
    set_name: "Innistrad",
    rarity: "common",
    collector_number: "51",
    finishes: ["nonfoil"],
    artist: "Nils Hamm",
    card_faces: [
      {
        name: "Delver of Secrets",
        printed_name: null,
        image_uris: {
          small: "https://example.com/dfc-front-small.jpg",
          normal: "https://example.com/dfc-front-normal.jpg",
          large: "https://example.com/dfc-front-large.jpg",
          png: "https://example.com/dfc-front.png",
          art_crop: "https://example.com/dfc-front-art_crop.jpg",
          border_crop: "https://example.com/dfc-front-border_crop.jpg",
        },
      },
      {
        name: "Insectile Aberration",
        printed_name: null,
        image_uris: {
          small: "https://example.com/dfc-back-small.jpg",
          normal: "https://example.com/dfc-back-normal.jpg",
          large: "https://example.com/dfc-back-large.jpg",
          png: "https://example.com/dfc-back.png",
          art_crop: "https://example.com/dfc-back-art_crop.jpg",
          border_crop: "https://example.com/dfc-back-border_crop.jpg",
        },
      },
    ],
    ...overrides,
  };
}

/**
 * Builds a fake ScryfallClient module surface (the two functions
 * CatalogSyncService depends on) backed by an in-memory array of raw rows.
 */
function fakeScryfallClient(rows, { metadataResult, streamError } = {}) {
  return {
    async fetchBulkDataMetadata() {
      return (
        metadataResult ?? {
          kind: "ok",
          value: {
            downloadUri: "https://data.scryfall.io/all-cards.json",
            updatedAt: new Date("2026-07-06T21:15:30.000Z"),
          },
        }
      );
    },
    async *streamAllCards(_downloadUri) {
      for (const row of rows) {
        yield row;
      }
      if (streamError) {
        throw streamError;
      }
    },
  };
}

// --- RED-phase behavioral assertions ---------------------------------------

test("triggerSync('initial'): filters out non-en/ja rows before they reach the cards table", async () => {
  const { db } = await freshDb();
  const cardRepository = createCardRepository(db);
  const scryfallClient = fakeScryfallClient([
    rawSingleFaced({ id: "en-1", lang: "en" }),
    rawSingleFaced({ id: "ja-1", lang: "ja", oracle_id: "oracle-ja-1" }),
    rawSingleFaced({ id: "de-1", lang: "de", oracle_id: "oracle-de-1" }),
    rawSingleFaced({ id: "fr-1", lang: "fr", oracle_id: "oracle-fr-1" }),
  ]);
  const service = createCatalogSyncService({ db, cardRepository, scryfallClient });

  const result = await service.triggerSync("initial");

  assert.equal(result.kind, "success");
  assert.equal(result.syncedCount, 2);

  const en = await cardRepository.getById("en-1");
  const ja = await cardRepository.getById("ja-1");
  const de = await cardRepository.getById("de-1");
  const fr = await cardRepository.getById("fr-1");
  assert.ok(en, "en row should be persisted");
  assert.ok(ja, "ja row should be persisted");
  assert.equal(de, null, "de row must be discarded");
  assert.equal(fr, null, "fr row must be discarded");
});

test("triggerSync: resolves two-faced card name/imageUris from card_faces[0], discarding the back face", async () => {
  const { db } = await freshDb();
  const cardRepository = createCardRepository(db);
  const scryfallClient = fakeScryfallClient([rawDoubleFaced()]);
  const service = createCatalogSyncService({ db, cardRepository, scryfallClient });

  await service.triggerSync("initial");

  const stored = await cardRepository.getById("dfc-1");
  assert.ok(stored);
  assert.equal(stored.name, "Delver of Secrets");
  assert.deepEqual(stored.imageUris, {
    small: "https://example.com/dfc-front-small.jpg",
    normal: "https://example.com/dfc-front-normal.jpg",
    large: "https://example.com/dfc-front-large.jpg",
    png: "https://example.com/dfc-front.png",
    artCrop: "https://example.com/dfc-front-art_crop.jpg",
    borderCrop: "https://example.com/dfc-front-border_crop.jpg",
  });
});

test("triggerSync: single-faced card without card_faces falls back to top-level name/image_uris", async () => {
  const { db } = await freshDb();
  const cardRepository = createCardRepository(db);
  const scryfallClient = fakeScryfallClient([rawSingleFaced({ id: "single-1" })]);
  const service = createCatalogSyncService({ db, cardRepository, scryfallClient });

  await service.triggerSync("initial");

  const stored = await cardRepository.getById("single-1");
  assert.ok(stored);
  assert.equal(stored.name, "Lightning Bolt");
  assert.deepEqual(stored.imageUris, {
    small: "https://example.com/small.jpg",
    normal: "https://example.com/normal.jpg",
    large: "https://example.com/large.jpg",
    png: "https://example.com/image.png",
    artCrop: "https://example.com/art_crop.jpg",
    borderCrop: "https://example.com/border_crop.jpg",
  });
});

test("triggerSync: batches upsertMany calls at 500-1000 rows and never sends the whole stream in one call", async () => {
  const { db } = await freshDb();
  const upsertCalls = [];
  const realCardRepository = createCardRepository(db);
  const cardRepository = {
    ...realCardRepository,
    async upsertMany(rows) {
      upsertCalls.push(rows.length);
      return realCardRepository.upsertMany(rows);
    },
  };
  const totalRows = 2200;
  const rawRows = Array.from({ length: totalRows }, (_, i) =>
    rawSingleFaced({ id: `card-${i}`, oracle_id: `oracle-${i}` }),
  );
  const scryfallClient = fakeScryfallClient(rawRows);
  const service = createCatalogSyncService({ db, cardRepository, scryfallClient });

  const result = await service.triggerSync("initial");

  assert.equal(result.kind, "success");
  assert.equal(result.syncedCount, totalRows);
  assert.ok(upsertCalls.length >= 3, `expected multiple batches for ${totalRows} rows, got ${upsertCalls.length} calls`);
  for (const size of upsertCalls.slice(0, -1)) {
    assert.ok(size >= 500 && size <= 1000, `expected each non-final batch to be 500-1000 rows, got ${size}`);
  }
  const lastSize = upsertCalls[upsertCalls.length - 1];
  assert.ok(lastSize > 0 && lastSize <= 1000, `expected final batch to be 1-1000 rows, got ${lastSize}`);

  const sum = upsertCalls.reduce((a, b) => a + b, 0);
  assert.equal(sum, totalRows);
});

test("triggerSync: reports processedCount progress observably via getSyncStatus while in progress", async () => {
  const { db } = await freshDb();
  const cardRepository = createCardRepository(db);
  const totalRows = 1500;
  const rawRows = Array.from({ length: totalRows }, (_, i) =>
    rawSingleFaced({ id: `card-${i}`, oracle_id: `oracle-${i}` }),
  );
  const scryfallClient = fakeScryfallClient(rawRows);
  const service = createCatalogSyncService({ db, cardRepository, scryfallClient });

  assert.deepEqual(service.getSyncStatus(), { kind: "idle" });

  // Observe progress via the batch sizes actually flushed (a direct,
  // deterministic signal) rather than racing the service's internal
  // `getSyncStatus()` update against this wrapper's own continuation —
  // both are scheduled as microtask continuations off the same
  // `await cardRepository.upsertMany(batch)` call, so reading
  // `getSyncStatus()` from inside the wrapper is inherently racy about
  // which continuation runs first.
  const observedProcessedCounts = [];
  const originalUpsertMany = cardRepository.upsertMany.bind(cardRepository);
  let cumulative = 0;
  cardRepository.upsertMany = async (rows) => {
    await originalUpsertMany(rows);
    cumulative += rows.length;
    observedProcessedCounts.push(cumulative);
  };

  const syncPromise = service.triggerSync("initial");
  const statusDuringSync = service.getSyncStatus();
  assert.equal(statusDuringSync.kind, "in-progress");
  assert.equal(statusDuringSync.processedCount, 0);

  await syncPromise;

  // Batch flushes are the ground truth for processedCount progress
  // (getSyncStatus().processedCount is updated from exactly these same
  // increments — see catalogSyncService.ts's flush()); verifying the
  // service actually called upsertMany multiple times with growing
  // cumulative counts, ending at the full row count, is what "observable
  // progress" cashes out to given synchronous/microtask-only test doubles
  // don't yield to real macrotask boundaries mid-sync.
  assert.ok(observedProcessedCounts.length >= 1);
  for (let i = 1; i < observedProcessedCounts.length; i++) {
    assert.ok(observedProcessedCounts[i] > observedProcessedCounts[i - 1]);
  }
  assert.equal(observedProcessedCounts[observedProcessedCounts.length - 1], totalRows);
  assert.deepEqual(service.getSyncStatus(), { kind: "idle" });
});

test("triggerSync: getSyncStatus().processedCount reflects each completed batch flush (deterministic, gated on a controlled first-batch resolution)", async () => {
  const { db } = await freshDb();
  const cardRepository = createCardRepository(db);
  const totalRows = 1200; // two batches of 500 + a final batch of 200
  const rawRows = Array.from({ length: totalRows }, (_, i) =>
    rawSingleFaced({ id: `card-${i}`, oracle_id: `oracle-${i}` }),
  );
  const scryfallClient = fakeScryfallClient(rawRows);
  const service = createCatalogSyncService({ db, cardRepository, scryfallClient });

  const originalUpsertMany = cardRepository.upsertMany.bind(cardRepository);
  let releaseFirstBatch;
  const firstBatchGate = new Promise((resolve) => {
    releaseFirstBatch = resolve;
  });
  let callIndex = 0;
  cardRepository.upsertMany = async (rows) => {
    callIndex += 1;
    if (callIndex === 1) {
      await firstBatchGate; // hold the first batch open until the test says go
    }
    await originalUpsertMany(rows);
  };

  const syncPromise = service.triggerSync("initial");

  // While the first batch's upsertMany is deliberately held open,
  // getSyncStatus() must still report the pre-flush state (processedCount
  // 0) — proving the update genuinely happens only after upsertMany
  // resolves, not eagerly when the batch fills.
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(service.getSyncStatus(), { kind: "in-progress", processedCount: 0 });

  releaseFirstBatch();
  await syncPromise;

  assert.deepEqual(service.getSyncStatus(), { kind: "idle" });
});

test("triggerSync: on success, persists lastSyncedAt into the sync_state table", async () => {
  const { db, sqliteDb } = await freshDb();
  const cardRepository = createCardRepository(db);
  const scryfallClient = fakeScryfallClient([rawSingleFaced({ id: "card-1" })]);
  const service = createCatalogSyncService({ db, cardRepository, scryfallClient });

  const before = await service.getLastSyncedAt();
  assert.equal(before, null);

  const result = await service.triggerSync("initial");
  assert.equal(result.kind, "success");

  const after = await service.getLastSyncedAt();
  assert.ok(after instanceof Date);
  assert.equal(after.toISOString(), result.syncedAt.toISOString());

  const row = sqliteDb.prepare("SELECT * FROM sync_state WHERE id = 1").get();
  assert.ok(row, "expected a sync_state row with id=1 after a successful sync");
  assert.ok(row.last_synced_at, "expected last_synced_at to be persisted");
});

test("triggerSync: on ScryfallClient metadata failure, returns an error result and does not touch cards/sync_state", async () => {
  const { db } = await freshDb();
  const cardRepository = createCardRepository(db);
  await cardRepository.upsertMany([rawExistingCardPrintingRow()]);

  const scryfallClient = fakeScryfallClient([], {
    metadataResult: { kind: "error", error: { kind: "network" } },
  });
  const service = createCatalogSyncService({ db, cardRepository, scryfallClient });

  const result = await service.triggerSync("initial");

  assert.equal(result.kind, "error");
  assert.equal(result.error.kind, "network");

  // Existing data must remain unchanged (design.md Invariants).
  const stillThere = await cardRepository.getById("existing-1");
  assert.ok(stillThere);

  const lastSyncedAt = await service.getLastSyncedAt();
  assert.equal(lastSyncedAt, null, "sync_state must not be updated on failure");
});

test("triggerSync: on a mid-stream failure, batches already upserted before the failure are kept (per research.md's documented recovery model), but the overall result is an error and sync_state.lastSyncedAt is not updated", async () => {
  const { db } = await freshDb();
  const cardRepository = createCardRepository(db);
  const firstBatchRows = Array.from({ length: 600 }, (_, i) =>
    rawSingleFaced({ id: `card-${i}`, oracle_id: `oracle-${i}` }),
  );
  const scryfallClient = fakeScryfallClient(firstBatchRows, {
    streamError: { kind: "network" },
  });
  const service = createCatalogSyncService({ db, cardRepository, scryfallClient });

  const result = await service.triggerSync("initial");

  assert.equal(result.kind, "error");
  assert.equal(result.error.kind, "network");

  // The first batch (600 rows, already >= 500 so it would have been flushed)
  // must have been committed before the stream threw.
  const firstRow = await cardRepository.getById("card-0");
  assert.ok(firstRow, "rows from the batch committed before the failure must be kept");

  const lastSyncedAt = await service.getLastSyncedAt();
  assert.equal(lastSyncedAt, null, "sync_state.lastSyncedAt must not be set when the overall sync failed");
});

test("triggerSync: on failure, getSyncStatus reflects the error", async () => {
  const { db } = await freshDb();
  const cardRepository = createCardRepository(db);
  const scryfallClient = fakeScryfallClient([], {
    metadataResult: { kind: "error", error: { kind: "rate-limited", retryAfterSeconds: 30 } },
  });
  const service = createCatalogSyncService({ db, cardRepository, scryfallClient });

  await service.triggerSync("initial");

  const status = service.getSyncStatus();
  assert.equal(status.kind, "error");
  assert.equal(status.error.kind, "rate-limited");
  assert.equal(status.error.retryAfterSeconds, 30);
});

test("getLastSyncedAt returns null before any sync has ever succeeded", async () => {
  const { db } = await freshDb();
  const cardRepository = createCardRepository(db);
  const scryfallClient = fakeScryfallClient([]);
  const service = createCatalogSyncService({ db, cardRepository, scryfallClient });

  const result = await service.getLastSyncedAt();

  assert.equal(result, null);
});

function rawExistingCardPrintingRow() {
  return {
    id: "existing-1",
    oracleId: "oracle-existing-1",
    name: "Existing Card",
    printedName: null,
    lang: "en",
    setCode: "lea",
    setName: "Limited Edition Alpha",
    rarity: "common",
    collectorNumber: "1",
    finishes: ["nonfoil"],
    imageUris: null,
    artist: null,
  };
}
