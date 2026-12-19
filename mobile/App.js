import { useCallback, useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import TeamMapFlow from './src/TeamMapFlow';
import { createMockRepository } from './src/repositories/mockRepository.mjs';
import { demoChallenge, demoUser } from './src/config.mjs';
import { createWalkingRouter } from './src/services/walkingRoute.mjs';
import { createMockLocationService } from './src/services/mockLocation.mjs';
import { colors } from './src/theme';
import LaunchSplash from './src/components/LaunchSplash';

// Preview composition. The host supplies authentication, API and navigation.
export default function App() {
  const [repository] = useState(() => createMockRepository());
  const [simulation] = useState(() => createMockLocationService({ router: createWalkingRouter({ headers: Platform.OS === 'web' ? {} : { 'User-Agent': 'TrackMappingPreview/0.1' } }) }));
  useEffect(() => () => simulation.dispose(), [simulation]);
  const [completed, setCompleted] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const chooseChallenge = useCallback(async () => demoChallenge, []);
  const onComplete = useCallback(async () => { setCompleted(true); }, []);
  if (showSplash) {
    return <LaunchSplash onFinish={() => setShowSplash(false)} />;
  }
  return <SafeAreaProvider>
    <View style={styles.viewport}>
      <SafeAreaView edges={['top']} style={styles.app}>
        <StatusBar style="dark" />
        <Text style={styles.preview} accessibilityLiveRegion="polite">{completed ? 'プレビュー · 全地点の到達を確認しました' : `模擬散歩プレビュー · ${demoChallenge.locationName} · GPS不要`}</Text>
        <TeamMapFlow user={demoUser} repository={repository} locationService={simulation} simulation={simulation} onChooseChallenge={chooseChallenge} onComplete={onComplete} />
      </SafeAreaView>
    </View>
  </SafeAreaProvider>;
}
const styles = StyleSheet.create({
  viewport: { flex: 1, backgroundColor: '#E8EDF4', alignItems: 'center' },
  app: { flex: 1, width: '100%', maxWidth: 480, backgroundColor: colors.background },
  preview: { textAlign: 'center', color: colors.muted, fontSize: 10, paddingVertical: 5, backgroundColor: colors.background },
});
