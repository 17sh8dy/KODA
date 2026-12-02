import type { Product } from "../models/Product";
import { Database } from "./Database";

export class ProductRepository {
  findAll(db: Database): Product[] {
    return db.query("select * from products").map((row) => ({ price: Number(row) }));
  }

  findById(db: Database, index: number): Product | undefined {
    return this.findAll(db)[index];
  }

  save(db: Database, product: Product): boolean {
    return db.query(`insert ${product.price}`).length === 0;
  }
}
