import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useCatalogServices } from '../_catalogContext';
import type { CardPrintingRow } from '../../src/catalog/types';

const LANG_LABEL: Record<CardPrintingRow['lang'], string> = {
  en: '英語',
  ja: '日本語',
};

const FINISH_LABEL: Record<string, string> = {
  nonfoil: '非Foil',
  foil: 'Foil',
  etched: 'エッチド',
};

// カード詳細画面 (task 2.5, Requirements 1.2, 1.5, 5.2).
// 所持登録UI自体はtask 3.3で追加される（本タスクは閲覧のみ）。
export default function CardDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { cardRepository } = useCatalogServices();
  const [card, setCard] = useState<CardPrintingRow | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    setCard(undefined);
    cardRepository.getById(id).then((row) => {
      if (!cancelled) setCard(row);
    });
    return () => {
      cancelled = true;
    };
  }, [id, cardRepository]);

  if (card === undefined) {
    return (
      <View style={styles.container}>
        <Text testID="card-detail-loading">読み込み中…</Text>
      </View>
    );
  }

  if (card === null) {
    return (
      <View style={styles.container}>
        <Text testID="card-detail-not-found">カードが見つかりません</Text>
      </View>
    );
  }

  const displayName = card.printedName ?? card.name;

  return (
    <View style={styles.container} testID="card-detail">
      {card.imageUris ? (
        // Requirement 5.2: Scryfallの画像を表示する箇所には常にアーティスト名を併記する。
        <View style={styles.imageBlock}>
          <Image
            testID="card-detail-image"
            source={{ uri: card.imageUris.normal }}
            style={styles.image}
            contentFit="contain"
            cachePolicy="disk"
          />
          {card.artist ? (
            <Text testID="card-detail-artist" style={styles.artist}>
              Illus. {card.artist}
            </Text>
          ) : null}
        </View>
      ) : null}
      <Text testID="card-detail-name" style={styles.name}>
        {displayName}
      </Text>
      <Text style={styles.meta}>{card.rarity}</Text>
      <Text style={styles.meta}>{card.setName}</Text>
      <Text style={styles.meta}>{LANG_LABEL[card.lang]}</Text>
      <Text style={styles.meta}>
        {card.finishes.map((f) => FINISH_LABEL[f] ?? f).join(' / ')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    padding: 16,
  },
  imageBlock: {
    alignItems: 'center',
    marginBottom: 16,
  },
  image: {
    width: 240,
    height: 335,
  },
  artist: {
    fontSize: 12,
    color: '#666666',
    marginTop: 4,
  },
  name: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
    textAlign: 'center',
  },
  meta: {
    fontSize: 14,
    color: '#333333',
    marginBottom: 2,
  },
});
