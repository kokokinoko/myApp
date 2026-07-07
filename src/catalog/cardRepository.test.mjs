// Tests for CardRepository (task 2.2).
//
// Exercises the repository against a real SQLite engine so query behavior
// (search substring matching on name/printedName, upsert-vs-insert
// semantics, getById null-handling) is verified against actual SQL, not a
// mock. Since `expo-sqlite` is a native Expo/React Native module that cannot
// load under plain `node --test`, this test wires the SAME repository
// implementation (`createCardRepository`, from cardRepository.ts) to a
// `drizzle-orm/sqlite-proxy` instance backed by Node's built-in `node:sqlite`
// (`DatabaseSync`), applying the actual generated migration SQL
// (src/db/migrations/*.sql) — the same approach `src/db/verifyMigrations.mjs`
// uses for schema verification. Production code (src/db/client.ts) instead
// wires `drizzle-orm/expo-sqlite` against the real `expo-sqlite` driver; both
// share the same schema.ts and both extend `BaseSQLiteDatabase`, so
// `createCardRepository` is exercised here exactly as production uses it,
// only with a different underlying driver.
//
// Run with:
//   node --import ./src/catalog/registerTsResolveHook.mjs --test src/catalog/cardRepository.test.mjs
// (or: npm run catalog:test)
//
// The --import flag registers a small resolve hook (registerTsResolveHook.mjs
// / module.registerHooks()) that lets Node's native TS execution resolve
// cardRepository.ts's extensionless relative imports (../db/schema, ./types)
// at runtime. Those imports are intentionally extensionless in the source
// (matching this project's convention and required by tsconfig.json, which
// does NOT enable `allowImportingTsExtensions` — see cardRepository.ts's
// header comment and registerTsResolveHook.mjs for the full rationale); the
// hook is test-only infrastructure and changes nothing about how tsc
// type-checks or how the real app resolves modules via Metro.

import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { createCardRepository } from "./cardRepository.ts";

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

/**
 * Builds a fresh in-memory `node:sqlite` database with migrations applied,
 * and a Drizzle `sqlite-proxy` instance wired to it via a synchronous
 * proxy callback (node:sqlite's DatabaseSync API is synchronous; the
 * sqlite-proxy callback contract is async, so we just resolve immediately).
 */
async function freshDb() {
  const sqliteDb = new DatabaseSync(":memory:");
  applyMigrations(sqliteDb);

  const db = drizzle(async (sqlText, params, method) => {
    const stmt = sqliteDb.prepare(sqlText);
    if (method === "run") {
      stmt.run(...params);
      return { rows: [] };
    }
    // "all" | "get" | "values": return row objects; drizzle-orm/sqlite-proxy
    // maps these back into the shape the query builder expects.
    const rows = stmt.all(...params).map((row) => Object.values(row));
    return { rows };
  });

  return { db, sqliteDb };
}

// Imports the TS source directly via Node's native TS "type stripping"
// support, matching the precedent set by
// src/scryfall/scryfallClient.test.mjs importing scryfallClient.ts.

function baseRow(overrides = {}) {
  return {
    id: "card-1",
    oracleId: "oracle-1",
    name: "Lightning Bolt",
    printedName: null,
    lang: "en",
    setCode: "lea",
    setName: "Limited Edition Alpha",
    rarity: "common",
    collectorNumber: "1",
    finishes: ["nonfoil"],
    imageUris: {
      small: "https://example.com/small.jpg",
      normal: "https://example.com/normal.jpg",
      large: "https://example.com/large.jpg",
      png: "https://example.com/image.png",
      artCrop: "https://example.com/art_crop.jpg",
      borderCrop: "https://example.com/border_crop.jpg",
    },
    artist: "Christopher Rush",
    ...overrides,
  };
}

test("getById returns null for a non-existent id", async () => {
  const { db } = await freshDb();
  const repo = createCardRepository(db);

  const result = await repo.getById("does-not-exist");

  assert.equal(result, null);
});

test("upsertMany inserts new rows, then getById/search can find them", async () => {
  const { db } = await freshDb();
  const repo = createCardRepository(db);

  await repo.upsertMany([baseRow()]);

  const byId = await repo.getById("card-1");
  assert.deepEqual(byId, baseRow());

  const bySearch = await repo.search({ nameContains: "Lightning", limit: 10, offset: 0 });
  assert.equal(bySearch.length, 1);
  assert.deepEqual(bySearch[0], baseRow());
});

test("upsertMany updates an existing row with the same id (true upsert, not duplicate insert)", async () => {
  const { db } = await freshDb();
  const repo = createCardRepository(db);

  await repo.upsertMany([baseRow({ name: "Lightning Bolt", rarity: "common" })]);
  await repo.upsertMany([
    baseRow({ name: "Lightning Bolt (Reprint Name)", rarity: "rare", printedName: "稲妻" }),
  ]);

  const byId = await repo.getById("card-1");
  assert.equal(byId.name, "Lightning Bolt (Reprint Name)");
  assert.equal(byId.rarity, "rare");
  assert.equal(byId.printedName, "稲妻");

  // Still exactly one row for this id — not a duplicate insert.
  const bySearch = await repo.search({ nameContains: "Lightning", limit: 10, offset: 0 });
  assert.equal(bySearch.length, 1);
});

test("upsertMany with multiple rows inserts new ids and updates existing ids in the same call", async () => {
  const { db } = await freshDb();
  const repo = createCardRepository(db);

  await repo.upsertMany([baseRow({ id: "card-1", name: "Lightning Bolt" })]);

  await repo.upsertMany([
    baseRow({ id: "card-1", name: "Lightning Bolt Updated" }),
    baseRow({ id: "card-2", oracleId: "oracle-2", name: "Counterspell" }),
  ]);

  const card1 = await repo.getById("card-1");
  const card2 = await repo.getById("card-2");
  assert.equal(card1.name, "Lightning Bolt Updated");
  assert.equal(card2.name, "Counterspell");
});

test("search matches by English name substring", async () => {
  const { db } = await freshDb();
  const repo = createCardRepository(db);
  await repo.upsertMany([baseRow({ id: "card-1", name: "Lightning Bolt" })]);

  const results = await repo.search({ nameContains: "ightning Bo", limit: 10, offset: 0 });

  assert.equal(results.length, 1);
  assert.equal(results[0].id, "card-1");
});

test("search matches by Japanese printedName substring (requirement 1.1/1.5: search by English OR Japanese name)", async () => {
  const { db } = await freshDb();
  const repo = createCardRepository(db);
  await repo.upsertMany([
    baseRow({
      id: "card-ja",
      name: "Lightning Bolt",
      printedName: "稲妻",
      lang: "ja",
    }),
  ]);

  const results = await repo.search({ nameContains: "稲妻", limit: 10, offset: 0 });

  assert.equal(results.length, 1);
  assert.equal(results[0].id, "card-ja");
});

test("search does not match unrelated cards", async () => {
  const { db } = await freshDb();
  const repo = createCardRepository(db);
  await repo.upsertMany([
    baseRow({ id: "card-1", name: "Lightning Bolt" }),
    baseRow({ id: "card-2", oracleId: "oracle-2", name: "Counterspell", printedName: null }),
  ]);

  const results = await repo.search({ nameContains: "Counterspell", limit: 10, offset: 0 });

  assert.equal(results.length, 1);
  assert.equal(results[0].id, "card-2");
});

test("search respects limit and offset for pagination", async () => {
  const { db } = await freshDb();
  const repo = createCardRepository(db);
  await repo.upsertMany([
    baseRow({ id: "card-1", name: "Bolt A" }),
    baseRow({ id: "card-2", oracleId: "oracle-2", name: "Bolt B" }),
    baseRow({ id: "card-3", oracleId: "oracle-3", name: "Bolt C" }),
  ]);

  const page1 = await repo.search({ nameContains: "Bolt", limit: 2, offset: 0 });
  const page2 = await repo.search({ nameContains: "Bolt", limit: 2, offset: 2 });

  assert.equal(page1.length, 2);
  assert.equal(page2.length, 1);
});

test("getById/upsertMany round-trip a normal (single-faced) card's already-resolved name/imageUris", async () => {
  const { db } = await freshDb();
  const repo = createCardRepository(db);
  const normalCard = baseRow({ id: "normal-1", name: "Serra Angel" });

  await repo.upsertMany([normalCard]);
  const result = await repo.getById("normal-1");

  assert.equal(result.name, "Serra Angel");
  assert.deepEqual(result.imageUris, normalCard.imageUris);
});

test("getById/upsertMany round-trip a double-faced card's already-resolved (front-face) name/imageUris — resolution itself is CatalogSyncService's job (task 2.3), not CardRepository's", async () => {
  const { db } = await freshDb();
  const repo = createCardRepository(db);
  // Represents what CatalogSyncService would have already resolved from a
  // two-faced card's card_faces[0] before calling upsertMany: flat name and
  // imageUris fields, exactly like a normal card's row shape. CardRepository
  // has no concept of card_faces and never parses it.
  const resolvedDoubleFacedCard = baseRow({
    id: "dfc-1",
    oracleId: "oracle-dfc-1",
    name: "Delver of Secrets", // front face name only (back face discarded upstream)
    imageUris: {
      small: "https://example.com/dfc-front-small.jpg",
      normal: "https://example.com/dfc-front-normal.jpg",
      large: "https://example.com/dfc-front-large.jpg",
      png: "https://example.com/dfc-front.png",
      artCrop: "https://example.com/dfc-front-art_crop.jpg",
      borderCrop: "https://example.com/dfc-front-border_crop.jpg",
    },
  });

  await repo.upsertMany([resolvedDoubleFacedCard]);
  const result = await repo.getById("dfc-1");

  assert.equal(result.name, "Delver of Secrets");
  assert.deepEqual(result.imageUris, resolvedDoubleFacedCard.imageUris);
});

test("upsertMany/getById round-trip a row with null printedName and null imageUris", async () => {
  const { db } = await freshDb();
  const repo = createCardRepository(db);
  const row = baseRow({ id: "card-null", printedName: null, imageUris: null, artist: null });

  await repo.upsertMany([row]);
  const result = await repo.getById("card-null");

  assert.equal(result.printedName, null);
  assert.equal(result.imageUris, null);
  assert.equal(result.artist, null);
});

test("upsertMany with an empty array is a no-op and does not throw", async () => {
  const { db } = await freshDb();
  const repo = createCardRepository(db);

  await repo.upsertMany([]);

  const results = await repo.search({ nameContains: "anything", limit: 10, offset: 0 });
  assert.deepEqual(results, []);
});

test("finishes array round-trips correctly through JSON serialization", async () => {
  const { db } = await freshDb();
  const repo = createCardRepository(db);
  await repo.upsertMany([baseRow({ id: "card-multi-finish", finishes: ["nonfoil", "foil", "etched"] })]);

  const result = await repo.getById("card-multi-finish");

  assert.deepEqual(result.finishes, ["nonfoil", "foil", "etched"]);
});
