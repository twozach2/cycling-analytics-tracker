import { defineConfig, globalIgnores } from "eslint/config";
import eslint from "@eslint/js";
import jsxA11y from "eslint-plugin-jsx-a11y";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

const eslintConfig = defineConfig([
  globalIgnores([
    ".next/**",
    ".vinext/**",
    "dist/**",
    "dist-electron/**",
    "out/**",
    "build/**",
    "work/**",
    "next-env.d.ts",
  ]),
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  react.configs.flat.recommended,
  react.configs.flat["jsx-runtime"],
  reactHooks.configs.flat["recommended-latest"],
  jsxA11y.flatConfigs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.serviceworker,
      },
    },
    settings: {
      react: {
        version: "detect",
      },
    },
  },
  {
    rules: {
      // Complexity budget: functions must stay analyzable. Measure new logic and split it early.
      complexity: ["error", 20],
      // File size budget for source files. The legacy dashboard component is ratcheted
      // separately below; new files must stay within the base limit.
      "max-lines": ["error", { max: 450, skipBlankLines: true, skipComments: true }],
      "@typescript-eslint/naming-convention": [
        "error",
        { selector: "default", format: ["camelCase"], leadingUnderscore: "allow" },
        { selector: "variable", format: ["camelCase", "UPPER_CASE", "PascalCase"], leadingUnderscore: "allow" },
        // React components are PascalCase functions, HTTP method handlers are UPPER_CASE,
        // everything else is camelCase.
        { selector: "function", format: ["camelCase", "UPPER_CASE", "PascalCase"], leadingUnderscore: "allow" },
        { selector: "import", format: ["camelCase", "PascalCase"] },
        { selector: "typeLike", format: ["PascalCase"] },
        { selector: "enumMember", format: ["PascalCase"] },
        // Data-bound names (DB column maps, external API payloads, JSON keys) are exempt.
        { selector: "property", format: null },
        { selector: "objectLiteralProperty", format: null },
      ],
    },
  },
  {
    // Ratchet: these pre-existing files exceeded the complexity budget (and, for the first
    // four, the file-size budget) before the gate existed. Shrink them when touched; do not
    // raise the limits or add new files to this list for new code.
    files: [
      "app/CyclingDashboard.tsx",
      "lib/coach.ts",
      "app/api/integrations/strava/sync/route.ts",
      "lib/activity-parser.ts",
      "app/api/integrations/strava/callback/route.ts",
      "app/api/phase3/route.ts",
      "app/api/rides/route.ts",
      "lib/comparability.ts",
      "lib/data-quality.ts",
      "lib/lthr.ts",
      "lib/markdown-export.ts",
      "lib/metrics.ts",
      "lib/strava-sync.ts",
    ],
    rules: {
      complexity: ["warn", 20],
      // CyclingDashboard.tsx held ~2900 effective lines before Prettier expanded it to ~5400.
      // The limit exists to stop further growth, not to force a reformat.
      "max-lines": ["warn", { max: 6000, skipBlankLines: true, skipComments: true }],
    },
  },
]);

export default eslintConfig;
