const fs = require('fs');
const path = require('path');

// The ionicons copy that @ionic/angular itself depends on (nested in npm, a sibling in bun's isolated layout):
// walk up from @ionic/angular and take the first node_modules/ionicons found.
function findIonAngularIonicons() {
  let dir = path.dirname(require.resolve('@ionic/angular/package.json'));
  for (;;) {
    const candidate = path.join(dir, 'node_modules', 'ionicons');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('ionicons not found for @ionic/angular');
    dir = parent;
  }
}
const ionAngularIonicons = findIonAngularIonicons();

/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-preset-angular',
  setupFilesAfterEnv: ['<rootDir>/src/setup-jest.ts'],
  roots: ['<rootDir>/src'],
  testMatch: ['<rootDir>/src/**/?(*.)+(spec|test).ts'],
  testEnvironment: 'jsdom',
  // Jasmine spies were restored after every test; keep that for jest.spyOn.
  restoreMocks: true,
  // bun's global store puts some packages' realpaths outside the project (~/.bun/install/cache/links/...),
  // where transitive deps such as tslib can't be found; fall back to the project's node_modules.
  modulePaths: ['<rootDir>/node_modules'],
  moduleNameMapper: {
    // ionicons only exposes an "import" export condition for its web components; Jest resolves "require".
    '^ionicons/components/(.*)$': `${ionAngularIonicons}/components/$1`,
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
    // bun's isolated layout nests packages as node_modules/.bun/<pkg>@<ver>/node_modules/<pkg>/...,
    // so the optional prefix lets the allow-list match after the last "node_modules/".
    'node_modules/(?!(\\.bun/[^/]+/node_modules/)?(.*\\.mjs$|@angular/common/locales|@ionic|@stencil|@capacitor|ionicons|@ngx-translate|@sentry|capacitor-thermal-printer))',
  ],
  snapshotSerializers: [
    'jest-preset-angular/build/serializers/no-ng-attributes',
    'jest-preset-angular/build/serializers/ng-snapshot',
    'jest-preset-angular/build/serializers/html-comment',
  ],
};
