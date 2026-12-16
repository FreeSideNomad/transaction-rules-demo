import { Popover } from 'radix-ui';
import { AlertCircle } from 'lucide-react';
import type { Diagnostic } from '../../../account-api';
import { SECTIONS, sectionOf, type SectionId } from '../../../lib/studio-diagnostics';
import { Button } from '../../ui/button';

/** Lists the problems by section, each linking to where it can be fixed. */
export function ProblemPopover({ diagnostics, href }: { diagnostics: Diagnostic[]; href: (s: SectionId) => string }) {
  const groups = SECTIONS.map(s => ({ ...s, items: diagnostics.filter(d => sectionOf(d.path) === s.id) })).filter(g => g.items.length);
  if (!diagnostics.length) return <span className="studio-ok">No problems</span>;
  return <Popover.Root>
    <Popover.Trigger asChild>
      <Button type="button" variant="outline" size="sm"><AlertCircle />{diagnostics.length} {diagnostics.length === 1 ? 'problem' : 'problems'}</Button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content className="studio-problems" align="start" sideOffset={6} aria-label="Problems">
        {groups.map(g => <div key={g.id}>
          <a href={href(g.id)}>{g.label} ({g.items.length})</a>
          <ul>{g.items.map((d, i) => <li key={i}>{d.message}</li>)}</ul>
        </div>)}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
