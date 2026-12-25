import { beforeEach, describe, expect, it } from 'vitest';

import { chargeSave, resetSaveTime, saveWait } from '@/lib/pages/save-allowance';

describe('the time one writer may take with saves', () => {
  beforeEach(resetSaveTime);

  it('never stands in the way of ordinary saves', () => {
    for (let save = 0; save < 500; save += 1) {
      expect(saveWait('user:a', save * 1000)).toBe(0);
      chargeSave('user:a', 40, save * 1000);
    }
  });

  it('makes whoever sent heavy texts in a row wait, and nobody else', () => {
    for (let save = 0; save < 3; save += 1) {
      expect(saveWait('agent:a', save)).toBe(0);
      chargeSave('agent:a', 2_000, save);
    }
    const wait = saveWait('agent:a', 3);
    expect(wait).toBeGreaterThan(0);
    expect(saveWait('agent:b', 3)).toBe(0);
    // After the wait there is room for one more, not for all of them again.
    const later = 3 + wait * 1000 + 1000;
    expect(saveWait('agent:a', later)).toBe(0);
    chargeSave('agent:a', 2_000, later);
    expect(saveWait('agent:a', later)).toBeGreaterThan(10);
    expect(saveWait('agent:a', later + 5 * 60_000)).toBe(0);
  });
});
