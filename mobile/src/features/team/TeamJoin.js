import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Button, Message, Screen, textStyles } from '../../components/ui';
import TeamPreview from './TeamPreview';
import { rules } from '../../config.mjs';
import { normalizeCode, validCode } from '../../domain.mjs';
import { useAsyncAction, useBack } from '../../hooks';
import { colors } from '../../theme';

export default function TeamJoin({ user, repository, onBack, onJoined }) {
  const [code, setCode] = useState('');
  const [focused, setFocused] = useState(false);
  const [preview, setPreview] = useState(null);
  const [checking, setChecking] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const action = useAsyncAction();
  const back = useCallback(() => { if (!action.busy) onBack(); }, [action.busy, onBack]);
  useBack(back);
  useEffect(() => {
    let active = true;
    setPreview(null); setPreviewError(''); setChecking(false);
    if (!validCode(code, rules)) return;
    setChecking(true);
    const timer = setTimeout(async () => {
      try {
        const team = await repository.previewInvite(code);
        if (active) setPreview({ code, team });
      } catch (error) {
        if (active) setPreviewError(error instanceof Error ? error.message : '招待先を確認できませんでした。');
      } finally { if (active) setChecking(false); }
    }, rules.inviteDebounceMs);
    return () => { active = false; clearTimeout(timer); };
  }, [code, repository]);
  const ready = preview?.code === code && validCode(code, rules);
  const team = ready ? preview.team : null;
  const leader = team?.members.find(member => member.role === 'leader');
  async function join() {
    if (!ready) return;
    const joined = await action.run(() => repository.joinTeam({ code, user }));
    if (joined) onJoined(joined);
  }
  async function paste() {
    const text = await action.run(() => Clipboard.getStringAsync());
    if (text !== null) setCode(normalizeCode(text));
  }
  const malformed = code.length > rules.inviteLength || /[^A-Z0-9]/.test(code);
  return <Screen title="チームに参加" onBack={back}
    footer={<Button label="このチームに参加する" onPress={join} disabled={!ready} busy={action.busy} />}>
    <View style={styles.intro}><Text style={textStyles.title}>招待コードを入力</Text><Text style={textStyles.body}>仲間から届いた6文字を入力してください。</Text></View>
    <View style={styles.field}>
      <Text style={textStyles.label}>招待コード</Text>
      <View style={styles.inputWrap}>
        <View style={styles.cells} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {Array.from({ length: rules.inviteLength }, (_, index) => <View key={index} style={[styles.cell, focused && index === Math.min(code.length, rules.inviteLength - 1) && styles.activeCell]}><Text style={styles.character}>{code[index] || ''}</Text></View>)}
        </View>
        <TextInput accessibilityLabel="招待コード" value={code} onChangeText={text => { setCode(normalizeCode(text)); action.setError(''); }}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} editable={!action.busy} autoCapitalize="characters" autoCorrect={false}
          autoComplete="off" caretHidden style={styles.input} returnKeyType="done" onSubmitEditing={join} />
      </View>
      {malformed && <Message>英数字6文字の招待コードを入力してください。</Message>}
      <Button variant="ghost" label="クリップボードから貼り付け" onPress={paste} disabled={action.busy} style={styles.paste} />
      {checking && <View style={styles.checking}><ActivityIndicator color={colors.primary} /><Text style={textStyles.body}>参加先を確認しています…</Text></View>}
      <Message>{previewError || action.error}</Message>
    </View>
    {team && <TeamPreview title="参加先を確認" name={team.name} user={leader} description={`リーダー ${leader?.name ?? ''} / 現在${team.members.length}人`} />}
  </Screen>;
}
const styles = StyleSheet.create({
  intro: { paddingTop: 20, gap: 12 }, field: { marginTop: 20, gap: 12 }, inputWrap: { height: 64 },
  cells: { flexDirection: 'row', gap: 6, height: '100%' }, cell: { flex: 1, backgroundColor: colors.surface, borderRadius: 12, borderWidth: 2, borderColor: colors.surface, justifyContent: 'center', alignItems: 'center' },
  activeCell: { borderColor: colors.primary }, character: { color: colors.ink, fontSize: 25, fontWeight: '800' },
  input: { ...StyleSheet.absoluteFillObject, color: 'transparent', backgroundColor: 'transparent', fontSize: 24 },
  paste: { alignSelf: 'flex-start', paddingHorizontal: 0 }, checking: { flexDirection: 'row', gap: 8, alignItems: 'center' },
});
