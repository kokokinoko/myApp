import { useMemo } from 'react';
import { Stack } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { db, useDatabaseMigrations } from '../src/db/client';
import { createCardRepository } from '../src/catalog/cardRepository';
import { createCatalogSyncService } from '../src/catalog/catalogSyncService';
import { fetchBulkDataMetadata, streamAllCards } from '../src/scryfall/scryfallClient';
import { CatalogServicesContext } from './_catalogContext';

// Root layout (task 2.5): applies bundled Drizzle migrations (src/db/client.ts,
// task 1.2) before rendering anything else, per the explicit follow-up noted
// in tasks.md's Implementation Notes ("1.2: app/_layout.tsxへの
// useDatabaseMigrations()配線はタスク2.5へ委譲"). Also constructs the real
// CatalogServices (CardRepository + CatalogSyncService, wired to the real
// expo-sqlite-backed db and the real Scryfall client) and provides them to
// the screen tree via CatalogServicesContext.
export default function RootLayout() {
  const migrations = useDatabaseMigrations();

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const services = useMemo(() => {
    const cardRepository = createCardRepository(db);
    const catalogSyncService = createCatalogSyncService({
      db,
      cardRepository,
      scryfallClient: { fetchBulkDataMetadata, streamAllCards },
    });
    return { cardRepository, catalogSyncService };
  }, []);

  if (migrations.error) {
    return (
      <View style={styles.container}>
        <Text testID="migration-error">データベースの初期化に失敗しました</Text>
      </View>
    );
  }

  if (!migrations.success) {
    return (
      <View style={styles.container}>
        <Text testID="migration-loading">準備中…</Text>
      </View>
    );
  }

  return (
    <CatalogServicesContext.Provider value={services}>
      <Stack screenOptions={{ headerShown: false }} />
    </CatalogServicesContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
