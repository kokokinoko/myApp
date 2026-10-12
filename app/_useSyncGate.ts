// Initial-sync gating hook (task 2.5, Requirement 6.2).
//
// design.md's CatalogSyncService.getSyncStatus() is a synchronous, non-reactive
// getter (design.md State Management: "SyncStatus（idle/in-progress/error）を
// UIに公開" — no event/subscription contract is specified anywhere in
// design.md for CatalogSyncService). To let the UI react to in-progress ->
// idle/error transitions over time, this hook polls getSyncStatus() on a
// short interval. This is a deliberate, minimal choice given the fixed
// contract (see this task's CONCERNS in the status report) rather than
// inventing a new push-based API on CatalogSyncService, which design.md does
// not define.
//
// Trigger decision: nothing elsewhere in the app currently calls
// `triggerSync("initial")` (confirmed by searching the codebase — see this
// task's CONCERNS). Requirement 6.1 (kick off the first full fetch on first
// launch) is NOT in task 2.5's requirements list (only 6.2, the *gating*
// requirement, is), but without something calling triggerSync("initial") the
// gate in 6.2 would never resolve on a fresh install. This hook therefore
// triggers the initial sync once, the first time it observes
// `getLastSyncedAt() === null` (never synced) and the service is idle —
// kept here rather than in CatalogSyncService itself, since "when to kick
// off the first sync" is a UI-startup concern, not something design.md
// assigns to the service's own responsibilities.
import { useEffect, useRef, useState } from "react";
import type { CatalogSyncService, SyncStatus } from "../src/catalog/catalogSyncTypes";

const POLL_INTERVAL_MS = 300;

export interface SyncGateState {
  /** True once the catalog has completed at least one sync and search may be used. */
  searchEnabled: boolean;
  status: SyncStatus;
}

export function useSyncGate(catalogSyncService: CatalogSyncService): SyncGateState {
  const [status, setStatus] = useState<SyncStatus>(() => catalogSyncService.getSyncStatus());
  const [everSynced, setEverSynced] = useState(false);
  const triggeredInitialSync = useRef(false);

  useEffect(() => {
    let cancelled = false;

    function checkEverSynced(): void {
      catalogSyncService.getLastSyncedAt().then((lastSyncedAt) => {
        if (cancelled) return;
        if (lastSyncedAt !== null) {
          setEverSynced(true);
        } else if (!triggeredInitialSync.current && catalogSyncService.getSyncStatus().kind === "idle") {
          triggeredInitialSync.current = true;
          catalogSyncService.triggerSync("initial");
        }
      });
    }

    checkEverSynced();

    const interval = setInterval(() => {
      if (cancelled) return;
      setStatus(catalogSyncService.getSyncStatus());
      checkEverSynced();
    }, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [catalogSyncService]);

  return {
    status,
    searchEnabled: everSynced && status.kind !== "in-progress",
  };
}
