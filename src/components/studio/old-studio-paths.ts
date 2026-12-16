// The Studio URLs the site recognised before the new Studio. With the studioNext switch off only these
// are Studio; everything else falls through to the pages lookup (Accounts), as on main.
// Task 23 deletes this file together with the switch.
export function isOldStudioPath(path: string): boolean {
  return /^studio\/account-types\/([^/]+?)(\/edit|\/rates)?$/.test(path)
    || /^studio\/calendars\/([^/]+)$/.test(path)
    || path === 'studio/account-types' || path === 'studio/calendars' || path === 'studio/compare';
}
