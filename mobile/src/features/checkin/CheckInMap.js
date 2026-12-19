import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomSheet, Button, IconButton, Message, textStyles } from '../../components/ui';
import SimulationControls from '../../components/SimulationControls';
import LocationPermissionSheet from '../../components/LocationPermissionSheet';
import MapLayout from '../../map/MapLayout';
import { useLocation } from '../../services/useLocation';
import { useAsyncAction, useBack, usePolling } from '../../hooks';
import { arrivalState, assigneeLabel, distanceMeters, nextPinFor } from '../../domain.mjs';
import Avatar from '../../components/Avatar';
import { rules } from '../../config.mjs';
import { colors, trailColors } from '../../theme';
import PinBadge from '../../components/PinBadge';

export default function CheckInMap({ initialGame, team, user, repository, locationService, simulation, onBack, onComplete, onShowResult, explainLocation }) {
  const [walk, setWalk] = useState(() => simulation?.getSnapshot());
  useEffect(() => {
    if (!simulation) return;
    setWalk(simulation.getSnapshot());
    const unsubscribe = simulation.subscribe(setWalk);
    return () => { unsubscribe(); simulation.stop(); };
  }, [simulation]);
  const [game, setGame] = useState(initialGame);
  const [selected, setSelected] = useState(() => (nextPinFor(initialGame, user.id) ?? initialGame.pins[0]).id);
  const [sheet, setSheet] = useState(explainLocation ? 'location' : null);
  const [now, setNow] = useState(Date.now());
  const [centerRequest, setCenterRequest] = useState(0);
  const pendingCenter = useRef(false);
  const notified = useRef(false);
  const action = useAsyncAction();
  const completed = game.status === 'completed';
  // Opened on an unfinished game, the simulation keeps running after completion so everyone can finish tracing their sides.
  const startedOpen = useRef(initialGame.status !== 'completed');
  const location = useLocation(locationService, !completed || (Boolean(simulation) && startedOpen.current));
  const back = useCallback(() => { if (!action.busy) onBack(); }, [action.busy, onBack]);
  useBack(back);
  const fetchGame = useCallback(() => repository.getGame(initialGame.id), [repository, initialGame.id]);
  // Polled and teammate check-in results never lower the progress already shown.
  const acceptGame = useCallback(next => setGame(previous => next.checkedPinIds.length >= previous.checkedPinIds.length ? next : previous), []);
  const polling = usePolling(fetchGame, acceptGame, !completed);
  const checkedIds = useRef(game.checkedPinIds);
  checkedIds.current = game.checkedPinIds;
  // Completion does not stop the members' tracing.
  useEffect(() => {
    if (!startedOpen.current || !simulation?.startTeammates) return;
    return simulation.startTeammates({ members: team?.members ?? [], pins: initialGame.pins, userId: user.id,
      isChecked: id => checkedIds.current.includes(id),
      checkIn: request => repository.checkIn({ gameId: initialGame.id, ...request }), onCheckIn: acceptGame });
  }, [simulation, team, initialGame, user.id, repository, acceptGame]);
  useEffect(() => {
    if (completed) return;
    const timer = setInterval(() => setNow(Date.now()), rules.arrivalClockMs);
    return () => clearInterval(timer);
  }, [completed]);
  useEffect(() => { if (location.permission?.status === 'granted') setSheet(value => value === 'location' ? null : value); }, [location.permission?.status]);
  useEffect(() => {
    if (location.position && pendingCenter.current) { pendingCenter.current = false; setCenterRequest(value => value + 1); }
  }, [location.position]);
  useEffect(() => {
    if (completed && !notified.current) { notified.current = true; action.run(() => onComplete(game)); }
  }, [completed, game, onComplete, action.run]);
  // The pin before `id` in the closed loop; the user walks the side from it when it is theirs.
  const previousPin = id => {
    const index = game.pins.findIndex(item => item.id === id);
    return game.pins[(index - 1 + game.pins.length) % game.pins.length];
  };
  const isOwnSideEnd = id => game.pins.length > 1 && previousPin(id).assigneeId === user.id;
  // When someone else checks in the selected pin, move on to the user's next pin.
  // Only a transition to checked moves the selection; a checked pin the user picks stays selected,
  // and so does the end of the user's own side.
  const previousChecked = useRef(game.checkedPinIds);
  useEffect(() => {
    const before = previousChecked.current;
    previousChecked.current = game.checkedPinIds;
    if (before.includes(selected) || !game.checkedPinIds.includes(selected) || isOwnSideEnd(selected)) return;
    const nextPin = nextPinFor(game, user.id);
    if (nextPin) setSelected(nextPin.id);
  }, [game, selected, user.id]);
  const pin = game.pins.find(item => item.id === selected) ?? game.pins[0];
  const pinIndex = game.pins.findIndex(item => item.id === pin.id);
  const checked = game.checkedPinIds.includes(pin.id);
  const members = team?.members ?? [];
  const assignee = members.find(member => member.id === pin.assigneeId) ?? null;
  const arrival = arrivalState(pin, location.position, rules, now);
  const permitted = location.permission?.status === 'granted';
  const sideFrom = isOwnSideEnd(pin.id) && game.checkedPinIds.includes(previousPin(pin.id).id) ? (pinIndex - 1 + game.pins.length) % game.pins.length + 1 : null;
  const eligible = !walk?.walking && !walk?.loading && permitted && !location.error && !location.busy && arrival.eligible && !checked && !completed;
  async function checkIn() {
    if (!eligible) return;
    const next = await action.run(() => repository.checkIn({ gameId: game.id, userId: user.id, pinId: pin.id, position: location.position }));
    if (next) {
      setGame(next);
      // Next, trace the side from the checked pin to the following one.
      setSelected(next.pins[(pinIndex + 1) % next.pins.length].id);
    }
  }
  async function showResult() {
    // useAsyncAction resolves to null on failure; onComplete itself may resolve to undefined.
    const outcome = await action.run(async () => { await onComplete(game); return true; });
    if (outcome) onShowResult?.(game);
  }
  function locate() {
    if (!permitted) { setSheet('location'); return; }
    if (location.position) setCenterRequest(value => value + 1);
    else { pendingCenter.current = true; location.retry(); }
  }
  const teammates = walk?.teammates ?? [];
  const pinNumber = id => game.pins.findIndex(item => item.id === id) + 1;
  function teammateStatus(mate) {
    const target = game.pins.find(item => item.id === mate.targetPinId);
    if (mate.status === 'error') return mate.error;
    if (mate.status === 'done' || !target) return '担当の辺をすべて歩きました';
    if (mate.status === 'loading') return `ピン${pinNumber(target.id)}への経路を取得中…`;
    if (mate.status === 'checking') return `ピン${pinNumber(target.id)}にチェックイン中…`;
    const left = Math.round(distanceMeters(mate.position, target));
    return mate.tracing ? `ピン${pinNumber(target.id)}まで辺をなぞって移動中（あと${left} m）` : `ピン${pinNumber(target.id)}へ移動中（あと${left} m）`;
  }
  const distance = arrival.distance === null ? '—' : `${Math.round(arrival.distance)} m`;
  const accuracy = Number.isFinite(location.position?.accuracy) ? `±${Math.round(location.position.accuracy)} m` : '—';
  const stateText = checked ? '到達済み' : !permitted ? '位置情報を許可してください' : location.busy ? '現在地を取得しています…' : location.error || arrival.reason;
  return <>
    <MapLayout title="チェックイン" onBack={back} onLocate={locate}
      right={<IconButton name="menu" label="地点一覧" onPress={() => setSheet('pins')} />}
      mapProps={{ pins: game.pins, checkedPinIds: game.checkedPinIds, selectedPinId: selected, onSelectPin: id => { simulation?.stop(); setSelected(id); },
        walkingPath: walk?.path, walkedPath: walk?.trail,
        teammates: teammates.map(mate => ({ id: mate.id, name: mate.name, color: trailColors[mate.color] ?? trailColors.mint, position: mate.position, trail: mate.trail })), region: game.challenge.initialRegion, position: location.position, centerRequest, editable: false }}>
      <View style={styles.row}><Text style={[textStyles.heading, styles.grow]}>{completed ? 'すべての地点に到達！' : `ピン${pinIndex + 1}にチェックイン`}</Text><Text style={textStyles.purple}>{game.checkedPinIds.length} / {game.pins.length}</Text></View>
      {!completed && <View style={styles.assignee}>
        {assignee && <Avatar color={assignee.color} size={20} />}
        <Text style={[textStyles.body, styles.assigneeText]}>担当 {assigneeLabel(pin, members, user.id)}</Text>
      </View>}
      {sideFrom !== null && <Text style={textStyles.body}>ピン{sideFrom}からピン{pinIndex + 1}まで、図形の辺に沿って歩きましょう。</Text>}
      <View style={styles.progress} accessibilityLabel={`${game.pins.length}地点中${game.checkedPinIds.length}地点に到達`}>
        {game.pins.map((item, index) => <View key={item.id} style={[styles.segment, { backgroundColor: index < game.checkedPinIds.length ? colors.success : colors.line }]} />)}
      </View>
      {teammates.length > 0 && <View style={styles.mates}>
        <Text style={textStyles.label}>メンバーの状況</Text>
        {teammates.map(mate => {
          const status = teammateStatus(mate);
          return <View key={mate.id} style={styles.mate} accessible accessibilityLabel={`${mate.name} ${status}`}>
            <Avatar color={mate.color} size={20} />
            <Text style={styles.mateName}>{mate.name}</Text>
            <Text style={[styles.mateStatus, mate.status === 'error' && styles.mateError]}>{status}</Text>
          </View>;
        })}
        {teammates.some(mate => mate.status === 'error') && <Button label="メンバーの移動を再試行" variant="ghost" onPress={simulation.retryTeammates} style={styles.retry} />}
      </View>}
      <View style={[styles.arrival, { backgroundColor: eligible || checked || completed ? colors.successSoft : colors.background }]}>
        <Text style={[styles.state, { color: eligible || checked || completed ? colors.success : colors.muted }]}>{completed ? '全地点の到達を確認しました' : stateText}</Text>
        {!completed && <Text style={styles.distance}>距離 {distance} / 精度 {accuracy}</Text>}
      </View>
      {simulation && walk && (!completed || startedOpen.current) && <SimulationControls simulation={simulation} state={walk} pin={pin} number={pinIndex + 1} disabled={location.busy || action.busy} />}
      <Message>{action.error || polling.error}</Message>
      {Boolean(polling.error) && <Button label="進行状況を再取得" variant="ghost" onPress={polling.refresh} />}
      {!completed && (!simulation || walk?.walking) && <Text style={styles.notice}>{simulation ? '移動中です。停止してからチェックインできます。' : '安全な場所で立ち止まって操作してください'}</Text>}
      {completed ? <Button label="結果を見る →" onPress={showResult} busy={action.busy} />
        : !permitted ? <Button label="位置情報を設定する" onPress={() => setSheet('location')} />
          : <>
            {!checked && (!arrival.eligible || location.error) && <Button label="現在地を再取得" variant="ghost" onPress={location.retry} busy={location.busy} style={styles.retry} />}
            <Button label={checked ? 'このピンは到達済みです' : 'チェックインする'} disabled={!eligible} busy={action.busy} onPress={checkIn} />
          </>}
    </MapLayout>
    <LocationPermissionSheet visible={sheet === 'location'} onClose={() => setSheet(null)} onAllow={location.request} busy={location.busy} error={location.error} permission={location.permission} />
    <BottomSheet visible={sheet === 'pins'} onClose={() => setSheet(null)}>
      <Text style={textStyles.heading}>地点一覧</Text><Text style={textStyles.body}>確認するピンを選んでください。</Text>
      {game.pins.map((item, index) => {
        const done = game.checkedPinIds.includes(item.id);
        const distance = distanceMeters(item, location.position);
        return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`ピン${index + 1}${done ? ' 到達済み' : ''}を選択`}
          style={styles.pinRow} onPress={() => { simulation?.stop(); setSelected(item.id); setSheet(null); }}>
          <PinBadge number={index + 1} checked={done} size={32} />
          <View style={styles.grow}><Text style={textStyles.label}>ピン {index + 1}</Text><Text style={styles.pinAssignee}>担当 {assigneeLabel(item, members, user.id)}</Text></View><Text style={textStyles.body}>{done ? '到達済み' : distance === null ? '未到達' : `${Math.round(distance)} m`}</Text>
        </Pressable>;
      })}
      <Button label="地図に戻る" onPress={() => setSheet(null)} />
    </BottomSheet>
  </>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 }, assignee: { flexDirection: 'row', alignItems: 'center', gap: 6 }, assigneeText: { fontSize: 13 }, pinAssignee: { fontSize: 12, color: colors.muted }, grow: { flex: 1 }, progress: { flexDirection: 'row', gap: 6, marginBottom: 8 }, segment: { flex: 1, height: 6, borderRadius: 4 },
  arrival: { borderRadius: 16, paddingHorizontal: 16, paddingVertical: 18, gap: 8 }, state: { fontSize: 15, fontWeight: '700', lineHeight: 22 }, distance: { color: colors.ink, fontSize: 13, fontWeight: '600' },
  mates: { gap: 6, marginBottom: 8 }, mate: { flexDirection: 'row', alignItems: 'center', gap: 8 }, mateName: { color: colors.ink, fontSize: 13, fontWeight: '700' },
  mateStatus: { flex: 1, color: colors.muted, fontSize: 12 }, mateError: { color: colors.error },
  notice: { color: colors.muted, fontSize: 12, lineHeight: 20, textAlign: 'center' }, retry: { minHeight: 36, paddingVertical: 4 },
  pinRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
});
