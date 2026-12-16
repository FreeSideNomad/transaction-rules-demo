import { useState } from 'react';
import type { PublishedAccountType } from '../../account-api';
import { duplicateDraft, duplicateNameProblem } from '../../lib/studio-drafts';
import { Button } from '../ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { draftStore } from './drafts-context';

/** Saves a `duplicate` draft of the revision under a new name and label: the dialog's create path, which the tour drivers share. */
export function createDuplicate(revision: PublishedAccountType, name: string, label: string): string {
  return draftStore.save({ ...duplicateDraft(revision, name, label.trim() || name), updated_at: '' }).id;
}

/** Asks for the new lineage's name and label, saves a `duplicate` draft of the revision and reports its id. */
export function DuplicateDialog({ revision, lineages, onDone, onClose }: {
  revision: PublishedAccountType; lineages: string[]; onDone: (id: string) => void; onClose: () => void;
}) {
  const label = revision.presentation?.account_type?.label || revision.display.account_type.label || revision.lineage;
  const [name, setName] = useState('');
  const [text, setText] = useState(label + ' copy');
  const [tried, setTried] = useState(false);
  const problem = duplicateNameProblem(name, lineages);
  const submit = () => {
    setTried(true);
    if (problem) return;
    onDone(createDuplicate(revision, name, text));
  };
  // Enter in a text input never submits: the dialog is not a form, and Enter is swallowed.
  const noEnter = (event: React.KeyboardEvent) => { if (event.key === 'Enter') event.preventDefault(); };
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent aria-describedby="duplicate-help">
      <DialogHeader>
        <DialogTitle>{'Duplicate ' + label}</DialogTitle>
        <DialogDescription id="duplicate-help">The copy starts as a draft in this browser and is published as a new Account Type.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <label className="studio-field"><span className="studio-field-label">Name</span>
          <input data-tour="studio:duplicate-name" value={name} onChange={event => setName(event.target.value)} onKeyDown={noEnter}
            aria-invalid={tried && !!problem} aria-describedby="duplicate-name-problem" autoFocus />
        </label>
        <p id="duplicate-name-problem" role={tried && problem ? 'alert' : undefined} className="field-error">{tried ? problem : ''}</p>
        <label className="studio-field"><span className="studio-field-label">Label</span>
          <input data-tour="studio:duplicate-label" value={text} onChange={event => setText(event.target.value)} onKeyDown={noEnter} />
        </label>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="button" data-tour="studio:duplicate-confirm" onClick={submit}>Duplicate</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
