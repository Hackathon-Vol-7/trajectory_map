import { Fragment, useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Circle, Marker, Polyline } from 'react-native-maps';
import { colors } from '../theme';

// Stable default so the teammate layers do not redraw on every render.
const noTeammates = [];
const noPath = [];

export default function GameMap({ pins, checkedPinIds = [], selectedPinId, onSelectPin, onMapPress, onMovePin,
  region, position, walkingPath = [], walkedPath = [], teammates = noTeammates, outlinePath = noPath, centerRequest = 0, editable = false, bottomPadding = 280 }) {
  const map = useRef(null);
  const ready = useRef(false);
  const currentPosition = useRef(position);
  currentPosition.current = position;
  const currentRegion = useRef(region);
  currentRegion.current = region;
  // Road-following outline when available; otherwise straight sides between the pins.
  const coordinates = outlinePath.length > 1 ? outlinePath : pins.length > 2 ? [...pins, pins[0]] : pins;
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
    {coordinates.length > 1 && <><Polyline coordinates={coordinates} strokeColor={colors.surface} strokeWidth={8} /><Polyline coordinates={coordinates} strokeColor={colors.primary} strokeWidth={3} lineDashPattern={[8, 8]} /></>}
    {teammates.filter(mate => mate.trail.length > 1).map(mate => <Fragment key={`trail-${mate.id}`}>
      <Polyline coordinates={mate.trail} strokeColor={`${colors.surface}E6`} strokeWidth={6} /><Polyline coordinates={mate.trail} strokeColor={`${mate.color}E6`} strokeWidth={4} />
    </Fragment>)}
    {walkingPath.length > 1 && <Polyline coordinates={walkingPath} strokeColor={colors.blue} strokeWidth={5} />}
    {walkedPath.length > 1 && <Polyline coordinates={walkedPath} strokeColor={colors.success} strokeWidth={5} />}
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
    {teammates.filter(mate => mate.position).map(mate => <Marker key={`mate-${mate.id}`} coordinate={mate.position} anchor={{ x: 0.5, y: 0.5 }} title={`${mate.name}の現在地`} tappable={false}>
      <View style={[styles.mate, { backgroundColor: mate.color }]}><Text style={styles.mateInitial}>{mate.name.slice(0, 1)}</Text></View>
    </Marker>)}
    {position && <>
      {Number.isFinite(position.accuracy) && position.accuracy >= 0 && <Circle center={position} radius={position.accuracy} strokeWidth={0} fillColor="#2176ED22" />}
      <Marker coordinate={position} anchor={{ x: 0.5, y: 0.5 }} title="現在地"><View style={styles.location} /></Marker>
    </>}
  </MapView>;
}
const styles = StyleSheet.create({
  markerOuter: { padding: 5, borderRadius: 30, backgroundColor: 'transparent' }, selected: { backgroundColor: colors.yellow },
  marker: { width: 32, height: 32, borderRadius: 18, borderWidth: 3, borderColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  mate: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.surface, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 2 }, mateInitial: { color: colors.surface, fontSize: 12, fontWeight: '800' },
  number: { color: colors.surface, fontSize: 15, fontWeight: '800' }, location: { height: 20, width: 20, borderRadius: 12, backgroundColor: colors.blue, borderWidth: 3, borderColor: colors.surface },
});
