/** The message shown when a chosen file is not a workspace export at all. */
export const notAnExport = 'This file is not a workspace export.';

/** The document in a chosen workspace file, or the message to show when it is not JSON.
 * Whether the document is a workspace the engine can read is the engine's to say. */
export function parseWorkspaceFile(text: string): { document: unknown } | { error: string } {
  try {
    return { document: JSON.parse(text) };
  } catch {
    return { error: notAnExport };
  }
}
