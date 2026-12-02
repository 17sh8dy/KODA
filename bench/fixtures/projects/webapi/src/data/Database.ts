export class Database {
  connect(url: string): boolean {
    return url.length > 0;
  }

  query(sql: string): string[] {
    return sql.length > 0 ? [] : [];
  }
}
