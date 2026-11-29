/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-preset-angular',
  setupFilesAfterEnv: ['<rootDir>/src/setup-jest.ts'],
  roots: ['<rootDir>/src'],
  testMatch: ['<rootDir>/src/**/?(*.)+(spec|test).ts'],
  testEnvironment: 'jsdom',
  // Jasmine spies were restored after every test; keep that for jest.spyOn.
  restoreMocks: true,
  moduleNameMapper: {
    // ionicons only exposes an "import" export condition for its web components; Jest resolves "require".
    '^ionicons/components/(.*)$': '<rootDir>/node_modules/@ionic/angular/node_modules/ionicons/components/$1',
  },
  transform: {
    '^.+\\.(ts|mjs|js|html)$': [
      'jest-preset-angular',
      {
        tsconfig: '<rootDir>/tsconfig.spec.json',
        stringifyContentPathRegex: '\\.(html|svg)$',
      },
    ],
  },
  transformIgnorePatterns: [
    'node_modules/(?!.*\\.mjs$|@angular/common/locales|@ionic|@stencil|@capacitor|ionicons|@ngx-translate|@sentry|capacitor-thermal-printer)',
  ],
  snapshotSerializers: [
    'jest-preset-angular/build/serializers/no-ng-attributes',
    'jest-preset-angular/build/serializers/ng-snapshot',
    'jest-preset-angular/build/serializers/html-comment',
  ],
};
