import { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Circle, Marker, Polyline } from 'react-native-maps';
import { colors } from '../theme';

export default function GameMap({ pins, checkedPinIds = [], selectedPinId, onSelectPin, onMapPress, onMovePin,
  region, position, centerRequest = 0, editable = false, bottomPadding = 280 }) {
  const map = useRef(null);
  const ready = useRef(false);
  const currentPosition = useRef(position);
  currentPosition.current = position;
  const currentRegion = useRef(region);
  currentRegion.current = region;
  const coordinates = pins.length > 2 ? [...pins, pins[0]] : pins;
  const fit = () => {
    if (pins.length > 1) map.current?.fitToCoordinates(pins, { edgePadding: { top: 110, right: 40, bottom: bottomPadding + 30, left: 40 }, animated: false });
  };
  // Only an explicit centerRequest moves the camera; polled region/pins/position updates must not.
  useEffect(() => {
    if (centerRequest && ready.current && currentPosition.current) {
      map.current?.animateToRegion({ ...currentRegion.current, ...currentPosition.current }, 400);
    }
  }, [centerRequest]);
  return <MapView ref={map} style={StyleSheet.absoluteFill} initialRegion={region}
    onMapReady={() => { ready.current = true; fit(); }} showsCompass={false} showsMyLocationButton={false}
    onPress={event => { if (editable && event.nativeEvent.action !== 'marker-press') onMapPress?.(event.nativeEvent.coordinate); }}
    mapPadding={{ top: 80, right: 0, bottom: bottomPadding, left: 0 }}>
    {coordinates.length > 1 && <><Polyline coordinates={coordinates} strokeColor={colors.surface} strokeWidth={8} /><Polyline coordinates={coordinates} strokeColor={colors.primary} strokeWidth={4} /></>}
    {pins.length > 2 && pins.map((pin, index) => {
      const next = pins[(index + 1) % pins.length];
      return checkedPinIds.includes(pin.id) && checkedPinIds.includes(next.id)
        ? <Polyline key={`completed-${pin.id}`} coordinates={[pin, next]} strokeColor={colors.success} strokeWidth={4} /> : null;
    })}
    {pins.map((pin, index) => {
      const checked = checkedPinIds.includes(pin.id);
      const selected = selectedPinId === pin.id;
      return <Marker key={`${pin.id}-${checked}-${selected}`} coordinate={pin} draggable={editable}
        anchor={{ x: 0.5, y: 0.5 }} title={`ピン${index + 1}${checked ? ' 到達済み' : ''}`}
        onPress={event => { event.stopPropagation(); onSelectPin?.(pin.id); }}
        onDragEnd={event => onMovePin?.(pin.id, event.nativeEvent.coordinate)}>
        <View style={[styles.markerOuter, selected && styles.selected]}><View style={[styles.marker, { backgroundColor: checked ? colors.success : colors.primary }]}><Text style={styles.number}>{checked ? '✓' : index + 1}</Text></View></View>
      </Marker>;
    })}
    {position && <>
      {Number.isFinite(position.accuracy) && position.accuracy >= 0 && <Circle center={position} radius={position.accuracy} strokeWidth={0} fillColor="#2176ED22" />}
      <Marker coordinate={position} anchor={{ x: 0.5, y: 0.5 }} title="現在地"><View style={styles.location} /></Marker>
    </>}
  </MapView>;
}
const styles = StyleSheet.create({
  markerOuter: { padding: 5, borderRadius: 30, backgroundColor: 'transparent' }, selected: { backgroundColor: colors.yellow },
  marker: { width: 32, height: 32, borderRadius: 18, borderWidth: 3, borderColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  number: { color: colors.surface, fontSize: 15, fontWeight: '800' }, location: { height: 20, width: 20, borderRadius: 12, backgroundColor: colors.blue, borderWidth: 3, borderColor: colors.surface },
});
