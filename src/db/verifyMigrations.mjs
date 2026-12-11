// Verification script for task 1.2 (Drizzle schema + SQLite migration bootstrap).
//
// This does NOT re-implement the schema; it executes the actual generated
// Drizzle migration SQL (src/db/migrations/0000_*.sql) against a real SQLite
// engine (Node's built-in `node:sqlite`) and asserts that:
//   1. All 3 tables from design.md's Physical Data Model exist and are queryable
//      (cards, collection_entries, sync_state)
//   2. The UNIQUE index on collection_entries(card_id, finish) exists and is enforced
//   3. The CHECK(quantity > 0) constraint is enforced
//
// Run with: node --test src/db/verifyMigrations.mjs
// (or: npm run db:verify)

import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(__dirname, "migrations");

function loadMigrationSqlFiles() {
  return readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(path.join(migrationsDir, f), "utf8"));
}

function applyMigrations(db) {
  const files = loadMigrationSqlFiles();
  assert.ok(files.length > 0, "expected at least one generated .sql migration file");
  for (const sqlContent of files) {
    const statements = sqlContent
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const statement of statements) {
      db.exec(statement);
    }
  }
}

function freshDb() {
  const db = new DatabaseSync(":memory:");
  return db;
}

test("before migration: cards table does not exist (RED phase baseline)", () => {
  const db = freshDb();
  assert.throws(() => {
    db.prepare("SELECT * FROM cards").all();
  }, /no such table: cards/);
  db.close();
});

test("after migration: all 3 tables exist and are queryable", () => {
  const db = freshDb();
  applyMigrations(db);

  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all()
    .map((r) => r.name);

  assert.deepEqual(tables, ["cards", "collection_entries", "sync_state"]);

  // Queryable: each table accepts a SELECT with no error.
  assert.deepEqual(db.prepare("SELECT * FROM cards").all(), []);
  assert.deepEqual(db.prepare("SELECT * FROM collection_entries").all(), []);
  assert.deepEqual(db.prepare("SELECT * FROM sync_state").all(), []);

  db.close();
});

test("after migration: cards table has the columns from design.md Physical Data Model", () => {
  const db = freshDb();
  applyMigrations(db);

  const columns = db
    .prepare("PRAGMA table_info(cards)")
    .all()
    .map((c) => c.name)
    .sort();

  assert.deepEqual(columns, [
    "artist",
    "collector_number",
    "finishes",
    "id",
    "image_uris",
    "lang",
    "name",
    "oracle_id",
    "printed_name",
    "rarity",
    "set_code",
    "set_name",
  ]);

  db.close();
});

test("after migration: (card_id, finish) unique index exists on collection_entries", () => {
  const db = freshDb();
  applyMigrations(db);

  const indexes = db
    .prepare("PRAGMA index_list(collection_entries)")
    .all();
  const uniqueIndex = indexes.find(
    (i) => i.name === "collection_entries_card_id_finish_idx",
  );
  assert.ok(uniqueIndex, "expected collection_entries_card_id_finish_idx to exist");
  assert.equal(uniqueIndex.unique, 1);

  const indexColumns = db
    .prepare("PRAGMA index_info(collection_entries_card_id_finish_idx)")
    .all()
    .map((c) => c.name);
  assert.deepEqual(indexColumns, ["card_id", "finish"]);

  db.close();
});

test("after migration: (card_id, finish) uniqueness is enforced on insert", () => {
  const db = freshDb();
  applyMigrations(db);

  db.exec(`
    INSERT INTO cards (id, oracle_id, name, lang, set_code, set_name, rarity, collector_number, finishes)
    VALUES ('card-1', 'oracle-1', 'Lightning Bolt', 'en', 'lea', 'Limited Edition Alpha', 'common', '1', '["nonfoil"]');
  `);
  db.exec(`
    INSERT INTO collection_entries (id, card_id, finish, quantity, created_at, updated_at)
    VALUES ('entry-1', 'card-1', 'nonfoil', 4, '2026-07-07T00:00:00Z', '2026-07-07T00:00:00Z');
  `);

  assert.throws(() => {
    db.exec(`
      INSERT INTO collection_entries (id, card_id, finish, quantity, created_at, updated_at)
      VALUES ('entry-2', 'card-1', 'nonfoil', 1, '2026-07-07T00:00:00Z', '2026-07-07T00:00:00Z');
    `);
  }, /UNIQUE constraint failed/);

  // Different finish for the same card is allowed (design.md: distinct entry per finish).
  db.exec(`
    INSERT INTO collection_entries (id, card_id, finish, quantity, created_at, updated_at)
    VALUES ('entry-3', 'card-1', 'foil', 2, '2026-07-07T00:00:00Z', '2026-07-07T00:00:00Z');
  `);
  const rows = db.prepare("SELECT * FROM collection_entries ORDER BY id").all();
  assert.equal(rows.length, 2);

  db.close();
});

test("after migration: CHECK(quantity > 0) is enforced", () => {
  const db = freshDb();
  applyMigrations(db);

  db.exec(`
    INSERT INTO cards (id, oracle_id, name, lang, set_code, set_name, rarity, collector_number, finishes)
    VALUES ('card-1', 'oracle-1', 'Lightning Bolt', 'en', 'lea', 'Limited Edition Alpha', 'common', '1', '["nonfoil"]');
  `);

  assert.throws(() => {
    db.exec(`
      INSERT INTO collection_entries (id, card_id, finish, quantity, created_at, updated_at)
      VALUES ('entry-1', 'card-1', 'nonfoil', 0, '2026-07-07T00:00:00Z', '2026-07-07T00:00:00Z');
    `);
  }, /CHECK constraint failed/);

  db.close();
});

test("after migration: sync_state singleton row is insertable and queryable", () => {
  const db = freshDb();
  applyMigrations(db);

  db.exec(`
    INSERT INTO sync_state (id, last_synced_at, remote_updated_at)
    VALUES (1, '2026-07-07T00:00:00Z', '2026-07-06T12:00:00Z');
  `);
  const row = db.prepare("SELECT * FROM sync_state WHERE id = 1").get();
  assert.equal(row.last_synced_at, "2026-07-07T00:00:00Z");

  db.close();
});
