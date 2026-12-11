import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
  check,
} from "drizzle-orm/sqlite-core";

/**
 * cards テーブル
 * Scryfallカードマスターデータ（英語・日本語、全版）を保持する。
 * design.md Physical Data Model 準拠。
 */
export const cards = sqliteTable(
  "cards",
  {
    id: text("id").primaryKey(), // Scryfall版UUID
    oracleId: text("oracle_id").notNull(),
    name: text("name").notNull(),
    printedName: text("printed_name"),
    lang: text("lang").notNull(), // "en" | "ja"
    setCode: text("set_code").notNull(),
    setName: text("set_name").notNull(),
    rarity: text("rarity").notNull(),
    collectorNumber: text("collector_number").notNull(),
    finishes: text("finishes").notNull(), // JSON配列文字列: ["nonfoil","foil","etched"]
    imageUris: text("image_uris"), // JSON文字列 or NULL
    artist: text("artist"),
  },
  (table) => [index("cards_oracle_id_idx").on(table.oracleId)],
);

/**
 * collection_entries テーブル
 * 所持カードエントリ（版単位・Foil区分単位・数量）。
 * (card_id, finish) の組み合わせが一意。
 */
export const collectionEntries = sqliteTable(
  "collection_entries",
  {
    id: text("id").primaryKey(), // UUID
    cardId: text("card_id")
      .notNull()
      .references(() => cards.id),
    finish: text("finish").notNull(), // "nonfoil" | "foil" | "etched"
    quantity: integer("quantity").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("collection_entries_card_id_finish_idx").on(
      table.cardId,
      table.finish,
    ),
    check("collection_entries_quantity_check", sql`${table.quantity} > 0`),
  ],
);

/**
 * sync_state テーブル
 * カタログの最終同期状態を保持するシングルトン行（id は常に1）。
 */
export const syncState = sqliteTable("sync_state", {
  id: integer("id").primaryKey(), // 常に1
  lastSyncedAt: text("last_synced_at"),
  remoteUpdatedAt: text("remote_updated_at"),
});
