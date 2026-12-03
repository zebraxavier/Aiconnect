import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['frontend/build/**', 'outputs/**'] },
  js.configs.recommended,
  {
    files: ['backend/**/*.mjs', 'frontend/*.mjs', 'tests/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['frontend/public/**/*.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['frontend/pages/**/*.jsx'],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: { 'no-unused-vars': ['error', { varsIgnorePattern: '^React$' }] },
  },
];
