// Types for the jest-dom matchers the preload adds to bun's expect (src/test/setup.ts). jest-dom ships this
// augmentation as types/bun.d.ts but does not export that path, so it is repeated here.
import type { TestingLibraryMatchers } from '@testing-library/jest-dom/matchers';
import type { expect } from 'bun:test';

declare module 'bun:test' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  interface Matchers<T = any> extends TestingLibraryMatchers<ReturnType<typeof expect.stringContaining>, T> {}
}
