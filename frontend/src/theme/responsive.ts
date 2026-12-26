import { useWindowDimensions } from 'react-native';

/** Breakpoints in logical pixels (same as CSS px on web, dp on native). */
export const BP = { sm: 480, md: 768, lg: 1024 } as const;

/**
 * Returns current window size + helpers for responsive layouts.
 * Re-renders automatically when orientation or window size changes.
 */
export function useResponsive() {
  const { width, height } = useWindowDimensions();
  const isPhone = width < BP.sm;
  const isTablet = width >= BP.md;
  const isLarge = width >= BP.lg;

  /**
   * cols(phone, tablet?, large?) — pick flexBasis % for a wrapping grid.
   * Returns a string like '47%' or '31%'.
   */
  function cols(phone: number, tablet = phone, large = tablet): string {
    const n = isLarge ? large : isTablet ? tablet : phone;
    // subtract gap contribution so items don't overflow
    return `${(100 / n - 1).toFixed(1)}%`;
  }

  return { width, height, isPhone, isTablet, isLarge, cols };
}
