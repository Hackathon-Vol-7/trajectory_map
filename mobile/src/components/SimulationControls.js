import { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { Button, Message } from './ui';
import { colors } from '../theme';

export default function SimulationControls({ simulation, state, pin, number, disabled }) {
  const [open, setOpen] = useState(false);
  return <View style={styles.box}>
    <View style={styles.row}><Text style={styles.title}>模擬散歩</Text>
      <Button label={`速度 ${state.speed}倍`} variant="ghost" onPress={simulation.cycleSpeed} style={styles.small} />
    </View>
    <Text style={styles.hint}>紫破線: お手本 ／ 青: 徒歩経路 ／ 緑: 歩行済み</Text>
    {Boolean(state.notice) && <Text style={styles.hint}>{state.notice}</Text>}
    {state.loading && <Text style={styles.hint}>経路を取得中…</Text>}
    <Message>{state.error}</Message>
    <Button label={state.loading ? '経路取得をキャンセル' : state.walking ? '一時停止' : `ピン${number}へ歩く`} variant="secondary"
      disabled={disabled} onPress={() => (state.walking || state.loading) ? simulation.stop() : simulation.walkTo(pin)} style={styles.small} />
    {open && <View style={styles.details}>
      <Text style={styles.hint}>道路に沿って移動。到着したらチェックイン。</Text>
      <Text style={styles.hint}>経路検索時に選択した座標を外部サービスへ送ります。</Text>
      <Text accessibilityRole="link" onPress={() => Linking.openURL('https://routing.openstreetmap.de/about.html')} style={styles.hint}>経路: FOSSGIS / OSRM・© OpenStreetMap contributors</Text>
      <Text accessibilityRole="link" onPress={() => Linking.openURL('https://www.openstreetmap.org/fixthemap')} style={styles.hint}>地図を修正</Text>
    </View>}
    <Text accessibilityRole="button" accessibilityLabel={open ? '模擬散歩の説明を閉じる' : '模擬散歩の説明を表示'} onPress={() => setOpen(value => !value)} style={styles.toggle}>{open ? '説明を閉じる' : '説明を表示'}</Text>
  </View>;
}
const styles = StyleSheet.create({
  box: { padding: 12, borderRadius: 16, backgroundColor: colors.background, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.primary, fontWeight: '700', fontSize: 14 },
  hint: { color: colors.muted, fontSize: 11 }, details: { gap: 6 }, toggle: { color: colors.primary, fontSize: 12, fontWeight: '700', alignSelf: 'center', paddingVertical: 4 }, small: { minHeight: 36, paddingVertical: 6 },
});
