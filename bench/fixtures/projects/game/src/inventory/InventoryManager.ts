import { Item } from "./Item";

export class InventoryManager {
  items: Item[] = [];
  capacity = 20;

  addItem(item: Item): boolean {
    if (this.items.length >= this.capacity) return false;
    this.items.push(item);
    return true;
  }

  removeItem(item: Item): void {
    this.items = this.items.filter((i) => i !== item);
  }

  hasItem(item: Item): boolean {
    return this.items.includes(item);
  }
}
