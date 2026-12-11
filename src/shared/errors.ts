// Shared discriminated-union error types and the generic Result<T, E> wrapper,
// as defined verbatim in design.md's "Components and Interfaces" Service
// Interface code blocks for CatalogSyncService, CollectionService, and
// BackupService.
//
// Task 1.3: these types are the authoritative contract that later tasks
// (2.x CatalogSyncService, 3.x CollectionService, 4.x BackupService) import
// and depend on.

/**
 * Generic result wrapper used across all Service interfaces in design.md.
 * `Result<T, E> = { kind: "ok"; value: T } | { kind: "error"; error: E }`
 */
export type Result<T, E> =
  | { kind: "ok"; value: T }
  | { kind: "error"; error: E };

/**
 * CatalogSyncService error union (design.md, CatalogSyncService Service Interface).
 */
export type CatalogSyncError =
  | { kind: "network" }
  | { kind: "rate-limited"; retryAfterSeconds: number }
  | { kind: "parse-error"; message: string };

/**
 * CollectionService error union (design.md, CollectionService Service Interface).
 */
export type CollectionValidationError =
  | { kind: "invalid-quantity" }
  | { kind: "card-not-found" };

/**
 * BackupService error union (design.md, BackupService Service Interface).
 */
export type BackupError =
  | { kind: "invalid-format" }
  | { kind: "corrupted-file" }
  | { kind: "io-error" };
