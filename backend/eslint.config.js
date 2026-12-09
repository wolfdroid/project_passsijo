// ESLint settings for the backend (flat config).
import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'coverage/'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      // Names starting with "_" are deliberately unused: Express arguments such as "_req", or fields
      // dropped while copying an object, as in `const { secret: _secret, ...safe } = row`.
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
      'no-var': 'error',
    },
  },
  {
    // Module boundaries (developer guide 3.3, decision 0012). A module uses another module only
    // through its pure rules (*.rules.js) or a public helper listed here. Repositories and services
    // are passed in by the wiring (src/services.js, src/workerJobs.js, scripts), never imported.
    files: ['src/modules/**/*.js'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: String.raw`^\.\./(?!\.\.)(?![A-Za-z]+/[A-Za-z]+\.rules\.js$|accounts/runContext\.js$|files/files\.fixtures\.js$)`,
              message:
                "Another module's code: import only its *.rules.js (or a listed public helper). Have its repository or service passed in from src/services.js or src/workerJobs.js.",
            },
          ],
        },
      ],
    },
  },
  {
    // Shared code, middleware and the database layer sit below the modules and never import them.
    files: ['src/shared/**/*.js', 'src/middleware/**/*.js', 'src/db/**/*.js'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ regex: String.raw`(^|/)modules/`, message: 'Shared code must not depend on a module.' }] }],
    },
  },
  {
    files: ['test/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.jest } },
  },
];
