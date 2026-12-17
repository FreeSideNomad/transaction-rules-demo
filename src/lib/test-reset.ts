// Module state that outlives a component (caches, once-per-page flags) registers how to put itself back.
// The component-test preload (src/test/setup.ts) runs every registered reset after each test; the app never does.
const resets: (() => void)[] = [];

export function onTestReset(reset: () => void) { resets.push(reset); }

export function runTestResets() { for (const reset of resets) reset(); }
