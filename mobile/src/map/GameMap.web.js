import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { mapConfig } from '../config.mjs';
import { colors } from '../theme';

const latLng = point => [point.latitude, point.longitude];
const attributionStyle = { color: '#31566A', fontSize: 10 };

// Stable default so the teammate layers do not redraw on every render.
const noTeammates = [];
const noPath = [];

export default function GameMap({ pins, checkedPinIds = [], selectedPinId, onSelectPin, onMapPress, onMovePin,
  region, position, walkingPath = [], walkedPath = [], teammates = noTeammates, outlinePath = noPath, centerRequest = 0, editable, bottomPadding = 280, reserveLocate = false }) {
  const { size, gap, attributionHeight } = mapConfig.controls;
  const cameraBottom = bottomPadding + attributionHeight + gap + (reserveLocate ? size + gap : 0);
  const container = useRef(null), map = useRef(null), tiles = useRef(null), layers = useRef(null);
  const latest = useRef(null);
  latest.current = { pins, region, position, editable, onMapPress, onSelectPin, onMovePin };
  const [tileError, setTileError] = useState(false);
  function fit() {
    const current = latest.current;
    if (!map.current) return;
    if (current.pins.length) map.current.fitBounds(L.latLngBounds(current.pins.map(latLng)), { paddingTopLeft: [40, 90], paddingBottomRight: [40, 30], maxZoom: mapConfig.initialZoom, animate: false });
    else map.current.setView(latLng(current.region), mapConfig.initialZoom);
  }
  useEffect(() => {
    const instance = L.map(container.current, { zoomControl: false, attributionControl: false,
      minZoom: mapConfig.minZoom, maxZoom: mapConfig.maxZoom, zoomAnimation: false, fadeAnimation: false });
    map.current = instance;
    tiles.current = L.tileLayer(mapConfig.tileUrl, { maxZoom: mapConfig.maxZoom, keepBuffer: 0, updateWhenIdle: true }).addTo(instance);
    tiles.current.on('tileerror', () => setTileError(true));
    layers.current = { pins: L.layerGroup().addTo(instance), current: L.layerGroup().addTo(instance), paths: L.layerGroup().addTo(instance), mates: L.layerGroup().addTo(instance) };
    instance.on('click', event => {
      if (latest.current.editable) latest.current.onMapPress?.({ latitude: event.latlng.lat, longitude: event.latlng.lng });
    });
    fit();
    const observer = new ResizeObserver(() => instance.invalidateSize({ pan: false }));
    observer.observe(container.current);
    return () => { observer.disconnect(); instance.remove(); map.current = null; layers.current = null; };
  }, []);
  useEffect(() => { map.current?.invalidateSize({ pan: false }); }, [bottomPadding]);
  useEffect(() => {
    if (centerRequest && latest.current.position) map.current?.panTo(latLng(latest.current.position), { animate: false });
  }, [centerRequest]);
  useEffect(() => {
    const group = layers.current?.pins;
    if (!group) return;
    group.clearLayers();
    pins.forEach((pin, index) => {
      const checked = checkedPinIds.includes(pin.id), selected = selectedPinId === pin.id;
      const element = document.createElement('div');
      element.textContent = checked ? '✓' : String(index + 1);
      Object.assign(element.style, { width: '34px', height: '34px', borderRadius: '50%', border: '3px solid white', boxSizing: 'border-box',
        display: 'flex', alignItems: 'center', justifyContent: 'center', background: checked ? colors.success : colors.primary,
        color: 'white', fontWeight: '800', fontSize: '15px', boxShadow: selected ? `0 0 0 5px ${colors.yellow}` : '0 1px 4px #0005' });
      const marker = L.marker(latLng(pin), { icon: L.divIcon({ html: element, className: '', iconSize: [34, 34], iconAnchor: [17, 17] }),
        draggable: Boolean(editable), keyboard: true, title: `ピン${index + 1}${checked ? ' 到達済み' : ''}` }).addTo(group);
      marker.getElement()?.setAttribute('aria-label', `ピン${index + 1}${checked ? ' 到達済み' : ''}`);
      marker.on('click', () => latest.current.onSelectPin?.(pin.id));
      marker.on('dragend', () => { const point = marker.getLatLng(); latest.current.onMovePin?.(pin.id, { latitude: point.lat, longitude: point.lng }); });
    });
  }, [pins, checkedPinIds, selectedPinId, editable]);
  useEffect(() => {
    const group = layers.current?.paths;
    if (!group) return;
    group.clearLayers();
    // Road-following outline when available; otherwise straight sides between the pins.
    const outline = outlinePath.length > 1 ? outlinePath : pins.length > 2 ? [...pins, pins[0]] : pins;
    if (outline.length > 1) L.polyline(outline.map(latLng), { color: colors.primary, weight: 3, dashArray: '7 7', interactive: false }).addTo(group);
    for (const mate of teammates) {
      if (mate.trail.length < 2) continue;
      L.polyline(mate.trail.map(latLng), { color: colors.surface, weight: 6, opacity: 0.9, interactive: false }).addTo(group);
      L.polyline(mate.trail.map(latLng), { color: mate.color, weight: 4, opacity: 0.9, interactive: false }).addTo(group);
    }
    if (walkingPath.length > 1) L.polyline(walkingPath.map(latLng), { color: colors.blue, weight: 5, interactive: false }).addTo(group);
    if (walkedPath.length > 1) L.polyline(walkedPath.map(latLng), { color: colors.success, weight: 5, interactive: false }).addTo(group);
  }, [pins, outlinePath, walkingPath, walkedPath, teammates]);
  useEffect(() => {
    const group = layers.current?.mates;
    if (!group) return;
    group.clearLayers();
    for (const mate of teammates) {
      if (!mate.position) continue;
      const element = document.createElement('div');
      element.textContent = mate.name.slice(0, 1);
      element.setAttribute('aria-label', `${mate.name}の現在地`);
      Object.assign(element.style, { width: '24px', height: '24px', borderRadius: '50%', border: `2px solid ${colors.surface}`, boxSizing: 'border-box', boxShadow: '0 1px 4px #0005',
        display: 'flex', alignItems: 'center', justifyContent: 'center', background: mate.color, color: colors.surface, fontWeight: '800', fontSize: '12px' });
      L.marker(latLng(mate.position), { icon: L.divIcon({ html: element, className: '', iconSize: [24, 24], iconAnchor: [12, 12] }), interactive: false, keyboard: false }).addTo(group);
    }
  }, [teammates]);
  useEffect(() => {
    const group = layers.current?.current;
    if (!group) return;
    group.clearLayers();
    if (!position) return;
    if (Number.isFinite(position.accuracy) && position.accuracy >= 0) L.circle(latLng(position), { radius: position.accuracy, color: colors.blue, weight: 0, fillOpacity: 0.15, interactive: false }).addTo(group);
    L.circleMarker(latLng(position), { radius: 8, color: 'white', weight: 3, fillColor: colors.blue, fillOpacity: 1, interactive: false }).addTo(group);
  }, [position]);
  return <View style={[StyleSheet.absoluteFill, { zIndex: 0, overflow: 'hidden' }]}>
    <div ref={container} aria-label="実地図。ドラッグで移動できます。" style={{ position: 'absolute', inset: `0 0 ${bottomPadding + attributionHeight}px 0`, zIndex: 0, background: '#E8EDF4' }} />
    <View style={[styles.camera, { bottom: cameraBottom }]}>
      {[['＋', '拡大', () => map.current?.zoomIn()], ['−', '縮小', () => map.current?.zoomOut()], ['全体', '地図全体を表示', fit]].map(([label, name, action], index) =>
        <Pressable key={name} accessibilityRole="button" accessibilityLabel={name} onPress={action} style={[styles.zoom, { width: size, height: size }, index > 0 && styles.divider]}>
          <Text style={[styles.zoomText, name === '地図全体を表示' && styles.fitText]}>{label}</Text>
        </Pressable>)}
    </View>
    {tileError && <View style={[styles.error, { bottom: bottomPadding + attributionHeight + 4 }]}><Text style={styles.errorText}>地図を読み込めません。通信を確認してください。</Text><Pressable accessibilityRole="button" accessibilityLabel="地図を再読み込み" onPress={() => { setTileError(false); tiles.current?.redraw(); }}><Text>再読み込み</Text></Pressable></View>}
    <View style={[styles.attribution, { bottom: bottomPadding, height: attributionHeight }]}>
      <a style={attributionStyle} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
      <a style={attributionStyle} href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noreferrer">経路: FOSSGIS / OSRM</a>
      <a style={attributionStyle} href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">地図を修正</a>
    </View>
  </View>;
}
const styles = StyleSheet.create({
  camera: { position: 'absolute', right: 18, backgroundColor: 'white', borderRadius: 12, overflow: 'hidden', boxShadow: '0 1px 4px #0003' },
  zoom: { alignItems: 'center', justifyContent: 'center' }, divider: { borderTopWidth: 1, borderTopColor: colors.line },
  zoomText: { fontSize: 18, color: colors.ink }, fitText: { fontSize: 13, fontWeight: '700' },
  attribution: { position: 'absolute', left: 0, right: 0, paddingHorizontal: 8, backgroundColor: '#FFFFFFEE', flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center', justifyContent: 'center' },
  error: { position: 'absolute', left: 8, right: 8, backgroundColor: 'white', padding: 8, borderRadius: 8, gap: 4 }, errorText: { fontSize: 12, color: colors.ink },
});
