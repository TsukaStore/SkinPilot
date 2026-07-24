import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [react()],
  css: {
    modules: {
      localsConvention: "camelCaseOnly",
    },
  },
  build: {
    target: "es2024",
    sourcemap: true,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    exclude: [...configDefaults.exclude, "tests/e2e/**"],
    coverage: {
      reporter: ["text", "html"],
    },
  },
  fmt: {
    printWidth: 80,
    sortPackageJson: false,
  },
  lint: {
    categories: {
      correctness: "warn",
    },
    plugins: [
      "typescript",
      "unicorn",
      "oxc",
      "react",
      "jsx-a11y",
      "vitest",
      "import",
    ],
    env: {
      browser: true,
    },
    ignorePatterns: [
      "node_modules/**",
      "dist/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "output/**",
    ],
    settings: {
      react: {
        version: "19.2.7",
      },
    },
    rules: {
      "jsx-a11y/control-has-associated-label": "off",
      "jsx-a11y/no-noninteractive-element-interactions": "off",
      "jsx-a11y/no-noninteractive-element-to-interactive-role": "off",
      "jsx-a11y/no-noninteractive-tabindex": "off",
      "jsx-a11y/no-static-element-interactions": "off",
      "jsx-a11y/prefer-tag-over-role": "off",
      "typescript/await-thenable": "warn",
      "typescript/no-base-to-string": "off",
      "typescript/no-floating-promises": "warn",
      "typescript/unbound-method": "off",
      "vitest/require-mock-type-parameters": "off",
    },
    options: {
      denyWarnings: true,
      reportUnusedDisableDirectives: "warn",
      typeAware: true,
      typeCheck: true,
    },
    overrides: [
      {
        files: ["vite.config.ts", "playwright.config.ts"],
        env: {
          browser: false,
          node: true,
        },
      },
    ],
  },
});
