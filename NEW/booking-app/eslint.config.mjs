import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // 1. Never tell agents to use next/image on Vinext + Cloudflare Workers
      "@next/next/no-img-element": "off",

      // 2. Match Biome's "_" prefix convention for intentionally unused bindings
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],

      // 3. Match Biome: allow normal quotes/apostrophes in JSX text
      "react/no-unescaped-entities": "off",

      // 4. Match Biome severity ("warn") so legacy panels don't block agent checks
      "@typescript-eslint/no-explicit-any": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",

      // 5. Point agents to your actual image components instead of raw <img>
      "no-restricted-syntax": [
        "warn",
        {
          selector: "JSXOpeningElement[name.name='img']",
          message:
            "Use <SmartImage /> for raster photos/static assets or <RegistryIcon /> for D1 theme SVGs instead of raw <img>.",
        },
      ],
    },
  },
  {
    // Allow the single underlying <img> tag inside SmartImage itself
    files: ["**/components/global/ui/SmartImage.tsx"],
    rules: {
      "no-restricted-syntax": "off",
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);

export default eslintConfig;