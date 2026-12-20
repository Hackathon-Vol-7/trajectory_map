import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

// Pin number circle matching the map markers (docs/spec/components/pin-badge.md).
export default function PinBadge({ number, checked = false, size = 24 }) {
  return <View aria-hidden style={[styles.badge, { width: size, height: size, borderRadius: size / 2, backgroundColor: checked ? colors.success : colors.primary }]}>
    <Text style={[styles.text, { fontSize: size >= 28 ? 15 : 12 }]}>{checked ? '✓' : number}</Text>
  </View>;
}
const styles = StyleSheet.create({
  badge: { alignItems: 'center', justifyContent: 'center' },
  text: { color: colors.surface, fontWeight: '800' },
});
