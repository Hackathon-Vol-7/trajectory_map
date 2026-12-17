import Svg, { Circle, Path } from 'react-native-svg';
import { colors } from '../theme';

export default function Avatar({ color = 'mint', size = 44 }) {
  return <Svg width={size} height={size} viewBox="0 0 56 56" accessible={false}>
    <Circle cx="28" cy="28" r="28" fill={colors[color] ?? colors.mint} />
    <Circle cx="21" cy="24" r="2.5" fill={colors.ink} /><Circle cx="35" cy="24" r="2.5" fill={colors.ink} />
    <Circle cx="14" cy="31" r="3" fill="#FF9587" /><Circle cx="42" cy="31" r="3" fill="#FF9587" />
    <Path d="M23 32q5 7 10 0" fill="none" stroke={colors.ink} strokeWidth="2.3" strokeLinecap="round" />
  </Svg>;
}
