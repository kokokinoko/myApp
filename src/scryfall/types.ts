// Type contracts for the Scryfall Bulk Data API client (task 2.1).
//
// Derived from design.md's CatalogSyncService component block (Dependencies:
// "ScryfallClient — バルクデータのメタデータ取得・ダウンロード") and the
// "カードマスターデータ初回同期フロー" sequence diagram, which shows:
//   Sync->>Client: fetchBulkDataMetadata()
//   Client-->>Sync: all_cards の download_uri, updated_at
//   Sync->>Client: streamDownload(download_uri)
//   loop JSONL 1行ずつ
//     Client-->>Sync: 1件のカード行
//
// and research.md's "Scryfallバルクデータの種別とカードオブジェクトのスキーマ"
// section, which documents the bulk-data metadata endpoint's fields:
// id, uri, type, name, description, download_uri, jsonl_download_uri, size,
// content_type, content_encoding, updated_at.
//
// design.md does not define a standalone `#### ScryfallClient` interface
// block; this file is the concrete derivation task 2.1 is responsible for
// producing, scoped strictly to metadata-fetch + row-streaming (the
// lang-filter/batch-accumulate pipeline belongs to CatalogSyncService,
// task 2.3, not here).

/**
 * One entry of the Scryfall `/bulk-data` listing response, restricted to the
 * fields research.md documents as relevant. Only the `all_cards` entry is
 * consumed by this client (design.md, research.md: `all_cards` is the only
 * bulk-data type that includes non-English printings).
 */
export interface BulkDataEntry {
  id: string;
  uri: string;
  type: string;
  name: string;
  description: string;
  download_uri: string;
  jsonl_download_uri: string;
  size: number;
  content_type: string;
  content_encoding: string;
  updated_at: string;
}

/**
 * The subset of BulkDataEntry that CatalogSyncService actually needs from
 * `fetchBulkDataMetadata()` (design.md sequence diagram: "all_cards の
 * download_uri, updated_at").
 */
export interface AllCardsMetadata {
  downloadUri: string;
  updatedAt: Date;
}

/**
 * ScryfallClient's public contract (task 2.1).
 *
 * - fetchBulkDataMetadata: fetches the `/bulk-data` listing and resolves the
 *   `all_cards` entry's download_uri/updated_at. Returns a Result so
 *   CatalogSyncService can branch on network/rate-limit/parse-error without
 *   try/catch (consistent with the Result<T,E> convention already used by
 *   CollectionService.upsertEntry and BackupService in design.md).
 * - streamAllCards: streams the JSONL body at the given download URI and
 *   yields one parsed row at a time (design.md: "loop JSONL 1行ずつ").
 *   Implemented as an AsyncGenerator rather than Result-wrapped, because a
 *   generator's per-row failures are more naturally surfaced by throwing
 *   from the `next()` call the caller is already awaiting in its `for await`
 *   loop; CatalogSyncService is expected to wrap its consumption loop in
 *   try/catch and map thrown CatalogSyncError values the same way it would
 *   a Result "error" branch. This mixed style is intentional and documented
 *   here rather than silently inconsistent.
 */
export interface ScryfallClient {
  fetchBulkDataMetadata(): Promise<
    import("../shared/errors").Result<
      AllCardsMetadata,
      import("../shared/errors").CatalogSyncError
    >
  >;
  streamAllCards(downloadUri: string): AsyncGenerator<unknown, void, void>;
}
