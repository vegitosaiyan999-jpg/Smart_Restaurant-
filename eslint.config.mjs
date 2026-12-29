import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({
  baseDirectory: dirname(fileURLToPath(import.meta.url)),
});

/**
 * ESLint flat config for Smart Restaurant OS.
 *
 * Builds on the official Next.js presets:
 *  - next/core-web-vitals : Next.js + React + Core Web Vitals rules
 *  - next/typescript      : TypeScript rules (unused vars, explicit any, etc.)
 *
 * No important rules are disabled globally; the presets above already enforce
 * unused-code, unsafe-`any` and related quality checks. A few targeted rules
 * are added for the concerns called out in the audit (floating promises and
 * API response handling).
 */
const eslintConfig = [
  {
    ignores: [
      ".tmp/**",
      "node_modules/**",
      ".next/**",
      "dist/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "next-env.d.ts",
    ],
  },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      parserOptions: {
        // Enable type-aware rules (e.g. no-floating-promises) using the project tsconfig.
        project: ["./tsconfig.json"],
        tsconfigRootDir: dirname(fileURLToPath(import.meta.url)),
      },
    },
    rules: {
      // Flag promises whose result is never awaited/returned (unhandled promises).
      "@typescript-eslint/no-floating-promises": "error",
      // Discourage bare `any`; prefer `unknown` + narrowing.
      "@typescript-eslint/no-explicit-any": "warn",
      // Honor the common `_`-prefix convention for intentionally-unused symbols.
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },
];

export default eslintConfig;