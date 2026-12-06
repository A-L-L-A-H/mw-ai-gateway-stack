import { describe, expect, it } from 'vitest';
import {
  calculatePreauthMicroIdr, calculateTokenCostMicro, calculateTopupBreakdown,
  formatIdr, idrToMicro, microToIdrFloor,
} from '@calo/core';

describe('money', () => {
  it('converts IDR and micro-IDR both ways', () => {
    expect(idrToMicro(15_000)).toBe(15_000_000_000n);
    expect(microToIdrFloor(15_000_999_999n)).toBe(15_000n);
    expect(formatIdr(15_000)).toBe('Rp 15.000');
  });

  it('rounds token cost up so CALO never under-charges', () => {
    expect(calculateTokenCostMicro('calo-kilat', 1, 1)).toBe(1_500n);
    expect(calculateTokenCostMicro('calo-tuyul', 1000, 1000)).toBe(0n);
  });

  it('bounds preauthorization by model default', () => {
    expect(calculatePreauthMicroIdr('calo-kilat')).toBe(2_048_000n);
    expect(calculatePreauthMicroIdr('calo-kilat', 99_999)).toBe(2_048_000n);
  });

  it('applies payment minimums and the VA flat-fee rule', () => {
    expect(() => calculateTopupBreakdown(9_000, 'qris')).toThrow();
    expect(() => calculateTopupBreakdown(14_000, 'dana')).toThrow();
    const qris = calculateTopupBreakdown(10_000, 'qris');
    expect(qris.mdrCostIdr).toBe(70);
    expect(qris.feePassedToCustomerIdr).toBe(0);
    expect(qris.netCreditedIdr).toBe(10_000);
    const va = calculateTopupBreakdown(50_000, 'va');
    expect(va.feePassedToCustomerIdr).toBe(4_440);
    expect(va.netCreditedIdr).toBe(45_560);
    const vaLarge = calculateTopupBreakdown(100_000, 'va');
    expect(vaLarge.feePassedToCustomerIdr).toBe(0);
  });
});
