import { SECTIONS, type SectionId } from '../../../lib/studio-diagnostics';

export function StudioNav({ current, href, counts }: { current: SectionId; href: (s: SectionId) => string; counts: Partial<Record<SectionId, number>> }) {
  return <>
    <nav className="studio-nav" aria-label="Draft sections">
      {SECTIONS.map(s => <a key={s.id} href={href(s.id)} data-tour={'studio:nav:' + s.id} aria-current={s.id === current ? 'page' : undefined}>
        <span>{s.label}</span>
        {!!counts[s.id] && <span className="studio-count"><span aria-hidden="true">{counts[s.id]}</span><span className="sr-only">{counts[s.id] === 1 ? '1 problem' : counts[s.id] + ' problems'}</span></span>}
      </a>)}
    </nav>
    <select className="studio-nav-select" aria-label="Section" value={current} onChange={event => { window.location.hash = href(event.target.value as SectionId); }}>
      {SECTIONS.map(s => <option key={s.id} value={s.id}>{s.label}{counts[s.id] ? ` (${counts[s.id]})` : ''}</option>)}
    </select>
  </>;
}
