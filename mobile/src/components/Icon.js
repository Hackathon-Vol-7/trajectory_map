import Svg, { Circle, Path } from 'react-native-svg';
import { colors } from '../theme';

const paths = {
  back: 'M15 5l-7 7 7 7', chevron: 'M9 5l7 7-7 7',
  plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l4 5L19 6', arrow: 'M4 12h16m-6-6l6 6-6 6',
  undo: 'M8 5L3 10l5 5M3 10h10a6 6 0 010 12',
  menu: 'M5 6h14M5 12h14M5 18h14',
  target: 'M12 2v4M12 18v4M2 12h4M18 12h4',
  share: 'M14 4h6v6M20 4L9 15M11 5H5v15h15v-6',
  up: 'M5 15l7-7 7 7', down: 'M5 9l7 7 7-7',
  trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
};

export default function Icon({ name, size = 24, color = colors.ink }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
    <Path d={paths[name] ?? paths.plus} stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    {name === 'target' && <><Circle cx="12" cy="12" r="7" stroke={color} strokeWidth="2" fill="none" /><Circle cx="12" cy="12" r="2.7" fill={color} /></>}
  </Svg>;
}
