/** Least-recently-used cache operations over a caller-owned Map. */
export class LruCache<V> {
  capacity = 100;

  get(store: Map<string, V>, key: string): V | undefined {
    const value = store.get(key);
    if (value !== undefined) {
      store.delete(key);
      store.set(key, value);
    }
    return value;
  }

  set(store: Map<string, V>, key: string, value: V): void {
    store.delete(key);
    store.set(key, value);
    if (store.size > this.capacity) store.delete(store.keys().next().value as string);
  }
}
