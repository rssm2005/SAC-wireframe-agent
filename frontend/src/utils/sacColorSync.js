/**
 * Phase 7 Synchronized Blue Color System (SAP Analytics Cloud Principle).
 * Assigns deterministic blue-only series colors so the SAME dimension member
 * or measure uses the exact same shade across charts on a dashboard.
 * Green (#16865B) and Red (#D14352) are reserved strictly for semantic
 * favorable/unfavorable variance indicators.
 */

export const SAC_BLUE_PALETTE = {
  deepNavy: '#102D4F',
  navy: '#12345A',
  primaryBlue: '#1769B0',
  secondaryBlue: '#2788D8',
  skyBlue: '#66A9DF',
  lightBlue: '#A9D0EF',
  paleBlue: '#DCECF9',
  canvas: '#F3F8FC',
  white: '#FFFFFF',
  text: '#172B45',
  muted: '#64748B',
  border: '#DCE6F1',
};

export const SAC_BLUE_SERIES = [
  '#1769B0',
  '#102D4F',
  '#2788D8',
  '#66A9DF',
  '#A9D0EF',
  '#12345A',
];

function hashKey(str) {
  let h = 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function getSynchronizedBlueColor(key, explicitIndex = null) {
  if (explicitIndex !== null && explicitIndex >= 0) {
    return SAC_BLUE_SERIES[explicitIndex % SAC_BLUE_SERIES.length];
  }
  return SAC_BLUE_SERIES[hashKey(key) % SAC_BLUE_SERIES.length];
}
