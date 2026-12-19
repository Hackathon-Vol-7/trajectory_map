import { StyleSheet, Text, View } from 'react-native';
import { Button } from './ui';
import { colors } from '../theme';

export default function SimulationControls({ simulation, state, pin, number, disabled }) {
  return <View style={styles.box}>
    <View style={styles.row}><Text style={styles.title}>模擬散歩</Text>
      <Button label={`速度 ${state.speed}倍`} variant="ghost" onPress={simulation.cycleSpeed} style={styles.small} />
    </View>
    <Text style={styles.hint}>GPS不要・直線移動。到着したらチェックイン。</Text>
    <Button label={state.walking ? '一時停止' : `ピン${number}へ歩く`} variant="secondary"
      disabled={disabled} onPress={() => state.walking ? simulation.stop() : simulation.walkTo(pin)} style={styles.small} />
  </View>;
}
const styles = StyleSheet.create({
  box: { padding: 12, borderRadius: 16, backgroundColor: colors.background, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.primary, fontWeight: '700', fontSize: 14 },
  hint: { color: colors.muted, fontSize: 11 }, small: { minHeight: 36, paddingVertical: 6 },
});
