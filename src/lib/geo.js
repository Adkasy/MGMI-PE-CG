import { config } from '../config.js';

const centroids = {
  JAKARTA: [-6.2088, 106.8456], BANDUNG: [-6.9175, 107.6191],
  SEMARANG: [-6.9667, 110.4167], SURABAYA: [-7.2575, 112.7521],
  DENPASAR: [-8.6705, 115.2126], MEDAN: [3.5952, 98.6722], MAKASSAR: [-5.1477, 119.4327],
};
const radians = (degrees) => degrees * Math.PI / 180;

export function haversineKm(a, b) {
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function nearestRegion(lat, lng) {
  let nearest = 'UNKNOWN';
  let distance = config.GEO_MAX_RADIUS_KM;
  for (const [region, [regionLat, regionLng]] of Object.entries(centroids)) {
    const km = haversineKm({ lat, lng }, { lat: regionLat, lng: regionLng });
    if (km <= distance) { distance = km; nearest = region; }
  }
  return nearest;
}
