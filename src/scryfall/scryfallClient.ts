// ScryfallClient (task 2.1): a thin fetch wrapper around the Scryfall Bulk
// Data API, providing:
//   1. fetchBulkDataMetadata() — resolves the `all_cards` bulk-data entry's
//      download_uri and updated_at from the `/bulk-data` listing endpoint.
//   2. streamAllCards(downloadUri) — streams the JSONL body at the given URL
//      and yields one parsed row at a time.
//
// Derived from (see src/scryfall/types.ts for the full rationale):
//   - design.md's CatalogSyncService component block (Dependencies:
//     "ScryfallClient — バルクデータのメタデータ取得・ダウンロード") and its
//     sequence diagram "カードマスターデータ初回同期フロー"
//     (fetchBulkDataMetadata() -> streamDownload(download_uri) -> loop JSONL).
//   - research.md's "Scryfallバルクデータの種別とカードオブジェクトのスキーマ"
//     (bulk-data metadata fields) and "対応言語データのフィルタリング戦略"
//     / "大量データのバッチ投入" (streaming read -> row filter -> batch
//     accumulate pipeline; filtering/batching itself is CatalogSyncService's
//     job in task 2.3, not this client's).
//
// Error mapping policy (design.md Error Handling: "ネットワーク・外部サービス
// エラー ... network→再試行案内、rate-limited→待機時間を提示して再試行案内"):
//   - fetch() throwing (DNS/connection failure, timeout) -> { kind: "network" }
//   - HTTP 429                                            -> { kind: "rate-limited", retryAfterSeconds }
//   - other non-2xx HTTP status                           -> { kind: "network" }
//   - malformed JSON / unexpected metadata shape / bad JSONL line
//                                                          -> { kind: "parse-error", message }
//
// fetchBulkDataMetadata returns Result<T, CatalogSyncError> (consistent with
// the Result<T,E> convention used elsewhere in design.md's Service
// Interfaces). streamAllCards is an AsyncGenerator that throws a
// CatalogSyncError value (not a JS Error) on failure — the natural way for a
// generator's `for await` consumer to observe a failure without needing to
// unwrap a Result on every iteration. This mixed style is a deliberate,
// documented choice (see src/scryfall/types.ts).

import type { Result, CatalogSyncError } from "../shared/errors";
import type { AllCardsMetadata, BulkDataEntry } from "./types";

const BULK_DATA_ENDPOINT = "https://api.scryfall.com/bulk-data";
const DEFAULT_RETRY_AFTER_SECONDS = 60;

function ok<T>(value: T): Result<T, CatalogSyncError> {
  return { kind: "ok", value };
}

function err(error: CatalogSyncError): Result<never, CatalogSyncError> {
  return { kind: "error", error };
}

function parseRetryAfterSeconds(response: Response): number {
  const header = response.headers.get("retry-after");
  if (header === null) {
    return DEFAULT_RETRY_AFTER_SECONDS;
  }
  const parsed = Number(header);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return DEFAULT_RETRY_AFTER_SECONDS;
  }
  return parsed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Validates that a raw JSON value looks like a Scryfall bulk-data listing
 * entry, per research.md's documented field list. Returns null if the shape
 * doesn't match (caller treats this as a parse-error).
 */
function asBulkDataEntry(value: unknown): BulkDataEntry | null {
  if (!isRecord(value)) return null;
  const requiredStringFields = [
    "id",
    "uri",
    "type",
    "name",
    "description",
    "download_uri",
    "jsonl_download_uri",
    "content_type",
    "content_encoding",
    "updated_at",
  ] as const;
  for (const field of requiredStringFields) {
    if (typeof value[field] !== "string") return null;
  }
  if (typeof value.size !== "number") return null;
  return value as unknown as BulkDataEntry;
}

/**
 * Fetches the Scryfall `/bulk-data` listing and resolves the `all_cards`
 * entry's download_uri/updated_at (design.md sequence diagram step 1).
 */
export async function fetchBulkDataMetadata(): Promise<
  Result<AllCardsMetadata, CatalogSyncError>
> {
  let response: Response;
  try {
    response = await fetch(BULK_DATA_ENDPOINT);
  } catch {
    return err({ kind: "network" });
  }

  if (response.status === 429) {
    return err({
      kind: "rate-limited",
      retryAfterSeconds: parseRetryAfterSeconds(response),
    });
  }

  if (!response.ok) {
    return err({ kind: "network" });
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (e) {
    return err({
      kind: "parse-error",
      message: `failed to parse bulk-data listing JSON: ${(e as Error).message}`,
    });
  }

  if (!isRecord(body) || !Array.isArray(body.data)) {
    return err({
      kind: "parse-error",
      message: "bulk-data listing response missing expected 'data' array",
    });
  }

  const allCardsRaw = body.data.find(
    (entry) => isRecord(entry) && entry.type === "all_cards",
  );
  const allCardsEntry = asBulkDataEntry(allCardsRaw);
  if (allCardsEntry === null) {
    return err({
      kind: "parse-error",
      message: "bulk-data listing did not contain a valid 'all_cards' entry",
    });
  }

  const updatedAt = new Date(allCardsEntry.updated_at);
  if (Number.isNaN(updatedAt.getTime())) {
    return err({
      kind: "parse-error",
      message: `all_cards entry has an invalid updated_at value: ${allCardsEntry.updated_at}`,
    });
  }

  return ok({
    downloadUri: allCardsEntry.download_uri,
    updatedAt,
  });
}

/**
 * Streams the JSONL body at `downloadUri` and yields one parsed row at a
 * time (design.md sequence diagram: "loop JSONL 1行ずつ"). Throws a
 * CatalogSyncError value on network failure, rate-limiting, or a malformed
 * JSONL line.
 *
 * Row filtering (lang === "en" | "ja") and batch accumulation are explicitly
 * out of scope here — that's CatalogSyncService's responsibility (task 2.3),
 * per research.md's "ストリーミング読込→行フィルタ→バッチ蓄積" pipeline note.
 */
export async function* streamAllCards(
  downloadUri: string,
): AsyncGenerator<unknown, void, void> {
  let response: Response;
  try {
    response = await fetch(downloadUri);
  } catch {
    throw { kind: "network" } satisfies CatalogSyncError;
  }

  if (response.status === 429) {
    throw {
      kind: "rate-limited",
      retryAfterSeconds: parseRetryAfterSeconds(response),
    } satisfies CatalogSyncError;
  }

  if (!response.ok) {
    throw { kind: "network" } satisfies CatalogSyncError;
  }

  if (response.body === null) {
    throw { kind: "network" } satisfies CatalogSyncError;
  }

  const decoder = new TextDecoder();
  let buffer = "";

  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk as Uint8Array, { stream: true });
    let newlineIndex: number;
    while ((newlineIndex = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);
      if (line.length === 0) continue;
      yield parseJsonlLine(line);
    }
  }

  buffer += decoder.decode();
  const trailing = buffer.trim();
  if (trailing.length > 0) {
    yield parseJsonlLine(trailing);
  }
}

function parseJsonlLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch (e) {
    throw {
      kind: "parse-error",
      message: `failed to parse JSONL line: ${(e as Error).message}`,
    } satisfies CatalogSyncError;
  }
}
