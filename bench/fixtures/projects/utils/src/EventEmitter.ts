export class EventEmitter {
  listeners = new Map<string, ((payload: unknown) => void)[]>();

  on(event: string, listener: (payload: unknown) => void): void {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
  }

  off(event: string, listener: (payload: unknown) => void): void {
    this.listeners.set(
      event,
      (this.listeners.get(event) ?? []).filter((l) => l !== listener),
    );
  }

  emit(event: string, payload: unknown): number {
    const listeners = this.listeners.get(event) ?? [];
    for (const listener of listeners) listener(payload);
    return listeners.length;
  }
}
