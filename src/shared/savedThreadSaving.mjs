// In the 3.30 Atlas, Subtle Manipulations (27792) has only one neighbour.
// It cannot be a travel node, so the planner must explicitly select it.
export function savedThreadSaving(raw) {
  if (!raw || raw.length > 2048) return null;
  try {
    const url = new URL(raw);
    if (!['https://atlas.wraeclastledger.com', 'https://pathofpathing.com'].includes(url.origin)
      || url.username || url.password || url.pathname !== '/'
      || url.searchParams.getAll('v').join() !== '3.30.0-atlas') return null;
    const hash = url.hash.slice(1);
    if (!/^[A-Za-z0-9_-]+={0,2}$/.test(hash)) return null;
    const rawBytes = atob(hash.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = new DataView(Uint8Array.from(rawBytes, c => c.charCodeAt(0)).buffer);
    // Planner v6 stores desired IDs, excluded IDs, the start node, then two
    // empty lists. The official game export uses a different layout.
    if (bytes.byteLength < 13 || bytes.getUint32(0) !== 6 || bytes.getUint16(4) !== 0) return null;
    const desired = bytes.getUint8(7);
    const excluded = bytes.getUint8(8);
    const count = bytes.getUint8(6);
    if (count !== desired + excluded + 1 || bytes.byteLength !== 11 + count * 2
      || bytes.getUint16(bytes.byteLength - 4) !== 29045 || bytes.getUint16(bytes.byteLength - 2) !== 0) return null;
    const ids = new Set();
    let selected = false;
    for (let i = 0; i < desired + excluded; i++) {
      const id = bytes.getUint16(9 + i * 2);
      if (id === 0 || ids.has(id)) return null;
      ids.add(id);
      if (i < desired && id === 27792) selected = true;
    }
    return selected ? 0.20 : 0;
  } catch {
    return null;
  }
}
