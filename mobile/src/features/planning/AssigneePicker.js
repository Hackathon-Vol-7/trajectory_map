import { Pressable, StyleSheet, Text, View } from 'react-native';
import Avatar from '../../components/Avatar';
import { textStyles } from '../../components/ui';
import { colors } from '../../theme';

// FR-P04: choose who is meant to visit a pin (docs/spec/components/assignee-picker.md).
export default function AssigneePicker({ pinNumber, members, value, onChange, disabled = false }) {
  const current = members.some(member => member.id === value) ? value : null;
  const options = [{ id: null, name: '未定' }, ...members];
  return <View style={[styles.row, disabled && styles.disabled]}>
    <Text style={[textStyles.body, styles.label]}>担当</Text>
    {options.map(option => {
      const checked = option.id === current;
      return <Pressable key={option.id ?? 'none'} accessibilityRole="radio" aria-checked={checked} disabled={disabled}
        accessibilityLabel={`ピン${pinNumber}の担当 ${option.name}`}
        onPress={() => { if (!checked) onChange(option.id); }}
        style={[styles.chip, checked ? styles.on : styles.off]}>
        {option.id && <Avatar color={option.color} size={20} />}
        <Text style={[styles.name, { color: checked ? colors.primary : colors.ink }]}>{option.name}</Text>
      </Pressable>;
    })}
  </View>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  disabled: { opacity: 0.5 }, label: { fontSize: 13 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, borderRadius: 16, paddingHorizontal: 10 },
  on: { backgroundColor: colors.primarySoft, borderWidth: 2, borderColor: colors.primary },
  off: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  name: { fontSize: 13, fontWeight: '700' },
});
