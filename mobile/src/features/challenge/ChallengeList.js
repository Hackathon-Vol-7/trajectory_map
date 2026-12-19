import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Message, Screen, textStyles } from '../../components/ui';
import ShapeIcon from '../../components/ShapeIcon';
import { useBack } from '../../hooks';
import { formatPeriod, pinCountOf } from '../../challenges.mjs';
import { challengeConfig } from '../../config.mjs';
import { colors } from '../../theme';

// SC-03: loads the catalog once per attempt (docs/spec/screens/challenge-list.md).
export default function ChallengeList({ repository, onBack, onSelect }) {
  useBack(onBack);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ status: 'loading', challenges: [], error: '' });
  useEffect(() => {
    let active = true;
    setState({ status: 'loading', challenges: [], error: '' });
    repository.listChallenges()
      .then(challenges => { if (active) setState({ status: 'success', challenges, error: '' }); })
      .catch(error => { if (active) setState({ status: 'error', challenges: [], error: error instanceof Error ? error.message : 'お題を読み込めませんでした。' }); });
    return () => { active = false; };
  }, [repository, attempt]);
  return <Screen title="お題を選ぶ" onBack={onBack}>
    <View style={styles.intro}>
      <Text style={textStyles.title}>どの形を描く？</Text>
      <Text style={textStyles.body}>{`${challengeConfig.areaName}で、チームで地図に図形を描きます。`}</Text>
    </View>
    {state.status === 'loading' && <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={textStyles.body}>お題を読み込んでいます…</Text></View>}
    {state.status === 'error' && <View>
      <Message>{state.error}</Message>
      <Button label="お題を再取得" variant="ghost" onPress={() => setAttempt(value => value + 1)} />
    </View>}
    {state.status === 'success' && <View style={styles.list}>
      {state.challenges.map(challenge => <Pressable key={challenge.id} accessibilityRole="button" accessibilityLabel={`${challenge.name}を選択`}
        onPress={() => onSelect(challenge)} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
        <ShapeIcon shape={challenge.shape} size={48} />
        <View style={styles.grow}>
          <Text style={textStyles.label}>{challenge.name}</Text>
          <Text style={[textStyles.body, styles.meta]}>{`${pinCountOf(challenge.shape)}頂点 · ${challenge.difficulty} · ${formatPeriod(challenge)}`}</Text>
        </View>
        <Text style={styles.chevron}>›</Text>
      </Pressable>)}
    </View>}
  </Screen>;
}
const styles = StyleSheet.create({
  intro: { paddingTop: 20, gap: 12, marginBottom: 20 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  list: { gap: 12 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 76, padding: 16, borderRadius: 20, backgroundColor: colors.surface },
  pressed: { opacity: 0.7 }, grow: { flex: 1 }, meta: { fontSize: 13 },
  chevron: { fontSize: 20, color: colors.muted },
});
