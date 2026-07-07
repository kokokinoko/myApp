import { StyleSheet, Text, View } from 'react-native';

// 所持コレクション一覧・検索画面 (Req 3) — 実装は task 3.4 で追加する
export default function CollectionScreen() {
  return (
    <View style={styles.container}>
      <Text>コレクション</Text>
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
