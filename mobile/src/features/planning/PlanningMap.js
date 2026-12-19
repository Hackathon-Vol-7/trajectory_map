import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomSheet, Button, Card, IconButton, Message, textStyles } from '../../components/ui';
import LocationPermissionSheet from '../../components/LocationPermissionSheet';
import MapLayout from '../../map/MapLayout';
import PlanConfirmationSheet from './PlanConfirmationSheet';
import AssigneePicker from './AssigneePicker';
import { useLocation } from '../../services/useLocation';
import { useRoadOutline } from '../../services/useRoadOutline';
import { useAsyncAction, useBack } from '../../hooks';
import { assigneeLabel, formatKm, perimeterMeters, planError } from '../../domain.mjs';
import PinBadge from '../../components/PinBadge';
import Avatar from '../../components/Avatar';
import { rules } from '../../config.mjs';
import { choosePlacement, isSupportedShape, placementCandidates } from '../../challenges.mjs';
import { colors } from '../../theme';

export default function PlanningMap({ team, user, challenge, repository, locationService, onBack, onConfirmed }) {
  const [pins, setPins] = useState(() => challenge.initialPins.map(pin => ({ ...pin, assigneeId: null })));
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [hint, setHint] = useState('');
  const [locating, setLocating] = useState(false);
  const [centerRequest, setCenterRequest] = useState(0);
  const pendingCenter = useRef(false);
  const pinSequence = useRef(0);
  // Starts true when the initial snap will run, so the outline never requests the unsnapped layout first.
  const [snapping, setSnapping] = useState(() => typeof locationService.snapToRoads === 'function' && challenge.initialPins.length >= 2);
  const [picking, setPicking] = useState(null);
  const closeSheet = () => { setSheet(null); setPicking(null); };
  const [snapError, setSnapError] = useState('');
  const snapGeneration = useRef(0);
  const action = useAsyncAction();
  const location = useLocation(locationService, locating);
  const outlinePath = useRoadOutline(locationService, pins, !snapping);
  const back = useCallback(() => { if (!action.busy) setSheet(current => current ? null : 'discard'); }, [action.busy]);
  useBack(back);
  useEffect(() => {
    if (pendingCenter.current && location.position) {
      pendingCenter.current = false; setCenterRequest(value => value + 1);
    }
  }, [location.position]);
  // Put pins on the nearest walkable roads (docs/spec/screens/planning-map.md). Stale responses are ignored.
  function snap(list, initial = false) {
    if (typeof locationService.snapToRoads !== 'function' || list.length < 2) return;
    const current = ++snapGeneration.current;
    setSnapping(true); setSnapError('');
    // The first placement picks the best-scoring rotated/scaled variant of the ideal shape.
    const pickBest = initial && typeof locationService.snapCandidates === 'function' && list.length === challenge.pinCount && isSupportedShape(challenge.shape);
    const request = pickBest
      ? locationService.snapCandidates(placementCandidates(list)).then(candidates => choosePlacement(candidates, challenge))
      : locationService.snapToRoads(list);
    request
      .then(next => { if (snapGeneration.current === current) setPins(next); })
      .catch(error => { if (snapGeneration.current === current) setSnapError(error instanceof Error ? error.message : '道路の位置を取得できませんでした。'); })
      .finally(() => { if (snapGeneration.current === current) setSnapping(false); });
  }
  useEffect(() => {
    snap(pins, true);
    return () => { snapGeneration.current += 1; };
    // Initial snap only; later snaps follow each edit.
  }, []);
  function change(next, snapAfter = false) {
    setHistory(previous => [...previous, pins].slice(-rules.undoLimit));
    setPins(next); setHint('');
    if (snapAfter) snap(next);
  }
  function move(id, coordinate) { change(pins.map(pin => pin.id === id ? { ...pin, ...coordinate } : pin), true); setSelected(null); }
  function tap(coordinate) {
    if (selected) { move(selected, coordinate); return; }
    if (pins.length >= challenge.pinCount) { setHint('位置を変えるピンを選んでから、地図をタップしてください。'); return; }
    change([...pins, { id: `pin-${Date.now()}-${++pinSequence.current}`, ...coordinate, assigneeId: null }], true);
  }
  function undo() {
    if (!history.length) return;
    setPins(history[history.length - 1]); setHistory(value => value.slice(0, -1)); setSelected(null); setHint('');
  }
  function assign(id, assigneeId) { change(pins.map(pin => pin.id === id ? { ...pin, assigneeId } : pin)); }
  function reorder(index, delta) {
    const next = [...pins]; [next[index], next[index + delta]] = [next[index + delta], next[index]]; change(next);
  }
  function locate() {
    if (location.permission?.status !== 'granted') { setSheet('location'); return; }
    setLocating(true);
    if (location.position) setCenterRequest(value => value + 1);
    else { pendingCenter.current = true; location.retry(); }
  }
  async function allowLocation() {
    const permission = await location.request();
    if (permission?.status === 'granted') { pendingCenter.current = true; setLocating(true); setSheet(null); }
  }
  async function confirm() {
    const game = await action.run(async () => {
      const road = await locationService.validatePlan?.(pins);
      return repository.confirmPlan({ teamId: team.id, userId: user.id, challenge, pins, detourRatios: road?.detourRatios });
    });
    if (game) onConfirmed(game, location.permission?.status !== 'granted');
  }
  const validation = planError(pins, challenge);
  const selectedNumber = pins.findIndex(pin => pin.id === selected) + 1;
  return <>
    <MapLayout title="ピンを配置" onBack={back} onLocate={locate}
      right={<IconButton name="undo" label="元に戻す" onPress={undo} disabled={!history.length || action.busy || snapping} />}
      mapProps={{ pins, selectedPinId: selected, onSelectPin: id => setSelected(value => value === id ? null : id), onMapPress: tap, onMovePin: move,
        outlinePath, region: challenge.initialRegion, position: location.position, centerRequest, editable: !action.busy && !snapping }}>
      <View style={styles.row}><Text style={[textStyles.heading, styles.grow]}>{challenge.symbol} {challenge.name}</Text><View style={styles.badge}><Text style={textStyles.purple}>{pins.length} / {challenge.pinCount} ピン</Text></View></View>
      <Text style={textStyles.body}>{selected ? `ピン${selectedNumber}の移動先を地図で選んでください。` : pins.length < challenge.pinCount ? '地図をタップしてピンを追加してください。' : 'ピンは自動で道路上に置かれます。'}</Text>
      <Card style={styles.metrics}><View style={styles.metric}><Text style={textStyles.body}>図形の周長</Text><Text style={styles.distance}>{formatKm(perimeterMeters(pins))}</Text></View><View style={styles.metric}><Text style={textStyles.body}>目標距離</Text><Text style={styles.target}>{formatKm(challenge.targetMeters)}</Text></View></Card>
      {snapping && <Text style={textStyles.body}>ピンを道路に合わせています…</Text>}
      {Boolean(snapError) && <><Message>{snapError}</Message><Button variant="ghost" label="道路に合わせる" onPress={() => snap(pins)} style={styles.editButton} /></>}
      {Boolean(hint || location.error) && <Message tone="neutral">{hint || location.error}</Message>}
      {location.busy && <Text style={textStyles.body}>現在地を取得しています…</Text>}
      <Button variant="ghost" label="地点を編集" onPress={() => setSheet('pins')} disabled={snapping} style={styles.editButton} />
      {Boolean(validation) && pins.length === challenge.pinCount && <Message>{validation}</Message>}
      <Button label="計画を確認する →" onPress={() => { action.setError(''); setSheet('confirm'); }} disabled={Boolean(validation) || snapping} />
    </MapLayout>
    <PlanConfirmationSheet visible={sheet === 'confirm'} challenge={challenge} pins={pins} members={team.members} userId={user.id} busy={action.busy} error={action.error} onClose={() => setSheet(null)} onConfirm={confirm} />
    <LocationPermissionSheet visible={sheet === 'location'} onClose={() => setSheet(null)} onAllow={allowLocation} busy={location.busy} error={location.error} permission={location.permission} />
    <BottomSheet visible={sheet === 'pins'} onClose={closeSheet}>
      <Text style={textStyles.heading}>地点を編集</Text><Text style={textStyles.body}>担当をタップすると変更できます。上下のボタンで線の順番を変えます。</Text>
      {pins.map((pin, index) => {
        const open = picking === pin.id;
        const assignee = team.members.find(member => member.id === pin.assigneeId);
        return <View key={pin.id} style={styles.pinItem}><View style={styles.pinRow}>
        <Pressable accessibilityRole="button" accessibilityLabel={`ピン${index + 1}を移動`} style={styles.pinInfo} onPress={() => { setSelected(pin.id); closeSheet(); }}>
          <PinBadge number={index + 1} size={28} /><Text style={textStyles.label}>ピン {index + 1}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`ピン${index + 1}の担当を変更`} aria-expanded={open} disabled={action.busy}
          onPress={() => setPicking(open ? null : pin.id)} style={[styles.assignee, action.busy && styles.disabled]}>
          {assignee && <Avatar color={assignee.color} size={20} />}
          <Text style={styles.assigneeName}>{assigneeLabel(pin, team.members, user.id)}</Text><Text style={styles.caret}>{open ? '▴' : '▾'}</Text>
        </Pressable>
        <IconButton name="up" label={`ピン${index + 1}を前へ`} onPress={() => reorder(index, -1)} disabled={index === 0} />
        <IconButton name="down" label={`ピン${index + 1}を後ろへ`} onPress={() => reorder(index, 1)} disabled={index === pins.length - 1} />
        <IconButton name="trash" label={`ピン${index + 1}を削除`} onPress={() => { change(pins.filter(item => item.id !== pin.id), true); setSelected(null); }} disabled={snapping} />
      </View>
        {open && <AssigneePicker pinNumber={index + 1} members={team.members} value={pin.assigneeId} onChange={id => { assign(pin.id, id); setPicking(null); }} disabled={action.busy} />}
      </View>;
      })}
      {!pins.length && <Text style={textStyles.body}>まだピンがありません。地図から追加してください。</Text>}
      <Button label="地図に戻る" onPress={closeSheet} />
    </BottomSheet>
    <BottomSheet visible={sheet === 'discard'} onClose={() => setSheet(null)}>
      <Text style={textStyles.heading}>配置を破棄して戻りますか？</Text><Text style={textStyles.body}>未確定のピンの配置は保存されません。</Text>
      <Button label="編集を続ける" variant="secondary" onPress={() => setSheet(null)} /><Button label="破棄して戻る" onPress={onBack} />
    </BottomSheet>
  </>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 }, grow: { flex: 1 }, badge: { backgroundColor: colors.primarySoft, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  metrics: { backgroundColor: colors.background, flexDirection: 'row', gap: 12, padding: 16 }, metric: { flex: 1, gap: 5 }, distance: { color: colors.ink, fontSize: 25, fontWeight: '800' }, target: { color: colors.ink, fontSize: 19, fontWeight: '700' }, editButton: { minHeight: 36, paddingVertical: 4 },
  pinItem: { gap: 8, borderBottomWidth: 1, borderBottomColor: colors.line, paddingBottom: 8 }, pinRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 2 }, pinInfo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  assignee: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, borderRadius: 16, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.line, marginRight: 4 }, disabled: { opacity: 0.5 },
  assigneeName: { color: colors.ink, fontSize: 13, fontWeight: '700' }, caret: { color: colors.muted, fontSize: 11 },
});
