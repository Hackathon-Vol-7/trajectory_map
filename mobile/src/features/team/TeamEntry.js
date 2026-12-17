import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Screen, textStyles } from '../../components/ui';
import Icon from '../../components/Icon';
import TeamIllustration from '../../components/TeamIllustration';
import { colors } from '../../theme';
import { useBack } from '../../hooks';

export default function TeamEntry({ onCreate, onJoin, onExit }) {
  useBack(onExit);
  return <Screen title="チーム" onBack={onExit}>
    <TeamIllustration />
    <View style={styles.intro}><Text style={textStyles.title}>誰と描く？</Text><Text style={textStyles.body}>チームを作るか、招待コードで参加しよう。</Text></View>
    <View style={styles.actions}>
      <Choice title="チームを作る" description="名前を決めて仲間を招待" primary onPress={onCreate} />
      <Choice title="招待コードで参加" description="仲間から届いたコードを入力" onPress={onJoin} />
    </View>
  </Screen>;
}
function Choice({ title, description, primary, onPress }) {
  const color = primary ? colors.surface : colors.ink;
  return <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress}
    style={({ pressed }) => [styles.choice, { backgroundColor: primary ? colors.primary : colors.surface }, pressed && { opacity: 0.8 }]}>
    {primary ? <Icon name="plus" color={color} /> : <Text style={styles.hash}>#</Text>}
    <View style={styles.choiceText}><Text style={[styles.choiceTitle, { color }]}>{title}</Text><Text style={[styles.choiceDescription, { color: primary ? colors.surface : colors.muted }]}>{description}</Text></View>
    <Icon name="chevron" color={primary ? colors.surface : colors.primary} size={20} />
  </Pressable>;
}
const styles = StyleSheet.create({
  intro: { gap: 8 }, actions: { gap: 16, marginTop: 12 },
  choice: { minHeight: 100, padding: 22, borderRadius: 22, flexDirection: 'row', gap: 20, alignItems: 'center' },
  choiceText: { flex: 1, gap: 7 }, choiceTitle: { fontSize: 18, fontWeight: '800' },
  choiceDescription: { fontSize: 13, fontWeight: '600', lineHeight: 20 }, hash: { fontSize: 28, fontWeight: '700', color: colors.primary },
});
