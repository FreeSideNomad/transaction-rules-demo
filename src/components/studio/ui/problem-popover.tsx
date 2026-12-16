import { Popover } from 'radix-ui';
import { AlertCircle } from 'lucide-react';
import type { Diagnostic } from '../../../account-api';
import { SECTIONS, groupBySection, type SectionId } from '../../../lib/studio-diagnostics';
import { Button } from '../../ui/button';

/** Lists the problems by section, each linking to where it can be fixed. */
export function ProblemPopover({ diagnostics, href, code, open, onOpenChange }: {
  diagnostics: Diagnostic[]; href: (s: SectionId) => string; code?: string; open?: boolean; onOpenChange?: (open: boolean) => void;
}) {
  const grouped = groupBySection(diagnostics, code);
  const groups = SECTIONS.map(s => ({ ...s, items: grouped[s.id] ?? [] })).filter(g => g.items.length);
  if (!diagnostics.length) return <span className="studio-ok">No problems</span>;
  return <Popover.Root open={open} onOpenChange={onOpenChange}>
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
