import { StyleSheet, Text, View } from 'react-native';
import { BottomSheet, Button, Card, Message, textStyles } from '../../components/ui';
import { assigneeLabel, formatKm, perimeterMeters } from '../../domain.mjs';
import PinBadge from '../../components/PinBadge';
import Avatar from '../../components/Avatar';
import { colors } from '../../theme';

export default function PlanConfirmationSheet({ visible, challenge, pins, members, userId, busy, error, onClose, onConfirm }) {
  const unassigned = pins.some(pin => assigneeLabel(pin, members, userId) === '未定');
  return <BottomSheet visible={visible} onClose={onClose} busy={busy}>
    <Text style={textStyles.heading}>この計画で始めますか？</Text>
    <Text style={textStyles.body}>開始後はピンの位置と順番が固定されます。</Text>
    <Card style={{ backgroundColor: '#F6F7FB', gap: 12 }}>
      <Text style={textStyles.heading}>{challenge.name} / {pins.length}地点</Text>
      <Text style={textStyles.purple}>周長 {formatKm(perimeterMeters(pins))} / 目標 {formatKm(challenge.targetMeters)}</Text>
    </Card>
    <View>
      <Text style={textStyles.label}>担当</Text>
      {pins.map((pin, index) => {
        const name = assigneeLabel(pin, members, userId);
        const member = members.find(item => item.id === pin.assigneeId);
        return <View key={pin.id} style={styles.row} accessible accessibilityLabel={`ピン${index + 1} ${name}`}>
          <PinBadge number={index + 1} />
          {member && <Avatar color={member.color} size={20} />}
          <Text style={[textStyles.label, !member && styles.unassigned]}>{name}</Text>
        </View>;
      })}
    </View>
    {unassigned && <Message tone="neutral">担当が未定のピンがあります。チームの誰でもチェックインできます。</Message>}
    <Text style={[textStyles.body, textStyles.label]}>私有地や水辺などを避け、安全に到達できる場所か確認してください。</Text>
    <Message>{error}</Message>
    <Button variant="ghost" label="ピンの配置を修正する" onPress={onClose} disabled={busy} />
    <Button label="計画を確定する" onPress={onConfirm} busy={busy} />
  </BottomSheet>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32 }, unassigned: { color: colors.muted },
});
