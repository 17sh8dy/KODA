import type { Product } from "./Product";

export interface Order {
  items: Product[];
  total: number;
}
