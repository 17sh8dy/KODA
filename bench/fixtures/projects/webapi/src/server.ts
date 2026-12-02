import { loadConfig } from "./config";
import { Database } from "./data/Database";

export function startServer(): boolean {
  const config = loadConfig();
  return new Database().connect(`db:${config.port}`);
}
