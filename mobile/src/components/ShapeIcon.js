import { View } from 'react-native';
import Svg, { Circle, Polygon } from 'react-native-svg';
import { unitVertices } from '../challenges.mjs';
import { colors } from '../theme';

const FILL_RATIO = 0.8;

// Draws the challenge shape by joining its vertices in connection order (docs/spec/components/shape-icon.md).
export default function ShapeIcon({ shape, size, color = colors.primary }) {
  const vertices = unitVertices(shape);
  const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' };
  if (!vertices.length) return <View style={{ width: size, height: size }} {...hidden} />;
  const xs = vertices.map(v => v.x), ys = vertices.map(v => v.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = size * FILL_RATIO / Math.max(maxX - minX, maxY - minY);
  const points = vertices.map(v => ({
    x: size / 2 + (v.x - (minX + maxX) / 2) * scale,
    y: size / 2 - (v.y - (minY + maxY) / 2) * scale, // y up in the unit shape, down on screen
  }));
  return <View style={{ width: size, height: size }} {...hidden}>
    <Svg width={size} height={size}>
      <Polygon points={points.map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke={color}
        strokeWidth={Math.max(2, size / 24)} strokeLinejoin="round" />
      {points.map((p, index) => <Circle key={index} cx={p.x} cy={p.y} r={Math.max(2.5, size / 18)} fill={color} />)}
    </Svg>
  </View>;
}
