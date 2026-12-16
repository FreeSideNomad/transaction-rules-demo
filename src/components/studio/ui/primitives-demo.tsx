import { useState } from 'react';
import { DropdownMenu } from 'radix-ui';
import { Button } from '../../ui/button';
import { EditableTable, InlineName, SectionCard, SidePanel, StickyActionBar, TextCell } from '.';

type Row = { id: string; label: string };

/** Dev-only page for exercising the primitives; removed with Task 23. */
export function PrimitivesDemo() {
  const [rows, setRows] = useState<Row[]>([{ id: 'a', label: 'First' }, { id: 'b', label: 'Second' }]);
  const [committed, setCommitted] = useState('');
  const [submitted, setSubmitted] = useState(0);
  const [name, setName] = useState('balance');
  const [open, setOpen] = useState(false);
  return <form onSubmit={event => { event.preventDefault(); setSubmitted(n => n + 1); }}>
    <SectionCard title="Demo rows" summary="Two rows" actions={<Button type="button" variant="outline" onClick={() => setOpen(true)}>Open panel</Button>}>
      <EditableTable label="Demo rows" rows={rows} rowKey={row => row.id} addLabel="Add row"
        onAdd={() => setRows(r => [...r, { id: 'n' + r.length, label: '' }])}
        columns={[{ key: 'label', header: 'Label', width: '60%', cell: (row, i) =>
          <TextCell label={`Label, row ${i + 1}`} value={row.label}
            onCommit={v => { setCommitted(v); setRows(r => r.map(x => x.id === row.id ? { ...x, label: v } : x)); }} /> }]}
        rowMenu={() => [{ label: 'Delete', onSelect: () => undefined, disabled: true, reason: 'Used by rule Daily interest' }]} />
    </SectionCard>
    <p>Name: <span data-testid="name">{name}</span></p>
    <InlineName label="balance" value={name}
      onRename={to => /^[a-z][a-z0-9_]*$/.test(to) ? (setName(to), undefined) : 'Use lower-case letters, digits and underscores, starting with a letter.'} />
    <SidePanel title="Demo panel" open={open} onClose={() => setOpen(false)}>
      <p>Panel body</p>
      <Button type="button" variant="outline" onClick={() => setOpen(false)}>Close from parent</Button>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild><Button type="button" variant="outline">Panel menu</Button></DropdownMenu.Trigger>
        <DropdownMenu.Portal><DropdownMenu.Content className="studio-menu"><DropdownMenu.Item className="studio-menu-item">Panel item</DropdownMenu.Item></DropdownMenu.Content></DropdownMenu.Portal>
      </DropdownMenu.Root>
    </SidePanel>
    <p>Committed: <span data-testid="committed">{committed}</span> Submitted: <span data-testid="submitted">{submitted}</span></p>
    <StickyActionBar status="Saved"><Button type="submit">Submit</Button></StickyActionBar>
  </form>;
}
