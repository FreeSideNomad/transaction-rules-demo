declare module 'virtual:transaction-rules-glue' {
  export default function init(options: { module_or_path: URL }): Promise<unknown>;
  export function start(): Promise<void>;
  export function handle(request: string): Promise<string>;
  export function snapshot(): void;
  export function restore(): boolean;
  export function note_changes(): void;
  export function mark_changed(): void;
}
