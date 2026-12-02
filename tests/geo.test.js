import { expect, test } from 'vitest';
import { haversineKm, nearestRegion } from '../src/lib/geo.js';
import { generateSerial, normalizeSerial } from '../src/lib/serial.js';

test('haversine handles identical, distant and antipodal coordinates', () => {
  const jakarta = { lat: -6.2088, lng: 106.8456 };
  const surabaya = { lat: -7.2575, lng: 112.7521 };
  expect(haversineKm(jakarta, jakarta)).toBe(0);
  expect(haversineKm(jakarta, surabaya)).toBeCloseTo(662.3, 0);
  expect(haversineKm(surabaya, jakarta)).toBe(haversineKm(jakarta, surabaya));
  expect(haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 180 })).toBeCloseTo(Math.PI * 6371);
});

test.each([
  [-6.2088, 106.8456, 'JAKARTA'], [-6.9175, 107.6191, 'BANDUNG'],
  [-6.9667, 110.4167, 'SEMARANG'], [-7.2575, 112.7521, 'SURABAYA'],
  [-8.6705, 115.2126, 'DENPASAR'], [3.5952, 98.6722, 'MEDAN'],
  [-5.1477, 119.4327, 'MAKASSAR'], [0, 0, 'UNKNOWN'],
  [-4.9, 106.8456, 'JAKARTA'], [-4.8, 106.8456, 'UNKNOWN'],
])('nearest region at %s,%s is %s', (lat, lng, region) => {
  expect(nearestRegion(lat, lng)).toBe(region);
});

test('serials use twelve random Crockford symbols and normalize consumer input', () => {
  const serials = Array.from({ length: 1000 }, generateSerial);
  for (const serial of serials) expect(serial).toMatch(/^MG-(?:[0-9A-HJKMNP-TV-Z]{4}-){2}[0-9A-HJKMNP-TV-Z]{4}$/);
  expect(new Set(serials).size).toBe(serials.length);
  expect(normalizeSerial(' mg-7k3q-zb9d-4m2x ')).toBe('MG-7K3Q-ZB9D-4M2X');
});
