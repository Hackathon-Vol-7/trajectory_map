import { useCallback, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, Message, Screen, textStyles } from '../../components/ui';
import TeamPreview from './TeamPreview';
import { rules } from '../../config.mjs';
import { nameError } from '../../domain.mjs';
import { useAsyncAction, useBack } from '../../hooks';
import { colors } from '../../theme';

export default function TeamCreate({ user, repository, onBack, onCreated }) {
  const [name, setName] = useState('');
  const action = useAsyncAction();
  const back = useCallback(() => { if (!action.busy) onBack(); }, [action.busy, onBack]);
  useBack(back);
  const validation = nameError(name, rules);
  async function submit() {
    if (validation) return;
    const team = await action.run(() => repository.createTeam({ name: name.trim(), user }));
    if (team) onCreated(team);
  }
  return <Screen title="チームを作成" onBack={back}
    footer={<Button label="作成して仲間を招待する" onPress={submit} disabled={Boolean(validation)} busy={action.busy} />}>
    <View style={styles.intro}><Text style={textStyles.title}>チーム名を決めよう</Text><Text style={textStyles.body}>作成後に招待コードが発行されます。</Text></View>
    <View style={styles.field}>
      <Text style={textStyles.label}>チーム名</Text>
      <TextInput accessibilityLabel="チーム名" placeholder="例：よりみち部" placeholderTextColor={colors.muted}
        value={name} onChangeText={setName} editable={!action.busy} style={styles.input} returnKeyType="done" onSubmitEditing={submit} />
      <Text style={textStyles.body}>招待先にも表示されます</Text>
      {name.length > 0 && validation ? <Message>{validation}</Message> : null}
      <Message>{action.error}</Message>
    </View>
    <TeamPreview title="チームのプレビュー" name={name.trim() || 'チーム名'} user={user} description={`${user.name} / リーダー`} />
  </Screen>;
}
const styles = StyleSheet.create({
  intro: { gap: 12, paddingTop: 20 }, field: { gap: 12, marginTop: 20 },
  input: { minHeight: 60, backgroundColor: colors.surface, borderRadius: 16, paddingHorizontal: 18, paddingVertical: 16, color: colors.ink, fontSize: 20, fontWeight: '700' },
});
