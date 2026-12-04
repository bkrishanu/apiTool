/**
 * Colours a user can give an environment. The active environment's colour is shown in the top bar
 * (a strip across the window plus the switcher), so it is obvious which environment requests go to —
 * e.g. red for production.
 */
export const ENV_COLORS = {
  red: { label: "Red", value: "oklch(0.6 0.21 25)" },
  orange: { label: "Orange", value: "oklch(0.68 0.17 50)" },
  amber: { label: "Amber", value: "oklch(0.78 0.16 80)" },
  green: { label: "Green", value: "oklch(0.62 0.16 150)" },
  teal: { label: "Teal", value: "oklch(0.6 0.11 185)" },
  blue: { label: "Blue", value: "oklch(0.58 0.17 255)" },
  violet: { label: "Violet", value: "oklch(0.56 0.2 295)" },
  pink: { label: "Pink", value: "oklch(0.64 0.2 350)" },
  gray: { label: "Gray", value: "oklch(0.6 0.01 250)" },
} as const;

export type EnvColor = keyof typeof ENV_COLORS;
export const ENV_COLOR_KEYS = Object.keys(ENV_COLORS) as EnvColor[];

export function envColorValue(color: string | undefined): string | undefined {
  return color && color in ENV_COLORS ? ENV_COLORS[color as EnvColor].value : undefined;
}
