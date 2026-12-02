import type { User } from "../models/User";
import { handleError } from "../util/http";
import { validateEmail } from "../util/validation";
import { AuthService } from "./AuthService";

export class UserService {
  createUser(email: string, password: string, auth: AuthService): User {
    if (!validateEmail(email)) throw new Error(handleError("invalid email"));
    return { email, passwordHash: auth.hashPassword(password) };
  }

  getUserById(users: User[], email: string): User | undefined {
    return users.find((user) => user.email === email);
  }

  updateUser(user: User, email: string): User {
    return { ...user, email };
  }

  deleteUser(users: User[], email: string): User[] {
    return users.filter((user) => user.email !== email);
  }
}
