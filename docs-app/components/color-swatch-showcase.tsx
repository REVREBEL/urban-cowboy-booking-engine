"use client";

import { ColorSwatch } from "./color-swatch";

type SwatchToken = {
  colorName: string;
  colorToken: string;
  hexValue: string;
  oklchValue: string;
  /** Raw CSS ink, or the `light` / `dark` aliases for paper / lake forest. */
  foreground: string;
  /** Invert the white copy glyph on cards that use dark ink. */
  copyIconDark?: boolean;
};

/**
 * Cowboy primary and secondary color tokens, paired row by row in the order
 * used by the Figma color-swatch board. Hex values are the sRGB rendering of
 * the resolved OKLCH declarations in src/styles/colors.css, not Figma samples.
 */
const tokens: SwatchToken[] = [
  {
    colorName: "Lake Forest",
    colorToken: "--lake-forest",
    hexValue: "#0e301a",
    oklchValue: "oklch(27.726% 0.05667 152.427)",
    foreground: "light",
  },
  {
    colorName: "Paper",
    colorToken: "--paper",
    hexValue: "#f9f9f9",
    oklchValue: "oklch(98.2% 0.00 11.251)",
    foreground: "dark",
  },
  {
    colorName: "Alpine Linen",
    colorToken: "--alpine-linen",
    hexValue: "#ebe8e0",
    oklchValue: "oklch(93.112% 0.01107 89.719)",
    foreground: "dark",
  },
  {
    colorName: "Smoke",
    colorToken: "--smoke",
    hexValue: "#343833",
    oklchValue: "oklch(33.51% 0.0102 139.44)",
    foreground: "light",
  },
  {
    colorName: "Copper",
    colorToken: "--copper",
    hexValue: "#9a5636",
    oklchValue: "oklch(52.61% 0.1011 45.09)",
    foreground: "light",
  },
  {
    colorName: "Whiskey Sour",
    colorToken: "--whiskey-sour",
    hexValue: "#ddc5a4",
    oklchValue: "oklch(83.522% 0.0518 75.687)",
    foreground: "dark",
  },
  // --oxblood is a genuine alias for --cowboy-umber-500 in the booking-engine
  // theme (src/styles/colors.css), so these two Figma-labelled cards resolve to
  // the same color. Keep the alias and its real values rather than inventing a
  // distinct Oxblood token.
  {
    colorName: "Cowboy Umber",
    colorToken: "--cowboy-umber",
    hexValue: "#4e332d",
    oklchValue: "oklch(35.13% 0.0409 33.02)",
    foreground: "light",
  },
  {
    colorName: "Oxblood",
    colorToken: "--oxblood",
    hexValue: "#4e332d",
    oklchValue: "oklch(35.13% 0.0409 33.02)",
    foreground: "light",
  },
  {
    colorName: "Nude Ember",
    colorToken: "--nude-ember",
    hexValue: "#f2aaa9",
    oklchValue: "oklch(80.63% 0.0853 20.0)",
    foreground: "dark",
  },
  {
    colorName: "Bandana Red",
    colorToken: "--bandana-red",
    hexValue: "#d65241",
    oklchValue: "oklch(61.112% 0.16959 30.026)",
    // Paper ink is only ~3.9:1 on this mid-tone red and lake forest is darker
    // still; near-black ink clears WCAG AA (~4.8:1) for the 18px values.
    foreground: "#0a0a0a",
    copyIconDark: true,
  },
  {
    colorName: "Lodge Yellow",
    colorToken: "--lodge-yellow",
    hexValue: "#fddc4e",
    oklchValue: "oklch(89.78% 0.1586 95.79)",
    foreground: "dark",
  },
  {
    colorName: "Oxidized Teal",
    colorToken: "--oxidized-teal",
    hexValue: "#236b7d",
    oklchValue: "oklch(49.17% 0.0748 217.82)",
    foreground: "light",
  },
];

export function ColorSwatchShowcase() {
  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
      {tokens.map((token) => (
        <ColorSwatch
          key={token.colorToken}
          colorName={token.colorName}
          colorToken={token.colorToken}
          hexValue={token.hexValue}
          oklchValue={token.oklchValue}
          color={`var(${token.colorToken})`}
          foreground={token.foreground}
          copyIconDark={token.copyIconDark}
        />
      ))}
    </div>
  );
}
