import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useCatalogServices } from '../_catalogContext';
import { useSyncGate } from '../_useSyncGate';
import type { CardPrintingRow } from '../../src/catalog/types';

// カード検索・閲覧画面 (task 2.5, Requirements 1.1-1.5, 5.2, 6.2)
const SEARCH_LIMIT = 50;

export default function SearchScreen() {
  const { cardRepository, catalogSyncService } = useCatalogServices();
  const { searchEnabled, status } = useSyncGate(catalogSyncService);
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CardPrintingRow[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  useEffect(() => {
    if (!searchEnabled) return;
    const trimmed = query.trim();
    if (trimmed === '') {
      setResults([]);
      setHasSearched(false);
      return;
    }
    let cancelled = false;
    cardRepository
      .search({ nameContains: trimmed, limit: SEARCH_LIMIT, offset: 0 })
      .then((rows) => {
        if (cancelled) return;
        setResults(rows);
        setHasSearched(true);
      });
    return () => {
      cancelled = true;
    };
  }, [query, searchEnabled, cardRepository]);

  // Requirement 6.2: while the initial catalog sync has not completed, the
  // search input is disabled/hidden and a fetching message is shown instead.
  if (!searchEnabled) {
    return (
      <View style={styles.container}>
        <Text testID="sync-gate-message">
          {status.kind === 'error'
            ? 'カードマスターデータの取得に失敗しました'
            : 'カードマスターデータを取得中です…'}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <TextInput
        testID="search-input"
        style={styles.input}
        placeholder="カード名で検索（英語・日本語）"
        value={query}
        onChangeText={setQuery}
      />
      {hasSearched && results.length === 0 ? (
        <Text testID="search-empty">該当するカードが見つかりません</Text>
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <Pressable
              testID={`search-result-${item.id}`}
              onPress={() => router.push(`/card/${item.id}`)}
              style={styles.resultRow}
            >
              <Text style={styles.resultName}>{item.printedName ?? item.name}</Text>
              <Text style={styles.resultMeta}>
                {item.setName} / {item.rarity}
              </Text>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: 16,
  },
  input: {
    marginHorizontal: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#CCCCCC',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  resultRow: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
  },
  resultName: {
    fontSize: 16,
    fontWeight: '600',
  },
  resultMeta: {
    fontSize: 13,
    color: '#666666',
  },
});
