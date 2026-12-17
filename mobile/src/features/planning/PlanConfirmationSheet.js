import { Text } from 'react-native';
import { BottomSheet, Button, Card, Message, textStyles } from '../../components/ui';
import { formatKm, perimeterMeters } from '../../domain.mjs';

export default function PlanConfirmationSheet({ visible, challenge, pins, busy, error, onClose, onConfirm }) {
  return <BottomSheet visible={visible} onClose={onClose} busy={busy}>
    <Text style={textStyles.heading}>この計画で始めますか？</Text>
    <Text style={textStyles.body}>開始後はピンの位置と順番が固定されます。</Text>
    <Card style={{ backgroundColor: '#F6F7FB', gap: 12 }}>
      <Text style={textStyles.heading}>{challenge.name} / {pins.length}地点</Text>
      <Text style={textStyles.purple}>周長 {formatKm(perimeterMeters(pins))} / 目標 {formatKm(challenge.targetMeters)}</Text>
    </Card>
    <Text style={[textStyles.body, textStyles.label]}>私有地や水辺などを避け、安全に到達できる場所か確認してください。</Text>
    <Message>{error}</Message>
    <Button variant="ghost" label="ピンの配置を修正する" onPress={onClose} disabled={busy} />
    <Button label="計画を確定する" onPress={onConfirm} busy={busy} />
  </BottomSheet>;
}
