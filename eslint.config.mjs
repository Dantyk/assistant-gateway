/**
 * ESLint 9.x flat config for Assistant Gateway
 * https://eslint.org/docs/latest/use/configure/configuration-files-new
 */

import js from '@eslint/js';
import globals from 'globals';
import regexpPlugin from 'eslint-plugin-regexp';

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

  // Base config for all JS/MJS files (Node.js)
  {
    files: ['**/*.js', '**/*.mjs'],
    plugins: {
      regexp: regexpPlugin
    },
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
      'no-empty': ['warn', { allowEmptyCatch: true }],  // Allow empty catch blocks
      'no-useless-escape': 'warn',  // Warn on unnecessary escapes
      
      // Code quality
      'no-var': 'error',
      'prefer-const': 'warn',
      'no-undef': 'error',
      
      // Async/await
      'require-await': 'off',  // Too noisy, allow async without await
      'no-async-promise-executor': 'warn',
      
      // Capability naming convention guard
      // Warn on strings that look like capabilities but don't follow plugin.resource.action format
      'no-restricted-syntax': [
        'warn',
        {
          selector: 'Literal[value=/^[a-z0-9._*-]{3,50}$/]:not([value=/^[a-z0-9]+\\.[a-z0-9]+\\.[a-z0-9]+$/])',
          message: 'Capability identifiers should follow plugin.resource.action format (lowercase, dots only). Use npm run caps:find to discover non-standard capabilities.'
        }
      ]
    }
  },

  // Browser code (PWA client)
  {
    files: ['public/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',  // Not modules
      globals: {
        ...globals.browser,
        marked: 'readonly'  // External library
      }
    },
    rules: {
      'no-unused-vars': 'off',  // Lots of event handlers
      'no-undef': 'error'
    }
  },

  // Service Worker
  {
    files: ['public/sw.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        ...globals.serviceworker
      }
    },
    rules: {
      'no-undef': 'error'
    }
  },

  // CLI scripts with top-level await
  {
    files: ['src/cli/**/*.mjs', 'scripts/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
        ...globals.es2021
      },
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
        ecmaFeatures: {
          impliedStrict: true
        }
      }
    },
    rules: {
      'no-unused-vars': 'warn'
    }
  },

  // Test files - even more relaxed
  {
    files: ['test/**/*.mjs', 'test/**/*.js'],
    rules: {
      'no-unused-vars': 'off',
      'require-await': 'off'
    }
  }
];
