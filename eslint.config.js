import ts from "typescript-eslint";
export default [
  { ignores: ["**/.next/**", "**/node_modules/**", "**/next-env.d.ts"] },
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: { parser: ts.parser },
    plugins: { "@typescript-eslint": ts.plugin },
    rules: {
      "no-eval": "error",
      "no-debugger": "error",
      "no-dupe-keys": "error",
      "no-constant-condition": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { args: "none", caughtErrors: "none", varsIgnorePattern: "^_" },
      ],
    },
  },
];
