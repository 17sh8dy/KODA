export class RateLimiter {
  allow(requestsThisMinute: number): boolean {
    return requestsThisMinute < 100;
  }
}
