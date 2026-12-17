import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from './Icon';
import { colors, radius, space } from '../theme';

export function Button({ label, onPress, variant = 'primary', disabled = false, busy = false, icon, style }) {
  const foreground = variant === 'primary' ? colors.surface : colors.primary;
  return <Pressable onPress={onPress} disabled={disabled || busy} accessibilityRole="button"
    accessibilityLabel={label} accessibilityState={{ disabled: disabled || busy, busy }}
    style={({ pressed }) => [styles.button, variant === 'primary' ? styles.primary : variant === 'secondary' ? styles.secondary : styles.ghost,
      (disabled || busy) && styles.disabled, pressed && styles.pressed, style]}>
    {busy ? <ActivityIndicator color={foreground} /> : <>
      <Text style={[styles.buttonText, { color: foreground }]}>{label}</Text>
      {icon && <Icon name={icon} color={foreground} size={20} />}
    </>}
  </Pressable>;
}

export function IconButton({ name, label, onPress, disabled = false }) {
  return <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{ disabled }} style={({ pressed }) => [styles.iconButton, disabled && styles.disabled, pressed && styles.pressed]}>
    <Icon name={name} />
  </Pressable>;
}

export function Header({ title, onBack, right, floating = false }) {
  return <View style={[styles.header, floating && styles.floatingHeader]}>
    <View style={styles.headerSide}>{onBack && <IconButton name="back" label="戻る" onPress={onBack} />}</View>
    <View style={[styles.headerTitleWrap, floating && styles.headerPill]}><Text accessibilityRole="header" style={styles.headerTitle}>{title}</Text></View>
    <View style={styles.headerSide}>{right}</View>
  </View>;
}

export function Card({ children, tone = 'white', style }) {
  return <View style={[styles.card, { backgroundColor: tone === 'purple' ? colors.primarySoft : colors.surface }, style]}>{children}</View>;
}

export function Message({ children, tone = 'error' }) {
  if (!children) return null;
  const color = tone === 'error' ? colors.error : tone === 'success' ? colors.success : colors.muted;
  return <Text accessibilityLiveRegion="polite" style={[styles.message, { color }]}>{children}</Text>;
}

export function Screen({ title, onBack, right, footer, children }) {
  return <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.screen}>
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <Header title={title} onBack={onBack} right={right} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>{children}</ScrollView>
      {footer && <View style={styles.footer}>{footer}</View>}
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

export function BottomSheet({ visible, onClose, busy = false, children }) {
  const insets = useSafeAreaInsets();
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={() => !busy && onClose()}>
    <View style={styles.modal}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => !busy && onClose()} accessibilityRole="button" accessibilityLabel="パネルを閉じる" disabled={busy} />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, space.lg) }]} accessibilityViewIsModal>
        <View style={styles.handle} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetContent}>{children}</ScrollView>
      </View>
    </View>
  </Modal>;
}

export const textStyles = StyleSheet.create({
  title: { color: colors.ink, fontSize: 26, fontWeight: '800', lineHeight: 38 },
  body: { color: colors.muted, fontSize: 14, lineHeight: 24, fontWeight: '500' },
  label: { color: colors.ink, fontSize: 14, fontWeight: '700' },
  heading: { color: colors.ink, fontSize: 20, fontWeight: '800', lineHeight: 29 },
  purple: { color: colors.primary, fontWeight: '700' },
});

const styles = StyleSheet.create({
  flex: { flex: 1 }, screen: { flex: 1, backgroundColor: colors.background },
  header: { minHeight: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 8 },
  floatingHeader: { marginTop: 12 }, headerSide: { width: 44, alignItems: 'center' },
  headerTitleWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  headerPill: { backgroundColor: colors.surface, borderRadius: 26, paddingHorizontal: 8 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  iconButton: { width: 44, height: 44, backgroundColor: colors.surface, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: 56, borderRadius: radius.button, paddingVertical: 15, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  buttonText: { fontSize: 16, fontWeight: '800', textAlign: 'center', flexShrink: 1 },
  primary: { backgroundColor: colors.primary }, secondary: { backgroundColor: colors.primarySoft }, ghost: { backgroundColor: 'transparent' },
  disabled: { opacity: 0.42 }, pressed: { opacity: 0.75 },
  card: { padding: space.page, borderRadius: radius.card },
  message: { fontSize: 13, lineHeight: 21, paddingVertical: 8 },
  content: { padding: space.page, paddingBottom: space.xl, gap: space.xl, flexGrow: 1 },
  footer: { paddingHorizontal: space.page, paddingTop: space.md, paddingBottom: space.md, backgroundColor: colors.background },
  modal: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(28,43,59,0.45)' },
  sheet: { maxHeight: '85%', width: '100%', maxWidth: 600, alignSelf: 'center', backgroundColor: colors.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet },
  handle: { width: 44, height: 4, borderRadius: 3, backgroundColor: colors.line, alignSelf: 'center', marginTop: 12, marginBottom: 12 },
  sheetContent: { paddingHorizontal: space.xl, paddingBottom: space.sm, gap: space.lg },
});
