import { SECTIONS, type SectionId } from '../../lib/studio-diagnostics';

export type StudioRoute =
  | { page: 'catalog' }
  | { page: 'revision'; revision: string; section: SectionId; published?: true }   // published: just made by Publish, so show the success notice
  | { page: 'draft'; draft: string; section: SectionId }
  | { page: 'draft-compare'; draft: string; against?: string }
  | { page: 'compare'; left: string; right: string }
  | { page: 'calendars' } | { page: 'calendar'; revision: string }
  | { page: 'legacy-edit'; revision: string; section: SectionId }   // old /edit and /rates: create or open the edit draft, then replace
  | { page: 'legacy-new' }
  | { page: 'primitives' };   // dev-only demo of the Studio primitives; main.tsx renders it only in dev and e2e builds

const isSection = (s: string | undefined): s is SectionId => !!s && SECTIONS.some(x => x.id === s);
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return undefined; } };

/** `path` has no leading `#/`; undefined means it is not a Studio path. */
export function parseStudioRoute(path: string, query: URLSearchParams): StudioRoute | undefined {
  const parts = path.replace(/\/$/, '').split('/');
  if (parts[0] !== 'studio') return undefined;
  if (parts[1] === '_primitives') return { page: 'primitives' };
  if (parts[1] === 'account-types') {
    if (parts.length === 2) return { page: 'catalog' };
    if (parts[2] === 'new') return parts.length === 3 ? { page: 'legacy-new' } : { page: 'catalog' };
    const revision = decode(parts[2]);
    if (!revision || parts.length > 4) return { page: 'catalog' };
    if (parts[3] === 'edit') return { page: 'legacy-edit', revision, section: 'overview' };
    if (parts[3] === 'rates') return { page: 'legacy-edit', revision, section: 'rates' };
    // The section is view state, so a link carries it in the query; the path form is the old one.
    const section = query.get('section') ?? parts[3];
    return { page: 'revision', revision, section: isSection(section) ? section : 'overview', ...(query.get('published') === '1' && { published: true as const }) };
  }
  if (parts[1] === 'drafts' && parts[2]) {
    const draft = decode(parts[2]);
    if (!draft) return { page: 'catalog' };
    if (parts[3] === 'compare') return { page: 'draft-compare', draft, ...(query.get('against') && { against: query.get('against')! }) };
    return { page: 'draft', draft, section: isSection(parts[3]) ? parts[3] : 'overview' };
  }
  if (parts[1] === 'compare') {
    const left = query.get('left'), right = query.get('right');
    return left && right ? { page: 'compare', left, right } : { page: 'catalog' };
  }
  if (parts[1] === 'calendars') {
    if (parts.length === 2) return { page: 'calendars' };
    const revision = decode(parts[2]);
    return revision ? { page: 'calendar', revision } : { page: 'calendars' };
  }
  return { page: 'catalog' };
}

const enc = encodeURIComponent;
export const studioPaths = {
  catalog: '#/studio/account-types', calendars: '#/studio/calendars',
  revision: (r: string, s?: SectionId) => '#/studio/account-types/' + enc(r) + (s && s !== 'overview' ? '?section=' + s : ''),
  draft: (id: string, s?: SectionId) => '#/studio/drafts/' + enc(id) + (s && s !== 'overview' ? '/' + s : ''),
  draftCompare: (id: string, against?: string) => '#/studio/drafts/' + enc(id) + '/compare' + (against ? '?against=' + enc(against) : ''),
  compare: (l: string, r: string) => '#/studio/compare?left=' + enc(l) + '&right=' + enc(r),
  calendar: (r: string) => '#/studio/calendars/' + enc(r),
};
