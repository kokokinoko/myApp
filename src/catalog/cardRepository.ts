// CardRepository (task 2.2): search/getById/upsertMany over the `cards`
// table, per design.md's "Components and Interfaces" > "catalog ドメイン" >
// "#### CardRepository" component block.
//
// Scope boundary (design.md, CardRepository "Implementation Notes"):
// "両面カードの`name`/`image_uris`解決ロジックは取り込み時（CatalogSyncService
// 側）で行い、CardRepositoryは解決済みの値のみを扱う" — this repository does
// NOT parse `card_faces`. By the time a CardPrintingRow reaches
// `upsertMany`, its `name`/`imageUris` are already the resolved, flat values
// (CatalogSyncService's job, task 2.3). This file only persists/queries
// already-flat rows.
//
// DB injection: to keep this module testable under plain `node --test`
// (expo-sqlite is a native Expo/React Native module that cannot load outside
// the Expo runtime), CardRepository is a factory that accepts any Drizzle
// SQLite database instance typed against the shared `schema.ts`. Production
// code wires the real `db` from `src/db/client.ts` (drizzle-orm/expo-sqlite,
// 'sync' result kind); tests wire a `drizzle-orm/sqlite-proxy` ('async'
// result kind) instance backed by Node's built-in `node:sqlite`, applying the
// same generated migration SQL that `src/db/verifyMigrations.mjs` uses. Both
// drivers extend `BaseSQLiteDatabase` over the same schema, so a single
// implementation works against either.
//
// Note on this file's imports: `../db/schema` and `./types` are intentionally
// extensionless (no `.ts` suffix), matching this project's convention and
// required for `tsc --noEmit` to pass (tsconfig.json does not enable
// `allowImportingTsExtensions`). Node's native TS execution needs an explicit
// extension to resolve a relative specifier at runtime, so
// cardRepository.test.mjs registers a small test-only resolve hook
// (see registerTsResolveHook.mjs) rather than this production file adding
// `.ts` suffixes tsc would reject.

import { eq, like, or, sql } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { cards } from "../db/schema";
import * as schema from "../db/schema";
import type { CardPrintingRow, CardRepository, CardSearchQuery } from "./types";

// `excluded.<column>` reference for ON CONFLICT DO UPDATE SET clauses.
// Drizzle doesn't export a typed helper for `excluded.*`, so this builds the
// raw SQL fragment referencing the column name as stored in the DB (snake_case).
function excluded(column: string) {
  return sql.raw(`excluded.${column}`);
}

/**
 * The minimal Drizzle database shape CardRepository depends on: any driver
 * ('sync' or 'async' result kind) wired against the shared schema. This
 * covers both `drizzle-orm/expo-sqlite` (production) and
 * `drizzle-orm/sqlite-proxy` (tests, see cardRepository.test.mjs).
 */
export type CatalogDb = BaseSQLiteDatabase<
  "sync" | "async",
  unknown,
  typeof schema
>;

type CardsRow = typeof cards.$inferSelect;
type CardsInsert = typeof cards.$inferInsert;

function toCardPrintingRow(row: CardsRow): CardPrintingRow {
  return {
    id: row.id,
    oracleId: row.oracleId,
    name: row.name,
    printedName: row.printedName,
    lang: row.lang as "en" | "ja",
    setCode: row.setCode,
    setName: row.setName,
    rarity: row.rarity,
    collectorNumber: row.collectorNumber,
    finishes: JSON.parse(row.finishes) as Array<"nonfoil" | "foil" | "etched">,
    imageUris: row.imageUris === null ? null : JSON.parse(row.imageUris),
    artist: row.artist,
  };
}

function toCardsInsert(row: CardPrintingRow): CardsInsert {
  return {
    id: row.id,
    oracleId: row.oracleId,
    name: row.name,
    printedName: row.printedName,
    lang: row.lang,
    setCode: row.setCode,
    setName: row.setName,
    rarity: row.rarity,
    collectorNumber: row.collectorNumber,
    finishes: JSON.stringify(row.finishes),
    imageUris: row.imageUris === null ? null : JSON.stringify(row.imageUris),
    artist: row.artist,
  };
}

/**
 * Creates a CardRepository backed by the given Drizzle database instance.
 * See `CatalogDb` above for why the db is injected rather than imported
 * directly from `src/db/client.ts`.
 */
export function createCardRepository(db: CatalogDb): CardRepository {
  return {
    async search(query: CardSearchQuery): Promise<CardPrintingRow[]> {
      const pattern = `%${query.nameContains}%`;
      const rows = await db
        .select()
        .from(cards)
        .where(or(like(cards.name, pattern), like(cards.printedName, pattern)))
        .limit(query.limit)
        .offset(query.offset);
      return rows.map(toCardPrintingRow);
    },

    async getById(id: string): Promise<CardPrintingRow | null> {
      const rows = await db
        .select()
        .from(cards)
        .where(eq(cards.id, id))
        .limit(1);
      const row = rows[0];
      return row === undefined ? null : toCardPrintingRow(row);
    },

    async upsertMany(rows: CardPrintingRow[]): Promise<void> {
      if (rows.length === 0) return;
      const values = rows.map(toCardsInsert);
      await db
        .insert(cards)
        .values(values)
        .onConflictDoUpdate({
          target: cards.id,
          set: {
            oracleId: excluded("oracle_id"),
            name: excluded("name"),
            printedName: excluded("printed_name"),
            lang: excluded("lang"),
            setCode: excluded("set_code"),
            setName: excluded("set_name"),
            rarity: excluded("rarity"),
            collectorNumber: excluded("collector_number"),
            finishes: excluded("finishes"),
            imageUris: excluded("image_uris"),
            artist: excluded("artist"),
          },
        });
    },
  };
}
