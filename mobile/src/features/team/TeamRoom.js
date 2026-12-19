import { useCallback, useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Avatar from '../../components/Avatar';
import { Button, Card, Message, Screen, textStyles } from '../../components/ui';
import { useAsyncAction, useBack, usePolling } from '../../hooks';
import { demoMembers } from '../../config.mjs';
import { colors } from '../../theme';

export default function TeamRoom({ initialTeam, user, repository, onBack, onDrawChallenge, onResume }) {
  const [team, setTeam] = useState(initialTeam);
  const [game, setGame] = useState(null);
  const [copied, setCopied] = useState(false);
  const action = useAsyncAction();
  const back = useCallback(() => { if (!action.busy) onBack(); }, [action.busy, onBack]);
  useBack(back);
  const fetchData = useCallback(() => Promise.all([repository.getTeam(initialTeam.id), repository.getGameForTeam(initialTeam.id)]), [repository, initialTeam.id]);
  const polling = usePolling(fetchData, ([nextTeam, nextGame]) => { setTeam(nextTeam); setGame(nextGame); });
  const isLeader = team.members.some(member => member.id === user.id && member.role === 'leader');
  // Preview only: the mock repository can add sample teammates so pins can be assigned.
  const canAddDemoMember = typeof repository.addDemoMember === 'function' && isLeader
    && demoMembers.some(sample => !team.members.some(member => member.id === sample.id));
  async function addDemoMember() {
    const next = await action.run(() => repository.addDemoMember({ teamId: team.id, userId: user.id }));
    if (next) setTeam(next);
  }
  async function copyCode() {
    const ok = await action.run(async () => {
      const copied = await Clipboard.setStringAsync(team.inviteCode);
      if (!copied) throw new Error('コピーできませんでした。コードを手動で共有してください。');
      return true;
    });
    if (ok) setCopied(true);
  }
  async function start() {
    if (game) { onResume(game, null, team); return; }
    const challenge = await action.run(() => repository.drawChallenge({ teamId: team.id, userId: user.id }));
    if (challenge) onDrawChallenge(challenge, team);
  }
  const footer = game || isLeader
    ? <Button label={game ? 'チェックインを再開する' : 'お題を引く →'} onPress={start} busy={action.busy} disabled={polling.loading || Boolean(polling.error)} />
    : <View style={styles.wait}><Text style={[textStyles.body, { textAlign: 'center' }]}>リーダーが開始するまでお待ちください</Text></View>;
  return <Screen title="チームルーム" onBack={back} footer={footer}>
    <View style={styles.intro}><Text style={textStyles.title}>{team.name}</Text><Text style={textStyles.body}>コードを送って、仲間を集めよう。</Text></View>
    <Card style={styles.invite}>
      <Text style={styles.inviteLabel}>招待コード</Text>
      <View style={styles.codeRow}><Text selectable style={styles.code}>{team.inviteCode}</Text><Button label={copied ? 'コピー済み' : 'コピー'} variant="secondary" onPress={copyCode} disabled={action.busy} style={styles.copyButton} /></View>
      <View style={styles.divider} />
      <Button variant="ghost" label="招待コードを共有する ↗" onPress={() => action.run(() => Share.share({ message: `${team.name}で一緒に地図を描こう！ 招待コード：${team.inviteCode}` }))} disabled={action.busy} style={styles.share} />
    </Card>
    {copied && <Message tone="success">招待コードをコピーしました</Message>}
    <Message>{action.error || polling.error}</Message>
    <View style={styles.memberSection}>
      <View style={styles.memberHeading}><Text style={textStyles.heading}>参加メンバー {team.members.length}人</Text><Button label="更新" variant="ghost" onPress={polling.refresh} style={styles.refresh} /></View>
      <Card style={styles.members}>{team.members.map((member, index) => <View key={member.id} style={[styles.member, index > 0 && styles.memberBorder]}>
        <Avatar color={member.color} size={40} /><Text style={styles.memberName}>{member.name}</Text>
        {member.role === 'leader' ? <View style={styles.badge}><Text style={styles.badgeText}>リーダー</Text></View> : <Text style={styles.present}>● 参加中</Text>}
      </View>)}</Card>
      {canAddDemoMember && <Button variant="ghost" label="サンプルメンバーを追加（プレビュー）" onPress={addDemoMember} busy={action.busy} style={styles.refresh} />}
    </View>
  </Screen>;
}
const styles = StyleSheet.create({
  intro: { gap: 6 }, invite: { backgroundColor: colors.ink, gap: 12 }, inviteLabel: { color: colors.mint, fontSize: 14, fontWeight: '700' },
  codeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }, code: { color: colors.surface, fontSize: 34, fontWeight: '800', letterSpacing: 1 },
  copyButton: { backgroundColor: colors.mint, minHeight: 42, paddingVertical: 10, borderRadius: 14 },
  divider: { height: 1, backgroundColor: '#FFFFFF30', marginTop: 4 }, share: { backgroundColor: colors.primarySoft, minHeight: 42, paddingVertical: 8 },
  memberSection: { gap: 8 }, memberHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, refresh: { minHeight: 44, paddingVertical: 8 },
  members: { paddingVertical: 0, paddingHorizontal: 16 }, member: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 12 }, memberBorder: { borderTopWidth: 1, borderTopColor: colors.line },
  memberName: { flex: 1, color: colors.ink, fontWeight: '700', fontSize: 16 }, badge: { borderRadius: 20, paddingHorizontal: 12, paddingVertical: 5, backgroundColor: colors.primarySoft }, badgeText: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  present: { color: colors.success, fontSize: 12, fontWeight: '700' }, wait: { paddingVertical: 16 },
});
