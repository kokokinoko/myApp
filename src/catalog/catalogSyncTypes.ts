// Type contracts for CatalogSyncService (task 2.3).
//
// Copied verbatim from design.md's "Components and Interfaces" > "catalog
// ドメイン" > "#### CatalogSyncService" > "Service Interface" code block,
// except that `CatalogSyncError` itself is NOT redefined here — design.md's
// inline `CatalogSyncError` union is byte-for-byte identical to the one
// already defined in `src/shared/errors.ts` (task 1.3), and the task
// instructions explicitly say to reuse that shared type rather than
// redefine it. `SyncResult` below references the shared type.

import type { CatalogSyncError } from "../shared/errors";

export type SyncMode = "initial" | "manual" | "background";

export type SyncResult =
  | { kind: "success"; syncedCount: number; syncedAt: Date }
  | { kind: "error"; error: CatalogSyncError };

export type UpdateCheckResult =
  | { kind: "up-to-date" }
  | { kind: "update-available"; remoteUpdatedAt: Date };

export type SyncStatus =
  | { kind: "idle" }
  | { kind: "in-progress"; processedCount: number }
  | { kind: "error"; error: CatalogSyncError };

/**
 * CatalogSyncService's public contract (design.md, CatalogSyncService
 * Service Interface, verbatim signatures).
 *
 * Note on scope (per task 2.3 vs 2.4 boundary, spelled out in the task
 * brief): this task fully implements `triggerSync`, `getSyncStatus`, and
 * `getLastSyncedAt`. `checkForUpdates()` is declared here to match the
 * interface shape, but its 24-hour auto-update-check logic is task 2.4's
 * responsibility to build out; this task provides a minimal, honestly-
 * scoped implementation (see catalogSyncService.ts).
 */
export interface CatalogSyncService {
  triggerSync(mode: SyncMode): Promise<SyncResult>;
  checkForUpdates(): Promise<UpdateCheckResult>;
  getLastSyncedAt(): Promise<Date | null>;
  getSyncStatus(): SyncStatus;
}
