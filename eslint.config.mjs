import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const externalUiModules = ["react", "react/*", "react-dom", "react-dom/*", "next", "next/*"];
const encoderModules = ["@jsquash/*"];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Enforce the module boundaries in AGENTS.md.
  {
    files: ["src/core/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                ...externalUiModules,
                ...encoderModules,
                "client-zip",
                "@/workers/*",
                "@/lib/*",
                "@/components/*",
                "@/app/*",
                "**/workers/**",
                "**/lib/**",
                "**/components/**",
                "**/app/**",
              ],
              message: "src/core is pure TypeScript and may only import from core.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/workers/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                ...externalUiModules,
                "@/lib/*",
                "@/components/*",
                "@/app/*",
                "**/lib/**",
                "**/components/**",
                "**/app/**",
              ],
              message: "src/workers may only import from core, workers, and encoders.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/lib/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                ...externalUiModules,
                ...encoderModules,
                "@/components/*",
                "@/app/*",
                "@/workers/*",
                "!@/workers/protocol",
                "**/components/**",
                "**/app/**",
                "**/workers/**",
                "!**/workers/protocol",
              ],
              message:
                "src/lib may only import from core and the worker protocol types.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                ...encoderModules,
                "@/workers/*",
                "@/app/*",
                "**/workers/**",
                "**/app/**",
              ],
              message:
                "src/components may only import from core types, lib, and components.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "NewExpression[callee.name='Worker']",
          message: "Components must not create workers; use the worker pool in src/lib.",
        },
      ],
    },
  },
  {
    files: ["src/app/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                ...encoderModules,
                "client-zip",
                "@/core/*",
                "@/workers/*",
                "**/core/**",
                "**/workers/**",
              ],
              message: "src/app may only import from components and lib.",
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
  ]),
]);

export default eslintConfig;
