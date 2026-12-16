import type { ChecklistItem } from '../../lib/studio-pieces';

export function TourChecklist({ items, checkpoint, valid, why }: {
  items: ChecklistItem[]; checkpoint: boolean; valid: boolean | undefined; why: string | undefined;
}) {
  return <div className="tour-checklist">
    <ul aria-label="What this step adds">{items.map((item, index) => <li key={index} data-held={item.held ? '' : undefined}>
      <span aria-hidden="true">{item.held ? '✓' : '○'}</span> {item.label}<span className="sr-only">{item.held ? ', done' : ', to do'}</span>
    </li>)}
      {checkpoint && <li data-held={valid ? '' : undefined}><span aria-hidden="true">{valid ? '✓' : '○'}</span> Draft is valid</li>}
    </ul>
    {why && <p className="tour-why">{why}</p>}
  </div>;
}
