import { StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';

// カード詳細・所持登録/編集画面 (Req 1, 2) — 実装は task 2.5, 3.3 で追加する
export default function CardDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();

  return (
    <View style={styles.container}>
      <Text>カード詳細: {id}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
