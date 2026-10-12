// Catalog services context (task 2.5).
//
// Production wiring decision: CardRepository/CatalogSyncService (tasks 2.2/2.3/2.4)
// are plain factory functions that take an injected Drizzle db instance (see
// cardRepository.ts's header comment on DB injection for testability). This
// task is the first to actually run them against the real app, so a context
// is used to carry the real singleton instances (constructed in
// app/_layout.tsx from src/db/client.ts's real `db`) down to the screens
// that need them (search.tsx, card/[id].tsx), without those screens
// importing src/db/client.ts (and therefore real expo-sqlite) directly —
// that keeps screen components testable under jest-expo by substituting a
// fake `CatalogServices` value via <CatalogServicesContext.Provider> in
// tests, with no native-module dependency anywhere in the component tree
// under test.
//
// Boundary note: kept in app/ (not a new src/catalog/ file) per this task's
// boundary instructions, which prefer co-locating any unavoidable
// data-access helper within app/.
import { createContext, useContext } from "react";
import type { CardRepository } from "../src/catalog/types";
import type { CatalogSyncService } from "../src/catalog/catalogSyncTypes";

export interface CatalogServices {
  cardRepository: CardRepository;
  catalogSyncService: CatalogSyncService;
}

export const CatalogServicesContext = createContext<CatalogServices | null>(null);

/**
 * Reads the CatalogServices provided by app/_layout.tsx. Throws if called
 * outside that provider (programmer error — every screen under the root
 * Stack should be wrapped once migrations succeed).
 */
export function useCatalogServices(): CatalogServices {
  const services = useContext(CatalogServicesContext);
  if (services === null) {
    throw new Error(
      "useCatalogServices() must be used within <CatalogServicesContext.Provider> (wired in app/_layout.tsx after migrations succeed)",
    );
  }
  return services;
}
