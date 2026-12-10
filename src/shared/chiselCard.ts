export const CHISEL_CARD_LINE = 'wls2.card · Import needs an up-to-date WraeclastLedger app\n';
export function isChiselCard(raw: string): boolean {
  const line = raw.trim().split(/\r?\n/, 1)[0];
  return line === CHISEL_CARD_LINE.trimEnd() || line === 'wls2.card';
}
