import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Card, Message, Screen, textStyles } from '../../components/ui';
import ShapeIcon from '../../components/ShapeIcon';
import { useBack } from '../../hooks';
import { buildChallenge, formatDistanceOption, formatPeriod, pinCountOf } from '../../challenges.mjs';
import { challengeConfig, scoringConfig } from '../../config.mjs';
import { colors } from '../../theme';

function InfoRow({ label, value }) {
  return <View style={styles.infoRow}><Text style={textStyles.body}>{label}</Text><Text style={textStyles.label}>{value}</Text></View>;
}

// SC-04: shows the shape and rules, then builds the planning challenge for the chosen distance.
export default function ChallengeDetail({ summary, onBack, onPlan }) {
  useBack(onBack);
  const [distance, setDistance] = useState(challengeConfig.defaultDistance);
  const [error, setError] = useState('');
  function plan() {
    try {
      onPlan(buildChallenge(summary, distance));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'お題を準備できませんでした。');
    }
  }
  return <Screen title="お題" onBack={onBack} footer={<Button label="この距離で計画する →" onPress={plan} />}>
    <Card tone="purple" style={styles.hero}>
      <Text style={textStyles.purple}>今回のお題</Text>
      <ShapeIcon shape={summary.shape} size={120} />
      <Text style={textStyles.title}>{summary.name}</Text>
    </Card>
    <View style={styles.info}>
      <InfoRow label="頂点の数" value={`${pinCountOf(summary.shape)}個`} />
      <InfoRow label="難易度" value={summary.difficulty} />
      <InfoRow label="開催期間" value={formatPeriod(summary)} />
      <InfoRow label="エリア" value={challengeConfig.areaName} />
    </View>
    <View style={styles.section}>
      <Text style={textStyles.label}>目標距離</Text>
      <Text style={textStyles.body}>ピンを結んだ図形の周長の目標です。</Text>
      <View style={styles.options} accessibilityRole="radiogroup">
        {challengeConfig.distanceOptions.map(option => {
          const checked = option === distance;
          const label = formatDistanceOption(option);
          return <Pressable key={option} accessibilityRole="radio" aria-checked={checked} accessibilityLabel={`目標距離 ${label}`}
            onPress={() => { setDistance(option); setError(''); }} style={[styles.option, checked ? styles.optionOn : styles.optionOff]}>
            <Text style={[styles.optionText, { color: checked ? colors.surface : colors.ink }]}>{label}</Text>
          </Pressable>;
        })}
      </View>
    </View>
    <View style={styles.section}>
      <Text style={textStyles.label}>採点方法</Text>
      <Text style={textStyles.body}>{`形 ${scoringConfig.shapeMaxPoints}点（角度と辺の比）＋ 距離 ${scoringConfig.distanceMaxPoints}点（目標距離との差）の100点満点。`}</Text>
    </View>
    <View style={styles.section}>
      <Text style={textStyles.label}>安全のために</Text>
      <Text style={textStyles.body}>私有地や立入禁止の場所には入らず、現地のルールを確認してください。移動中は画面を見ず、チェックインは安全な場所で立ち止まって行ってください。</Text>
    </View>
    <Message>{error}</Message>
  </Screen>;
}
const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: 24, gap: 12, marginTop: 20 },
  info: { backgroundColor: colors.surface, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 8, marginTop: 16 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 36 },
  section: { marginTop: 20, gap: 8 },
  options: { flexDirection: 'row', gap: 8 },
  option: { flex: 1, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  optionOn: { backgroundColor: colors.primary },
  optionOff: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  optionText: { fontSize: 16, fontWeight: '700' },
});
