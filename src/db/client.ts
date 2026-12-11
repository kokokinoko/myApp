import { openDatabaseSync } from "expo-sqlite";
import { drizzle } from "drizzle-orm/expo-sqlite";
import { useMigrations } from "drizzle-orm/expo-sqlite/migrator";
import migrations from "./migrations/migrations";
import * as schema from "./schema";

export const DATABASE_NAME = "mtg-collection-tracker.db";

// enableChangeListener: true is required for useLiveQuery to re-render on
// data changes (see research.md "Expoにおけるローカル永続化とライブクエリ").
export const expoDb = openDatabaseSync(DATABASE_NAME, {
  enableChangeListener: true,
});

export const db = drizzle(expoDb, { schema });

/**
 * React hook that applies bundled Drizzle migrations at app startup.
 * Returns the migration state ({ success, error }) so callers (e.g. the
 * root layout) can gate the UI until migrations have completed.
 */
export function useDatabaseMigrations() {
  return useMigrations(db, migrations);
}
