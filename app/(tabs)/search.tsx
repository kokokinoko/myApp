import { StyleSheet, Text, View } from 'react-native';

// カード検索・閲覧画面 (Req 1) — 実装は task 2.5 で追加する
export default function SearchScreen() {
  return (
    <View style={styles.container}>
      <Text>検索</Text>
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
