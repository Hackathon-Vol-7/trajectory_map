import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Button, Message, textStyles } from '../../components/ui';
import MapLayout from '../../map/MapLayout';
import { useBack } from '../../hooks';
import { formatKm, pathMeters } from '../../domain.mjs';
import { scoringConfig } from '../../config.mjs';
import Avatar from '../../components/Avatar';
import PinBadge from '../../components/PinBadge';
import { colors, trailColors } from '../../theme';

function Row({ label, value, child = false }) {
  return <View style={styles.row}>
    <Text style={[textStyles.body, child && styles.child]}>{label}</Text>
    <Text style={textStyles.label}>{value}</Text>
  </View>;
}

// Fetches the score once per attempt; no polling, timers or location subscription.
function ScoreCard({ repository, gameId, trails }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ status: 'loading', score: null, error: '' });
  useEffect(() => {
    let active = true;
    setState({ status: 'loading', score: null, error: '' });
    repository.getScore(gameId, trails.length ? { trails } : undefined)
      .then(score => { if (active) setState({ status: 'success', score, error: '' }); })
      .catch(error => { if (active) setState({ status: 'error', score: null, error: error instanceof Error ? error.message : '採点を取得できませんでした。' }); });
    return () => { active = false; };
    // trails are fixed when the result opens; refetching only follows retries.
  }, [repository, gameId, attempt]);
  if (state.status === 'loading') {
    return <View style={[styles.card, styles.loading]}><ActivityIndicator color={colors.primary} /><Text style={textStyles.body}>採点しています…</Text></View>;
  }
  if (state.status === 'error') {
    return <View style={styles.card}>
      <Message>{state.error}</Message>
      <Button label="採点を再取得" variant="ghost" onPress={() => setAttempt(value => value + 1)} />
    </View>;
  }
  const { total, shape, distance } = state.score;
  return <View style={styles.card}>
    <View style={[styles.row, styles.totalRow]}>
      <Text style={textStyles.body}>合計</Text>
      <View style={styles.totalValue}><Text style={styles.total}>{total}</Text><Text style={textStyles.body}>/ 100 点</Text></View>
    </View>
    <Row label="形" value={`${shape.points} / ${scoringConfig.shapeMaxPoints} 点`} />
    <Row child label="角度の正確さ" value={`${shape.angleAccuracy}%`} />
    <Row child label="辺の正確さ" value={`${shape.sideAccuracy}%`} />
    {shape.traceAccuracy != null && <Row child label="辺のなぞり度" value={`${shape.traceAccuracy}%`} />}
    <Row label="距離" value={`${distance.points} / ${scoringConfig.distanceMaxPoints} 点`} />
    <Row child label="到達地点の周長" value={formatKm(distance.perimeterMeters)} />
    <Row child label="目標距離" value={formatKm(distance.targetMeters)} />
  </View>;
}

export default function GameResult({ game, team, user, repository, walkedPath, teammateTrails = [], onBack }) {
  useBack(onBack);
  const { challenge, pins } = game;
  const walked = Array.isArray(walkedPath) && walkedPath.length > 1 ? walkedPath : null;
  const mates = teammateTrails.filter(mate => mate.trail.length > 1)
    .map(mate => ({ id: mate.id, name: mate.name, color: trailColors[mate.color] ?? trailColors.mint, position: null, trail: mate.trail }));
  // Everyone's trail scores the edge tracing: yours first, then the members'.
  const trails = [...(walked ? [walked] : []), ...mates.map(mate => mate.trail)];
  const checker = pin => {
    const id = game.checkedBy?.[pin.id];
    if (id === user.id) return { name: 'あなた', color: user.color };
    const member = team.members.find(item => item.id === id);
    return member ? { name: member.name, color: member.color } : { name: '不明', color: null };
  };
  return <MapLayout title="結果" onBack={onBack}
    mapProps={{ pins, checkedPinIds: game.checkedPinIds, walkedPath: walked ?? undefined, teammates: mates, region: challenge.initialRegion, editable: false }}>
    <View style={styles.heading}>
      <Text style={[textStyles.heading, styles.grow]}>{`${challenge.symbol} ${challenge.name} 完成！`}</Text>
      <Text style={textStyles.purple}>{game.checkedPinIds.length} / {pins.length}</Text>
    </View>
    <Text style={textStyles.body}>{`チーム ${team.name}`}</Text>
    <ScoreCard repository={repository} gameId={game.id} trails={trails} />
    <View style={styles.checkers}>
      <Text style={textStyles.label}>チェックインした人</Text>
      {pins.map((pin, index) => {
        const person = checker(pin);
        return <View key={pin.id} style={styles.checker} accessible accessibilityLabel={`ピン${index + 1} ${person.name}`}>
          <PinBadge number={index + 1} checked />
          {person.color && <Avatar color={person.color} size={20} />}
          <Text style={textStyles.label}>{person.name}</Text>
        </View>;
      })}
    </View>
    {walked && <Row label="歩いた距離" value={formatKm(pathMeters(walked))} />}
    <Button label="チームルームに戻る" onPress={onBack} />
  </MapLayout>;
}
const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10 }, grow: { flex: 1 },
  card: { borderRadius: 16, backgroundColor: colors.background, paddingHorizontal: 16, paddingVertical: 12 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 32 },
  child: { paddingLeft: 16 },
  checkers: { gap: 6 }, checker: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28 },
  totalRow: { alignItems: 'flex-end', marginBottom: 4 },
  totalValue: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  total: { color: colors.primary, fontSize: 40, fontWeight: '800', lineHeight: 46 },
});
