import { StyleSheet, Text, View } from 'react-native';

// マスターデータ更新操作、エクスポート・インポート、非公式表示 (Req 4, 5, 6) — 実装は task 2.4, 4.3, 5 で追加する
export default function SettingsScreen() {
  return (
    <View style={styles.container}>
      <Text>設定</Text>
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
