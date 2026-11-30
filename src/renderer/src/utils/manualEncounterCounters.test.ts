import { expect, it } from 'vitest';
import { encounterCounterFields, sanitizeManualStatistics } from './manualStatistics';
import { overlayCounterSnapshot, parseOverlayCounterId } from './overlayCounters';

it('round-trips each manual encounter and uses the same overlay counter', () => {
  for (const field of Object.values(encounterCounterFields)) {
    const stats = sanitizeManualStatistics({ [field]: 0 });
    expect(stats?.[field]).toBe(0);
    expect(parseOverlayCounterId('stat:' + field)).toEqual({ kind: 'stat', name: field });
    expect(overlayCounterSnapshot('stat:' + field, { [field]: 3 })?.value).toBe(3);
  }
});
