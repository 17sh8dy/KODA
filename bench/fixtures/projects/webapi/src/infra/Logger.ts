export class Logger {
  info(message: string): string {
    return `[info] ${message}`;
  }

  error(message: string): string {
    return `[error] ${message}`;
  }
}
