// Everything that can be chosen in the settings

export const DECKS = [
  { id: 'retro', label: 'RETRO (1970s)', dark: ['#4a2f1d', '#140c08'], light: ['#ecd9bd', '#dcbf98'] },
  { id: 'classic', label: 'CLASSIC (Technics SL-1200)', dark: ['#33363b', '#0c0d0f'], light: ['#eceded', '#c6cacd'] },
  { id: 'transparent', label: 'TRANSPARENT (Clear Tech)', dark: ['#22414b', '#081114'], light: ['#dcebee', '#adc9d0'] },
  { id: 'cyberpunk', label: 'CYBERPUNK (Neo-Tokyo Drift)', dark: ['#2c1238', '#07060d'], light: ['#d5cbe2', '#c2b7d4'] },
  { id: 'neon', label: 'FUTURISTIC (Neon Synth)', dark: ['#2a1250', '#080511'], light: ['#e3d4f0', '#c8b5e0'] },
  { id: 'field', label: 'FIELD (Pocket Studio)', dark: ['#3a3a38', '#0f0f0f'], light: ['#f1f0ec', '#c9c7c0'] },
  { id: 'jaipur', label: 'JAIPUR (Brass & Rosewood)', dark: ['#0d4a3c', '#041510'], light: ['#f3cfbd', '#e6b09b'] },
] as const;
export type DeckId = (typeof DECKS)[number]['id'];

export const PRESSINGS = ['classic', 'clear', 'red', 'blue', 'picture', 'gold', 'splatter', 'cosmic'] as const;
export type PressingId = (typeof PRESSINGS)[number];

export const WEAR = [
  { label: 'Pristine (No Wear)', value: 0 },
  { label: 'Light Wear', value: 0.2 },
  { label: 'Medium Wear', value: 0.6 },
  { label: 'Heavy Wear', value: 1 },
];

export const SPEEDS = [33, 45, 78] as const;
export type Speed = (typeof SPEEDS)[number];
