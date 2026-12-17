import { fireEvent } from '@testing-library/react';

/** Sets a field's whole value at once, as Playwright's `fill` does (no keystrokes, one change event). */
export const fill = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
