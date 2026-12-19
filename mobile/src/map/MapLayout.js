import { useState } from 'react';
import { Platform, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Header, IconButton } from '../components/ui';
import GameMap from './GameMap';
import { colors } from '../theme';
import { mapConfig } from '../config.mjs';

const { gap, attributionHeight } = mapConfig.controls;
// Web draws an attribution strip above the panel; native maps carry their own.
const locateOffset = (Platform.OS === 'web' ? attributionHeight : 0) + gap;

export default function MapLayout({ title, onBack, right, mapProps, onLocate, children }) {
  const [panelHeight, setPanelHeight] = useState(280);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return <View style={styles.screen}>
    <GameMap {...mapProps} bottomPadding={panelHeight} reserveLocate={Boolean(onLocate)} />
    <Header title={title} onBack={onBack} right={right} floating />
    {onLocate && <View style={[styles.locate, { bottom: panelHeight + locateOffset }]}><IconButton name="target" label="現在地を表示" onPress={onLocate} /></View>}
    <View onLayout={event => setPanelHeight(event.nativeEvent.layout.height)} style={[styles.panel, { paddingBottom: Math.max(insets.bottom, 16), maxHeight: height * 0.52 }]}>
      <View style={styles.handle} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">{children}</ScrollView>
    </View>
  </View>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background }, locate: { position: 'absolute', right: 18 },
  panel: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: colors.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  handle: { width: 44, height: 4, borderRadius: 3, backgroundColor: colors.line, alignSelf: 'center', marginVertical: 12 },
  content: { paddingHorizontal: 20, gap: 12, paddingBottom: 4 },
});
