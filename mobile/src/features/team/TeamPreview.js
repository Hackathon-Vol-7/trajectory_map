import { StyleSheet, Text, View } from 'react-native';
import Avatar from '../../components/Avatar';
import { Card, textStyles } from '../../components/ui';
import { colors } from '../../theme';

export default function TeamPreview({ title, name, user, description }) {
  return <Card tone="purple" style={styles.card}>
    <Text style={[textStyles.label, { color: colors.primary }]}>{title}</Text>
    <View style={styles.row}><Avatar color={user?.color} /><View style={styles.details}>
      <Text style={textStyles.heading}>{name}</Text><Text style={textStyles.body}>{description}</Text>
    </View></View>
  </Card>;
}
const styles = StyleSheet.create({ card: { gap: 22 }, row: { flexDirection: 'row', alignItems: 'center', gap: 16 }, details: { flex: 1, gap: 4 } });
