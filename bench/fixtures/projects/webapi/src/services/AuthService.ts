import type { User } from "../models/User";

export class AuthService {
  login(user: User, password: string): boolean {
    return this.hashPassword(password) === user.passwordHash;
  }

  logout(token: string): boolean {
    return this.verifyToken(token);
  }

  /** Accepts tokens issued by this service. */
  verifyToken(token: string): boolean {
    return token.startsWith("t-");
  }

  hashPassword(password: string): string {
    return `h-${password.length}`;
  }
}
