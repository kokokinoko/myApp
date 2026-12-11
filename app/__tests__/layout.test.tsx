// Root layout migration-gate tests (task 2.5, carried-forward follow-up from
// tasks 1.2/2.4: app/_layout.tsx must call useDatabaseMigrations() and gate
// rendering on its result).
import { render, screen } from '@testing-library/react-native';

const mockUseDatabaseMigrations = jest.fn();

jest.mock('../../src/db/client', () => ({
  db: {},
  useDatabaseMigrations: () => mockUseDatabaseMigrations(),
}));

jest.mock('../../src/catalog/cardRepository', () => ({
  createCardRepository: jest.fn(() => ({
    search: jest.fn(),
    getById: jest.fn(),
    upsertMany: jest.fn(),
  })),
}));

jest.mock('../../src/catalog/catalogSyncService', () => ({
  createCatalogSyncService: jest.fn(() => ({
    triggerSync: jest.fn(),
    checkForUpdates: jest.fn(),
    getLastSyncedAt: jest.fn(),
    getSyncStatus: jest.fn(() => ({ kind: 'idle' })),
  })),
}));

jest.mock('../../src/scryfall/scryfallClient', () => ({
  fetchBulkDataMetadata: jest.fn(),
  streamAllCards: jest.fn(),
}));

jest.mock('expo-router', () => {
  const { Text } = require('react-native');
  return {
    Stack: () => <Text testID="stack-rendered">stack</Text>,
  };
});

// eslint-disable-next-line import/first
import RootLayout from '../_layout';

beforeEach(() => {
  mockUseDatabaseMigrations.mockReset();
});

test('shows a loading state while migrations have not completed', () => {
  mockUseDatabaseMigrations.mockReturnValue({ success: false });

  render(<RootLayout />);

  expect(screen.getByTestId('migration-loading')).toBeTruthy();
  expect(screen.queryByTestId('stack-rendered')).toBeNull();
});

test('shows an error state when migrations fail, without rendering the app', () => {
  mockUseDatabaseMigrations.mockReturnValue({ success: false, error: new Error('boom') });

  render(<RootLayout />);

  expect(screen.getByTestId('migration-error')).toBeTruthy();
  expect(screen.queryByTestId('stack-rendered')).toBeNull();
});

test('renders the app (Stack) once migrations succeed', () => {
  mockUseDatabaseMigrations.mockReturnValue({ success: true });

  render(<RootLayout />);

  expect(screen.getByTestId('stack-rendered')).toBeTruthy();
});
