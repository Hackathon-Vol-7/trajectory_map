import { Linking, StyleSheet, Text, View } from 'react-native';
import Icon from './Icon';
import { BottomSheet, Button, Message, textStyles } from './ui';
import { colors } from '../theme';
import { useAsyncAction } from '../hooks';

export default function LocationPermissionSheet({ visible, onClose, onAllow, busy, error, permission }) {
  const action = useAsyncAction();
  const settings = permission?.status === 'denied' && permission.canAskAgain === false;
  return <BottomSheet visible={visible} onClose={onClose} busy={busy || action.busy}>
    <View style={styles.icon}><Icon name="target" color={colors.primary} size={44} /></View>
    <Text style={[textStyles.heading, styles.center]}>現在地を使って到達を確認</Text>
    <Text style={textStyles.body}>ピンまでの距離を表示するために、端末の位置情報を使います。到達を記録するときに、現在地と精度を送信します。</Text>
    <Text style={styles.privacy}>移動中の軌跡は保存しません。</Text>
    <Message>{error || action.error}</Message>
    <Button label="あとで設定する" variant="ghost" onPress={onClose} disabled={busy || action.busy} />
    <Button label={settings ? '設定を開く' : '位置情報の許可に進む'} onPress={settings ? () => action.run(() => Linking.openSettings()) : onAllow} busy={busy || action.busy} />
  </BottomSheet>;
}
const styles = StyleSheet.create({ icon: { alignSelf: 'center', backgroundColor: colors.primarySoft, borderRadius: 40, padding: 14, marginVertical: 6 }, center: { textAlign: 'center' }, privacy: { color: colors.success, fontWeight: '700', fontSize: 14, lineHeight: 22 } });
