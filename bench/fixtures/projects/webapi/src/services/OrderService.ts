import type { Order } from "../models/Order";
import type { Product } from "../models/Product";

export class OrderService {
  placeOrder(items: Product[]): Order {
    return { items, total: this.calculateTotal(items) };
  }

  cancelOrder(order: Order): Order {
    return { ...order, items: [], total: 0 };
  }

  calculateTotal(items: Product[]): number {
    return items.reduce((sum, product) => sum + product.price, 0);
  }
}
