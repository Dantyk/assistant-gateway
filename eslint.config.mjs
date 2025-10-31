/**
 * ESLint 9.x flat config for Assistant Gateway
 * https://eslint.org/docs/latest/use/configure/configuration-files-new
 */

import js from '@eslint/js';
import globals from 'globals';

export default [
  // Ignore patterns (replaces .eslintignore)
  {
    ignores: [
      'node_modules/**',
      'data/**',
      'secrets/**',
      'vectors.db',
      '*.db',
      'public/libs/**',
      '.github/**'
    ]
  },

  // Base config for all JS/MJS files
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
        ...globals.es2021
      }
    },
    rules: {
      // ESLint recommended rules
      ...js.configs.recommended.rules,
      
      // Relaxed rules for rapid development
      'no-unused-vars': ['warn', { 
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_'
      }],
      'no-console': 'off',  // Console logs are OK for server app
      'no-constant-condition': ['error', { checkLoops: false }],
      
      // Code quality
      'no-var': 'error',
      'prefer-const': 'warn',
      'no-undef': 'error',
      
      // Async/await
      'require-await': 'warn',
      'no-async-promise-executor': 'warn'
    }
  },

  // Test files - even more relaxed
  {
    files: ['test/**/*.mjs', 'test/**/*.js'],
    rules: {
      'no-unused-vars': 'off'
    }
  }
];
