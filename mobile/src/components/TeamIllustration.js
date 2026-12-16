import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Avatar from './Avatar';
import { colors } from '../theme';

export default function TeamIllustration() {
  return <View style={styles.container} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Svg width="100%" height="100%" viewBox="0 0 320 196" preserveAspectRatio="none">
      <Path d="M32 143L93 54 182 129 278 40" stroke={colors.primary} strokeWidth="4" fill="none" />
    </Svg>
    {[['mint', '2%', '59%'], ['peach', '21%', '13%'], ['yellow', '49%', '51%'], ['lavender', '79%', '6%']].map(([color, left, top]) =>
      <View key={color} style={[styles.avatar, { left, top }]}><Avatar color={color} size={48} /></View>)}
  </View>;
}
const styles = StyleSheet.create({
  container: { height: 196, backgroundColor: colors.primarySoft, borderRadius: 26, overflow: 'hidden' },
  avatar: { position: 'absolute', padding: 4, borderRadius: 40, backgroundColor: colors.surface },
});
