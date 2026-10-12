// Tests for the initial-sync gating hook (task 2.5, Requirement 6.2).
import { act, renderHook, waitFor } from "@testing-library/react-native";
import { useSyncGate } from "../_useSyncGate";
import type { CatalogSyncService, SyncStatus } from "../../src/catalog/catalogSyncTypes";

function makeFakeCatalogSyncService(initial: {
  lastSyncedAt: Date | null;
  status: SyncStatus;
}): CatalogSyncService & { setStatus(s: SyncStatus): void; triggerSyncCalls: string[] } {
  let lastSyncedAt = initial.lastSyncedAt;
  let status = initial.status;
  const triggerSyncCalls: string[] = [];
  return {
    triggerSyncCalls,
    setStatus(s: SyncStatus) {
      status = s;
    },
    async triggerSync(mode) {
      triggerSyncCalls.push(mode);
      return { kind: "success", syncedCount: 0, syncedAt: new Date() };
    },
    async checkForUpdates() {
      return { kind: "up-to-date" };
    },
    async getLastSyncedAt() {
      return lastSyncedAt;
    },
    getSyncStatus() {
      return status;
    },
  };
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

test("searchEnabled is false and triggerSync('initial') is called when the catalog has never synced", async () => {
  const service = makeFakeCatalogSyncService({ lastSyncedAt: null, status: { kind: "idle" } });

  const { result } = renderHook(() => useSyncGate(service));

  expect(result.current.searchEnabled).toBe(false);

  await waitFor(() => {
    expect(service.triggerSyncCalls).toEqual(["initial"]);
  });
});

test("searchEnabled stays false while a sync is in-progress", async () => {
  const service = makeFakeCatalogSyncService({
    lastSyncedAt: null,
    status: { kind: "in-progress", processedCount: 10 },
  });

  const { result } = renderHook(() => useSyncGate(service));

  await waitFor(() => {
    expect(result.current.status.kind).toBe("in-progress");
  });
  expect(result.current.searchEnabled).toBe(false);
  // Must not re-trigger an initial sync while one is already in progress.
  expect(service.triggerSyncCalls).toEqual([]);
});

test("searchEnabled becomes true once the catalog has a lastSyncedAt and status is idle", async () => {
  const service = makeFakeCatalogSyncService({
    lastSyncedAt: new Date("2026-01-01T00:00:00Z"),
    status: { kind: "idle" },
  });

  const { result } = renderHook(() => useSyncGate(service));

  await waitFor(() => {
    expect(result.current.searchEnabled).toBe(true);
  });
  // Already synced before — must not trigger another initial sync.
  expect(service.triggerSyncCalls).toEqual([]);
});

test("polls getSyncStatus over time so an in-progress -> idle transition is observed without remount", async () => {
  const service = makeFakeCatalogSyncService({
    lastSyncedAt: null,
    status: { kind: "in-progress", processedCount: 0 },
  });

  const { result } = renderHook(() => useSyncGate(service));

  await waitFor(() => {
    expect(result.current.status.kind).toBe("in-progress");
  });

  // Simulate the sync finishing: service now reports idle + a lastSyncedAt.
  service.setStatus({ kind: "idle" });
  (service as unknown as { getLastSyncedAt: () => Promise<Date | null> }).getLastSyncedAt =
    async () => new Date("2026-02-02T00:00:00Z");

  act(() => {
    jest.advanceTimersByTime(1000);
  });

  await waitFor(() => {
    expect(result.current.searchEnabled).toBe(true);
  });
});
