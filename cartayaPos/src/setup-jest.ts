// zone.js and zone.js/testing MUST load before TestBed is initialised,
// otherwise fakeAsync fails with "zone-testing.js is needed for fakeAsync".
import 'zone.js';
import 'zone.js/testing';
import '@angular/compiler';
import 'fake-indexeddb/auto';
import { getTestBed } from '@angular/core/testing';
import {
  BrowserDynamicTestingModule,
  platformBrowserDynamicTesting,
} from '@angular/platform-browser-dynamic/testing';

getTestBed().initTestEnvironment(BrowserDynamicTestingModule, platformBrowserDynamicTesting());

// jsdom gaps that Ionic / Stencil components rely on.
Object.defineProperty(window, 'getComputedStyle', {
  value: () => ({
    getPropertyValue: () => '',
    display: 'none',
    appearance: ['-webkit-appearance'],
  }),
});

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }),
});

Object.defineProperty(window, 'CSS', { value: { supports: () => false, escape: (s: string) => s } });

class IntersectionObserverMock {
  observe = () => undefined;
  unobserve = () => undefined;
  disconnect = () => undefined;
  takeRecords = () => [];
}
Object.defineProperty(window, 'IntersectionObserver', {
  writable: true,
  value: IntersectionObserverMock,
});

// jsdom does not expose structuredClone, which fake-indexeddb needs.
declare const require: (id: string) => { serialize: (v: unknown) => unknown; deserialize: (b: unknown) => unknown };
if (typeof globalThis.structuredClone !== 'function') {
  const v8 = require('v8');
  globalThis.structuredClone = <T>(value: T): T => v8.deserialize(v8.serialize(value)) as T;
}
