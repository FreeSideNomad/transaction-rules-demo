declare module 'virtual:transaction-rules-glue' {
  export default function init(options: { module_or_path: URL }): Promise<unknown>;
  export function dispatch(request: string): string;
}
