export default [
  {
    ignores: ["coverage/**", "dist/**"],
  },

  {
    files: ["**/*.js"],

    languageOptions: {
      sourceType: "module",

      globals: {
        process: "readonly",
        console: "readonly",
        Buffer: "readonly",
        URL: "readonly",
      },
    },

    rules: {
      "no-undef": "error",

      "no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
        },
      ],

      "no-unreachable": "error",
      "no-dupe-keys": "error",
      "no-constant-condition": "error",
    },
  },
];
