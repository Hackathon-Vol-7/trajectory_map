import * as Location from 'expo-location';
import { rules } from '../config.mjs';

const position = result => ({
  latitude: result.coords.latitude, longitude: result.coords.longitude,
  accuracy: result.coords.accuracy, timestamp: result.timestamp,
});

export const locationService = {
  getPermission: () => Location.getForegroundPermissionsAsync(),
  requestPermission: () => Location.requestForegroundPermissionsAsync(),
  async getPosition() {
    let timeout;
    try {
      return await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).then(position),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('現在地を取得できませんでした。屋外で再測位してください。')), rules.locationTimeoutMs); }),
      ]);
    } finally { clearTimeout(timeout); }
  },
  async watchPosition(onPosition, onError) {
    const subscription = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, timeInterval: 3000, distanceInterval: 2 },
      result => onPosition(position(result)),
      () => onError(new Error('位置情報を更新できませんでした。再測位してください。')),
    );
    return () => subscription.remove();
  },
};
