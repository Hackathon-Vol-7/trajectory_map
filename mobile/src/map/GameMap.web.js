import { useEffect, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, G, Path, Pattern, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { colors } from '../theme';

function initialCamera(pins, region) {
  if (pins.length < 2) return region;
  const lats = pins.map(pin => pin.latitude), lngs = pins.map(pin => pin.longitude);
  return { latitude: (Math.max(...lats) + Math.min(...lats)) / 2, longitude: (Math.max(...lngs) + Math.min(...lngs)) / 2,
    latitudeDelta: Math.max(0.001, Math.max(...lats) - Math.min(...lats)) * 1.4,
    longitudeDelta: Math.max(0.001, Math.max(...lngs) - Math.min(...lngs)) * 1.35 };
}

export default function GameMap({ pins, checkedPinIds = [], selectedPinId, onSelectPin, onMapPress, region, position, centerRequest = 0, editable, bottomPadding = 280 }) {
  const [size, setSize] = useState({ width: 360, height: 760 });
  const [camera, setCamera] = useState(() => initialCamera(pins, region));
  const cameraRef = useRef(camera); cameraRef.current = camera;
  const layoutRef = useRef(null);
  const dragStart = useRef(null);
  const dragged = useRef(false);
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, gesture) => Math.abs(gesture.dx) + Math.abs(gesture.dy) > 5,
    onPanResponderGrant: () => { dragStart.current = cameraRef.current; dragged.current = true; },
    onPanResponderMove: (_, gesture) => {
      const start = dragStart.current, layout = layoutRef.current;
      setCamera({ ...start, latitude: Math.max(-85, Math.min(85, start.latitude + gesture.dy / layout.height * start.latitudeDelta)),
        longitude: Math.max(-180, Math.min(180, start.longitude - gesture.dx / layout.width * start.longitudeDelta)) });
    },
    onPanResponderRelease: () => {},
    onPanResponderTerminationRequest: () => true,
  })).current;
  const positionRef = useRef(position); positionRef.current = position;
  useEffect(() => {
    if (centerRequest && positionRef.current) setCamera(value => ({ ...value, latitude: positionRef.current.latitude, longitude: positionRef.current.longitude }));
  }, [centerRequest]);
  const top = 100, visibleHeight = Math.max(120, size.height - bottomPadding - top - 25);
  layoutRef.current = { width: size.width, height: visibleHeight };
  const base = useRef(initialCamera(pins, region)).current;
  const scaleX = base.longitudeDelta / camera.longitudeDelta, scaleY = base.latitudeDelta / camera.latitudeDelta;
  const offsetX = size.width * (0.5 + (base.longitude - camera.longitude) / camera.longitudeDelta) - size.width / 2 * scaleX;
  const offsetY = top + visibleHeight * (0.5 - (base.latitude - camera.latitude) / camera.latitudeDelta) - (top + visibleHeight / 2) * scaleY;
  const project = pin => ({ x: (0.5 + (pin.longitude - camera.longitude) / camera.longitudeDelta) * size.width,
    y: top + (0.5 - (pin.latitude - camera.latitude) / camera.latitudeDelta) * visibleHeight });
  const coordinates = pins.length > 2 ? [...pins, pins[0]] : pins;
  const points = coordinates.map(pin => { const p = project(pin); return `${p.x},${p.y}`; }).join(' ');
  const current = position ? project(position) : null;
  function tap(event) {
    if (dragged.current) { dragged.current = false; return; }
    if (!editable) return;
    const { locationX: x, locationY: y } = event.nativeEvent;
    onMapPress?.({ latitude: camera.latitude + (0.5 - (y - top) / visibleHeight) * camera.latitudeDelta,
      longitude: camera.longitude + (x / size.width - 0.5) * camera.longitudeDelta });
  }
  return <View style={StyleSheet.absoluteFill} onLayout={event => setSize(event.nativeEvent.layout)}>
    <View {...pan.panHandlers} style={[StyleSheet.absoluteFill, { touchAction: 'none' }]}>
    <Pressable style={StyleSheet.absoluteFill} onPressIn={() => { dragged.current = false; }} onPress={tap} accessibilityLabel="地図プレビュー。地点一覧からピンを選択できます。">
      <Svg width={size.width} height={size.height} pointerEvents="none">
        <Defs><Pattern id="blocks" width="58" height="66" patternUnits="userSpaceOnUse" patternTransform="rotate(-14)">
          <Rect width="58" height="66" fill="#F7F6F0" /><Rect x="3" y="3" width="22" height="26" rx="3" fill="#E4E2DB" /><Rect x="30" y="3" width="23" height="26" rx="3" fill="#E7E5DF" /><Rect x="3" y="34" width="22" height="27" rx="3" fill="#E7E5DF" /><Rect x="30" y="34" width="23" height="27" rx="3" fill="#E4E2DB" />
        </Pattern></Defs>
        <G transform={`translate(${offsetX} ${offsetY}) scale(${scaleX} ${scaleY})`}>
        <Rect x={-size.width * 20} y={-size.height * 20} width={size.width * 40} height={size.height * 40} fill="url(#blocks)" />
        <Path d={`M${size.width * 0.96} -20 C${size.width * 0.84} 230, ${size.width * 1.3} 330, ${size.width * 0.65} ${size.height}`} stroke="#A2DBF1" strokeWidth="42" fill="none" />
        <Rect x="38" y="140" width="100" height="100" rx="8" fill="#C3E4C7" transform="rotate(-14 80 190)" />
        <Rect x={size.width - 130} y={size.height * 0.54} width="100" height="120" rx="10" fill="#C3E4C7" transform={`rotate(-14 ${size.width - 80} ${size.height * 0.6})`} />
        <Path d={`M-20 280L${size.width + 20} 185M70 -20L${size.width * 0.7} ${size.height}M-20 470L${size.width + 20} 360`} stroke="white" strokeWidth="15" fill="none" />
        <SvgText x="60" y="195" fontSize="12" fill="#64806D" fontWeight="600">みどり公園</SvgText>
        <SvgText x={size.width * 0.56} y="290" fontSize="12" fill="#6A8078">潮見町</SvgText>
        <SvgText x="60" y="405" fontSize="12" fill="#6A8078">中央通り</SvgText>
        </G>
        {points && <><Polyline points={points} stroke="white" strokeWidth="8" fill="none" strokeLinejoin="round" /><Polyline points={points} stroke={colors.primary} strokeWidth="4" fill="none" strokeLinejoin="round" /></>}
        {pins.length > 2 && pins.map((pin, index) => {
          const next = pins[(index + 1) % pins.length];
          if (!checkedPinIds.includes(pin.id) || !checkedPinIds.includes(next.id)) return null;
          const a = project(pin), b = project(next);
          return <Polyline key={pin.id} points={`${a.x},${a.y} ${b.x},${b.y}`} stroke={colors.success} strokeWidth="4" fill="none" />;
        })}
        {current && <><Circle cx={current.x} cy={current.y} r="18" fill="#2176ED33" /><Circle cx={current.x} cy={current.y} r="9" fill={colors.blue} stroke="white" strokeWidth="3" /></>}
      </Svg>
    </Pressable>
    </View>
    {pins.map((pin, index) => {
      const p = project(pin), checked = checkedPinIds.includes(pin.id), selected = selectedPinId === pin.id;
      return <Pressable key={pin.id} onPress={() => onSelectPin?.(pin.id)} accessibilityRole="button"
        accessibilityLabel={`ピン${index + 1}${checked ? ' 到達済み' : ''}`} accessibilityState={{ selected }}
        style={[styles.pin, { left: p.x - 22, top: p.y - 22, backgroundColor: selected ? colors.yellow : 'transparent' }]}>
        <View style={[styles.pinInner, { backgroundColor: checked ? colors.success : colors.primary }]}><Text style={styles.pinText}>{checked ? '✓' : index + 1}</Text></View>
      </Pressable>;
    })}
    <View style={[styles.camera, { bottom: bottomPadding + 70 }]}>
      {[['＋', 0.75, '拡大'], ['−', 1.3, '縮小']].map(([label, scale, name]) => <Pressable key={name} accessibilityRole="button" accessibilityLabel={name}
        style={styles.zoom} onPress={() => setCamera(value => ({ ...value, latitudeDelta: Math.max(0.0001, Math.min(1, value.latitudeDelta * scale)), longitudeDelta: Math.max(0.0001, Math.min(1, value.longitudeDelta * scale)) }))}><Text style={styles.zoomText}>{label}</Text></Pressable>)}
      <Pressable accessibilityRole="button" accessibilityLabel="地図全体を表示" style={styles.zoom} onPress={() => setCamera(initialCamera(pins, region))}><Text>全体</Text></Pressable>
    </View>
    <Text style={[styles.caption, { bottom: bottomPadding + 6 }]}>地図プレビュー・道路は模式図です</Text>
  </View>;
}
const styles = StyleSheet.create({
  pin: { position: 'absolute', width: 44, height: 44, borderRadius: 24, justifyContent: 'center', alignItems: 'center' },
  pinInner: { width: 32, height: 32, borderRadius: 18, borderWidth: 3, borderColor: 'white', alignItems: 'center', justifyContent: 'center' }, pinText: { color: 'white', fontSize: 15, fontWeight: '800' },
  caption: { position: 'absolute', left: 10, color: colors.muted, backgroundColor: '#FFFFFFDD', fontSize: 10, padding: 3, borderRadius: 4 },
  camera: { position: 'absolute', right: 18, gap: 4 }, zoom: { backgroundColor: 'white', width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, zoomText: { color: colors.ink, fontSize: 22 },
});
