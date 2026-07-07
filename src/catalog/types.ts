// Type contracts for CardRepository (task 2.2).
//
// Copied verbatim from design.md's "Components and Interfaces" > "catalog
// ドメイン" > "#### CardRepository" > "Service Interface" code block. Do not
// add fields or wrap return types beyond what design.md specifies here.
//
// Implementation Notes (design.md, CardRepository): "両面カードの
// `name`/`image_uris`解決ロジックは取り込み時（CatalogSyncService側）で行い、
// CardRepositoryは解決済みの値のみを扱う" — CardPrintingRow therefore has
// flat `name`/`imageUris` fields and no `card_faces`; resolution of
// double-faced cards happens upstream in CatalogSyncService (task 2.3), not
// here.

export interface CardSearchQuery {
  nameContains: string;
  limit: number;
  offset: number;
}

export interface CardPrintingRow {
  id: string;
  oracleId: string;
  name: string;
  printedName: string | null;
  lang: "en" | "ja";
  setCode: string;
  setName: string;
  rarity: string;
  collectorNumber: string;
  finishes: Array<"nonfoil" | "foil" | "etched">;
  imageUris: {
    small: string;
    normal: string;
    large: string;
    png: string;
    artCrop: string;
    borderCrop: string;
  } | null;
  artist: string | null;
}

/**
 * CardRepository's public contract (design.md, CardRepository Service
 * Interface, verbatim signatures — plain Promise<T>, no Result<T,E> wrapping).
 */
export interface CardRepository {
  search(query: CardSearchQuery): Promise<CardPrintingRow[]>;
  getById(id: string): Promise<CardPrintingRow | null>;
  upsertMany(rows: CardPrintingRow[]): Promise<void>;
}
