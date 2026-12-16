import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier/flat";
export default [
  { ignores: ["out/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
];
