import js from "@eslint/js";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

const NO_REVEAL = {
  selector: "CallExpression[callee.property.name='reveal']",
  message: "Secret.reveal() is only for the mirror and portable/publish.ts.",
};
const NO_CLOCK_READ = [
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: "contract and core take `now` as a parameter.",
  },
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: "contract and core take `now` as a parameter.",
  },
];

export default tseslint.config(
  { ignores: ["dist/", ".cache/", ".tsbuild/", "node_modules/", "test/fixtures/"] },
  js.configs.recommended,
  {
    files: ["**/*.ts", "**/*.tsx"],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { allowDefaultCaseForExhaustiveSwitch: true, considerDefaultExhaustiveForUnions: false },
      ],
      "@typescript-eslint/no-unused-vars": ["error", { args: "none", varsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["src/**/*.ts", "src/**/*.tsx"],
    ignores: ["src/web/data.ts", "src/portable/mirror.ts"],
    rules: {
      "no-restricted-globals": ["error", { name: "fetch", message: "fetch lives in web/data.ts and portable/mirror.ts only." }],
    },
  },
  {
    files: ["src/**/*.ts", "src/**/*.tsx"],
    ignores: ["src/portable/mirror.ts", "src/portable/publish.ts", "src/contract/**", "src/core/**"],
    rules: { "no-restricted-syntax": ["error", NO_REVEAL] },
  },
  {
    files: ["src/contract/**/*.ts", "src/core/**/*.ts"],
    rules: { "no-restricted-syntax": ["error", NO_REVEAL, ...NO_CLOCK_READ] },
  },
  {
    files: ["src/web/**/*.tsx", "src/web/**/*.ts"],
    plugins: { react, "react-hooks": reactHooks },
    settings: { react: { version: "detect" } },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs["jsx-runtime"].rules,
      ...reactHooks.configs.recommended.rules,
      "react/no-danger": "error",
      "react/prop-types": "off",
    },
  },
  {
    files: ["**/*.js"],
    extends: [tseslint.configs.disableTypeChecked],
  },
);
