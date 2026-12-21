/**
 * Design tokens: palette "Hologram" (dark), from the 3D twin, and the type scale (docs/plan/08_UX_UI_GUIDELINES.md).
 * Every text colour is 4.5:1 or more on every surface (WCAG AA); src/__tests__/polish.test.tsx checks it.
 */
export const colors = {
  bg: '#06161B', // Deep space: app background
  surface: '#0B262D', // cards
  surfaceAlt: '#12363D', // raised parts of a card, chips, tracks of rings and bars
  ink: '#E6FAF8', // headlines and primary text
  inkSoft: '#93B8BD', // secondary text
  twin: '#3FD9D2', // Hologram teal: the twin, AI; shapes, rings, borders, icons
  twinText: '#5FE3DC', // teal for text and for the primary button (with dark text on it)
  food: '#7DC57A', // Fresh green: food and nutrition accents
  sleep: '#9EA8FF', // Violet: sleep
  safety: '#E9805C', // Apricot: safety only (blocked, warnings); shapes and borders
  safetyText: '#F2A584', // Apricot for text and icons
  safetySoft: '#2B1A14', // background of warnings
  grey: '#6F9298',
  border: '#1A4952', // the thin outline of every card
} as const;

export const fonts = {
  headline: 'Sora_600SemiBold',
  headlineBold: 'Sora_700Bold',
  number: 'Sora_600SemiBold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemi: 'Inter_600SemiBold',
} as const;

/** Scale: 32 / 24 / 20 / 17 (body) / 15 / 13 (caption). Minimum body 15 on phones. */
export const type = {
  display: { fontFamily: fonts.headlineBold, fontSize: 32, lineHeight: 40, color: colors.ink },
  title: { fontFamily: fonts.headline, fontSize: 24, lineHeight: 31, color: colors.ink },
  heading: { fontFamily: fonts.headline, fontSize: 20, lineHeight: 26, color: colors.ink },
  body: { fontFamily: fonts.body, fontSize: 17, lineHeight: 24, color: colors.ink },
  bodySmall: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.inkSoft },
  caption: { fontFamily: fonts.bodyMedium, fontSize: 13, lineHeight: 18, color: colors.inkSoft },
  number: { fontFamily: fonts.number, fontSize: 24, lineHeight: 30, color: colors.ink },
} as const;

/** 8-pt grid. */
export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 } as const;
export const radius = { card: 16, chip: 999, button: 14 } as const;
export const minTouch = 44;

/** Cards are outlined, not shadowed: a shadow does not show on a dark background. */
export const shadow = { borderWidth: 1, borderColor: colors.border } as const;
