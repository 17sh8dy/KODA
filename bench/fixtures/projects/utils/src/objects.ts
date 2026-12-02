export function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function deepMerge(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = deepClone(a);
  for (const [key, value] of Object.entries(b)) out[key] = value;
  return out;
}

export function isEmpty(value: object): boolean {
  return Object.keys(value).length === 0;
}
