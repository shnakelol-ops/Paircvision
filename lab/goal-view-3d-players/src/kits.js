// Demonstration kits. Shamrocks / Carraturk colours are ASSUMED for this audit (not read from the app).
export const KITS = {
  shamrocks: { name: 'Shamrocks', pattern: 'band', primary: '#f4f6f4', secondary: '#15803d', sleeve: 0x15803d, collar: 0x15803d, cuff: 0x15803d,
    shorts: 0x166534, shortsTrim: 0xf4f6f4, socks: 0x166534, sockTop: 0xf4f6f4, boots: 0x111418, bootAccent: 0x22c55e, gloves: 0xf97316,
    numberColor: '#14532d', numberOutline: '#ffffff' },
  carraturk: { name: 'Carraturk', pattern: 'plain', primary: '#1d4ed8', secondary: '#facc15', sleeve: 0xfacc15, collar: 0xfacc15, cuff: 0xfacc15,
    shorts: 0x1e3a8a, shortsTrim: 0xfacc15, socks: 0x1d4ed8, sockTop: 0xfacc15, boots: 0x111418, bootAccent: 0xfacc15, gloves: 0xa3e635,
    numberColor: '#facc15', numberOutline: '#0b1e5a' },
  shamrocksGK: { name: 'Shamrocks GK', pattern: 'plain', primary: '#f97316', secondary: '#111827', sleeve: 0xf97316, collar: 0x111827, cuff: 0x111827,
    shorts: 0x111827, shortsTrim: 0xf97316, socks: 0x111827, sockTop: 0xf97316, boots: 0x111418, bootAccent: 0xf97316, gloves: 0xfde047,
    numberColor: '#111827', numberOutline: '#ffffff' },
  carraturkGK: { name: 'Carraturk GK', pattern: 'plain', primary: '#111827', secondary: '#a3e635', sleeve: 0x111827, collar: 0xa3e635, cuff: 0xa3e635,
    shorts: 0x111827, shortsTrim: 0xa3e635, socks: 0x111827, sockTop: 0xa3e635, boots: 0x111418, bootAccent: 0xa3e635, gloves: 0xf97316,
    numberColor: '#a3e635', numberOutline: '#0a0f1a' },
};

/** Vertex-colour jersey for Concept A (no jersey texture at all). */
export function vertexJersey(kit, THREE) {
  const p = new THREE.Color(kit.primary), s = new THREE.Color(kit.secondary);
  return (v) => (false && kit.pattern === 'band' && v > 0.50 && v < 0.62 ? s : p);
}
