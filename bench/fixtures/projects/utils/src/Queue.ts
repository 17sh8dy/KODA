export class Queue<T> {
  enqueue(items: T[], item: T): T[] {
    return [...items, item];
  }

  dequeue(items: T[]): [T | undefined, T[]] {
    return [items[0], items.slice(1)];
  }
}
