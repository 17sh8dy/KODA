export function parseQuery(query: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const pair of query.replace(/^\?/, "").split("&")) {
    const [key, value] = pair.split("=");
    if (key) result[key] = value ?? "";
  }
  return result;
}

export function handleError(message: string): string {
  return `Error: ${message}`;
}
