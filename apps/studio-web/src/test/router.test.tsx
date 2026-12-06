import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { navigate, usePath } from '../lib/router.tsx';

afterEach(() => {
  cleanup();
  window.history.replaceState({}, '', '/');
});

describe('hash router', () => {
  it('matches the route path when the hash contains a query string', () => {
    window.history.replaceState({}, '', '/#/studio?flow=flow-id');
    const { result } = renderHook(() => usePath());
    expect(result.current).toBe('/studio');
  });

  it('can clear a query string by navigating to the same route', () => {
    window.history.replaceState({}, '', '/#/studio?flow=flow-id');
    const { result } = renderHook(() => usePath());
    act(() => navigate('/studio'));
    expect(window.location.hash).toBe('#/studio');
    expect(result.current).toBe('/studio');
  });
});
