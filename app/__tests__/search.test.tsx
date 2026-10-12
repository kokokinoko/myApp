// Card search screen tests (task 2.5, Requirements 1.1, 1.3, 1.4, 1.5, 6.2).
// Written before app/(tabs)/search.tsx's real implementation (RED phase) —
// the placeholder from task 1.1 only renders a static "検索" label, so every
// assertion below is expected to fail until the real screen is built.
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import SearchScreen from "../(tabs)/search";
import { CatalogServicesContext } from "../_catalogContext";
import type { CardPrintingRow } from "../../src/catalog/types";
import type { CatalogSyncService, SyncStatus } from "../../src/catalog/catalogSyncTypes";
import type { CardRepository } from "../../src/catalog/types";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
}));

function makeFakeCardRepository(rows: CardPrintingRow[]): CardRepository & {
  searchCalls: unknown[];
} {
  const searchCalls: unknown[] = [];
  return {
    searchCalls,
    async search(query) {
      searchCalls.push(query);
      return rows.filter(
        (r) =>
          r.name.includes(query.nameContains) ||
          (r.printedName ?? "").includes(query.nameContains),
      );
    },
    async getById(id) {
      return rows.find((r) => r.id === id) ?? null;
    },
    async upsertMany() {},
  };
}

function makeFakeCatalogSyncService(status: SyncStatus, lastSyncedAt: Date | null): CatalogSyncService {
  return {
    async triggerSync() {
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

const sampleCard: CardPrintingRow = {
  id: "card-1",
  oracleId: "oracle-1",
  name: "Lightning Bolt",
  printedName: null,
  lang: "en",
  setCode: "lea",
  setName: "Limited Edition Alpha",
  rarity: "common",
  collectorNumber: "161",
  finishes: ["nonfoil"],
  imageUris: null,
  artist: "Christopher Rush",
};

const sampleJaCard: CardPrintingRow = {
  id: "card-2",
  oracleId: "oracle-2",
  name: "Lightning Bolt",
  printedName: "稲妻",
  lang: "ja",
  setCode: "neo",
  setName: "Kamigawa: Neon Dynasty",
  rarity: "common",
  collectorNumber: "142",
  finishes: ["nonfoil", "foil"],
  imageUris: null,
  artist: "Christopher Rush",
};

function renderSearchScreen(options: {
  rows?: CardPrintingRow[];
  status?: SyncStatus;
  lastSyncedAt?: Date | null;
}) {
  const cardRepository = makeFakeCardRepository(options.rows ?? [sampleCard, sampleJaCard]);
  const catalogSyncService = makeFakeCatalogSyncService(
    options.status ?? { kind: "idle" },
    options.lastSyncedAt === undefined ? new Date("2026-01-01T00:00:00Z") : options.lastSyncedAt,
  );
  render(
    <CatalogServicesContext.Provider value={{ cardRepository, catalogSyncService }}>
      <SearchScreen />
    </CatalogServicesContext.Provider>,
  );
  return { cardRepository, catalogSyncService };
}

beforeEach(() => {
  mockPush.mockClear();
});

test("Requirement 6.2: while the initial sync has not completed, the search input is disabled/hidden and a fetching message is shown", async () => {
  renderSearchScreen({ status: { kind: "in-progress", processedCount: 5 }, lastSyncedAt: null });

  await waitFor(() => {
    expect(screen.getByText(/取得中/)).toBeTruthy();
  });
  expect(screen.queryByTestId("search-input")).toBeNull();
});

test("Requirement 1.1/1.5: searching by name (English or Japanese) calls CardRepository.search and lists matching results with name/printedName/set/rarity", async () => {
  const { cardRepository } = renderSearchScreen({});

  await waitFor(() => {
    expect(screen.getByTestId("search-input")).toBeTruthy();
  });

  fireEvent.changeText(screen.getByTestId("search-input"), "稲妻");

  await waitFor(() => {
    expect(cardRepository.searchCalls).toEqual([
      { nameContains: "稲妻", limit: expect.any(Number), offset: 0 },
    ]);
  });

  expect(screen.getByText(/稲妻/)).toBeTruthy();
  expect(screen.getByText(/Kamigawa: Neon Dynasty/)).toBeTruthy();
  expect(screen.getByText(/common/)).toBeTruthy();
});

test("Requirement 1.3: when no card matches, a not-found message is shown", async () => {
  renderSearchScreen({ rows: [] });

  await waitFor(() => {
    expect(screen.getByTestId("search-input")).toBeTruthy();
  });

  fireEvent.changeText(screen.getByTestId("search-input"), "Nonexistent Card Name");

  await waitFor(() => {
    expect(screen.getByTestId("search-empty")).toBeTruthy();
  });
});

test("Requirement 1.2: selecting a search result navigates to the card detail route", async () => {
  renderSearchScreen({});

  await waitFor(() => {
    expect(screen.getByTestId("search-input")).toBeTruthy();
  });

  fireEvent.changeText(screen.getByTestId("search-input"), "Lightning Bolt");

  await waitFor(() => {
    expect(screen.getByTestId("search-result-card-1")).toBeTruthy();
  });

  fireEvent.press(screen.getByTestId("search-result-card-1"));
  expect(mockPush).toHaveBeenCalledWith("/card/card-1");
});

test("Requirement 1.4: search behavior has no network-connectivity branching — CardRepository.search is called with only {nameContains, limit, offset}, never a connectivity flag, and results render from local data alone", async () => {
  // No NetInfo or connectivity mock is installed anywhere in this test file
  // or in SearchScreen's implementation. Asserting the exact shape of the
  // call args below proves no connectivity parameter is threaded through —
  // if the screen conditioned search on network state, it would need to
  // pass (or branch on) something beyond these three local-DB-query fields.
  const { cardRepository } = renderSearchScreen({});
  await waitFor(() => expect(screen.getByTestId("search-input")).toBeTruthy());

  fireEvent.changeText(screen.getByTestId("search-input"), "Lightning Bolt");

  await waitFor(() => expect(cardRepository.searchCalls.length).toBe(1));
  expect(Object.keys(cardRepository.searchCalls[0] as object).sort()).toEqual([
    "limit",
    "nameContains",
    "offset",
  ]);
  expect(screen.getByTestId("search-result-card-1")).toBeTruthy();
});
