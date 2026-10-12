// Card detail screen tests (task 2.5, Requirements 1.2, 1.5, 5.2).
import { render, screen, waitFor } from '@testing-library/react-native';
import CardDetailScreen from '../card/[id]';
import { CatalogServicesContext } from '../_catalogContext';
import type { CardPrintingRow } from '../../src/catalog/types';
import type { CardRepository } from '../../src/catalog/types';
import type { CatalogSyncService } from '../../src/catalog/catalogSyncTypes';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'card-1' }),
}));

function makeFakeCardRepository(rows: CardPrintingRow[]): CardRepository {
  return {
    async search() {
      return [];
    },
    async getById(id) {
      return rows.find((r) => r.id === id) ?? null;
    },
    async upsertMany() {},
  };
}

function makeFakeCatalogSyncService(): CatalogSyncService {
  return {
    async triggerSync() {
      return { kind: 'success', syncedCount: 0, syncedAt: new Date() };
    },
    async checkForUpdates() {
      return { kind: 'up-to-date' };
    },
    async getLastSyncedAt() {
      return new Date();
    },
    getSyncStatus() {
      return { kind: 'idle' };
    },
  };
}

const sampleCard: CardPrintingRow = {
  id: 'card-1',
  oracleId: 'oracle-1',
  name: 'Lightning Bolt',
  printedName: '稲妻',
  lang: 'ja',
  setCode: 'neo',
  setName: 'Kamigawa: Neon Dynasty',
  rarity: 'common',
  collectorNumber: '142',
  finishes: ['nonfoil', 'foil'],
  imageUris: {
    small: 'https://example.com/small.jpg',
    normal: 'https://example.com/normal.jpg',
    large: 'https://example.com/large.jpg',
    png: 'https://example.com/image.png',
    artCrop: 'https://example.com/art.jpg',
    borderCrop: 'https://example.com/border.jpg',
  },
  artist: 'Christopher Rush',
};

function renderDetailScreen(rows: CardPrintingRow[]) {
  const cardRepository = makeFakeCardRepository(rows);
  const catalogSyncService = makeFakeCatalogSyncService();
  render(
    <CatalogServicesContext.Provider value={{ cardRepository, catalogSyncService }}>
      <CardDetailScreen />
    </CatalogServicesContext.Provider>,
  );
}

test('Requirement 1.2/1.5: shows printedName-first display, rarity, set, language, and finishes', async () => {
  renderDetailScreen([sampleCard]);

  await waitFor(() => {
    expect(screen.getByTestId('card-detail')).toBeTruthy();
  });

  expect(screen.getByText('稲妻')).toBeTruthy();
  expect(screen.getByText(/common/)).toBeTruthy();
  expect(screen.getByText(/Kamigawa: Neon Dynasty/)).toBeTruthy();
  expect(screen.getByText(/日本語/)).toBeTruthy();
  expect(screen.getByText(/非Foil \/ Foil/)).toBeTruthy();
});

test('Requirement 5.2: artist name is always shown alongside the card image', async () => {
  renderDetailScreen([sampleCard]);

  await waitFor(() => {
    expect(screen.getByTestId('card-detail-image')).toBeTruthy();
  });

  expect(screen.getByText(/Christopher Rush/)).toBeTruthy();
});

test('an unknown card id shows a not-found message instead of crashing', async () => {
  renderDetailScreen([]);

  await waitFor(() => {
    expect(screen.getByTestId('card-detail-not-found')).toBeTruthy();
  });
});
