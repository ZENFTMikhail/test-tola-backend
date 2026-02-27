/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: [
    '**/tests/**/*.test.ts',
    '**/tests/**/*.test.js'
  ],
  clearMocks: true,
  moduleFileExtensions: ['ts','js', 'json'],
   transform: {
    '^.+\\.ts$': 'ts-jest'
  },

};
