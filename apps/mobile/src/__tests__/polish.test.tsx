import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';

import { Skeleton } from '@/components/ui';
import { colors } from '@/theme/tokens';

/** WCAG 2.2 contrast ratio of two #RRGGBB colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('text contrast (WCAG AA, 4.5:1 for normal text)', () => {
  const surfaces = { bg: colors.bg, surface: colors.surface, surfaceAlt: colors.surfaceAlt };
  it.each([
    ['ink', colors.ink],
    ['inkSoft', colors.inkSoft],
    ['twinText', colors.twinText],
  ])('%s is readable on every surface', (_name, text) => {
    for (const back of Object.values(surfaces)) expect(contrast(text, back)).toBeGreaterThanOrEqual(4.5);
  });

  it('warning text, button text and the danger button are readable', () => {
    expect(contrast(colors.safetyText, colors.safetySoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.safetyText, colors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.surface, colors.twinText)).toBeGreaterThanOrEqual(4.5); // primary button
    expect(contrast(colors.ink, colors.safetySoft)).toBeGreaterThanOrEqual(4.5); // danger button
  });

  it('the brand teal and apricot are kept for shapes, where 3:1 is the rule', () => {
    expect(contrast(colors.twin, colors.surface)).toBeGreaterThanOrEqual(3);
    expect(contrast(colors.twin, colors.surface)).toBeLessThan(4.5); // so it must not be used for text
  });
});

describe('Skeleton', () => {
  it('tells a screen reader that something is loading', async () => {
    await render(<Skeleton rows={2} />);
    const s = screen.getByTestId('skeleton');
    expect(s.props.accessibilityRole).toBe('progressbar');
    expect(screen.getByLabelText('Loading')).toBeTruthy();
  });
});
