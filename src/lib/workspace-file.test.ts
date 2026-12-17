import { expect, test } from 'bun:test';
import { notAnExport, parseWorkspaceFile } from './workspace-file';

test('a file that is not JSON is not a workspace export', () => {
  expect(parseWorkspaceFile('not json')).toEqual({ error: notAnExport });
  expect(parseWorkspaceFile('')).toEqual({ error: notAnExport });
  expect(notAnExport).toBe('This file is not a workspace export.');
});

test('a JSON file is handed on as it is, for the engine to judge', () => {
  expect(parseWorkspaceFile('{"format":"other"}')).toEqual({ document: { format: 'other' } });
  expect(parseWorkspaceFile('{}')).toEqual({ document: {} });
});
