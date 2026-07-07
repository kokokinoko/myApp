import { Tabs } from 'expo-router';

export default function TabsLayout() {
  return (
    <Tabs>
      <Tabs.Screen name="search" options={{ title: '検索' }} />
      <Tabs.Screen name="collection" options={{ title: 'コレクション' }} />
      <Tabs.Screen name="settings" options={{ title: '設定' }} />
    </Tabs>
  );
}
