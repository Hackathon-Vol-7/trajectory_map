import { useEffect, useState } from 'react';

const none = [];
const layoutKey = pins => pins.map(pin => `${pin.latitude},${pin.longitude}`).join(';');

// Road-following outline of the shape (docs/spec/services/walking-route.md). Empty while loading,
// disabled, unsupported or failed, so the map falls back to straight sides. Stale responses are ignored.
export function useRoadOutline(service, pins, enabled = true) {
  const [outline, setOutline] = useState({ key: '', path: none });
  const key = layoutKey(pins);
  const supported = typeof service?.roadOutline === 'function';
  useEffect(() => {
    if (!supported || !enabled || pins.length < 2) return;
    let active = true;
    service.roadOutline(pins)
      .then(path => { if (active) setOutline({ key, path }); })
      .catch(() => { if (active) setOutline({ key, path: none }); });
    return () => { active = false; };
    // pins is tracked through its coordinate key so new array references do not refetch.
  }, [service, supported, enabled, key]);
  return supported && enabled && outline.key === key ? outline.path : none;
}
