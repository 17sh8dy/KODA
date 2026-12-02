import type { User } from "../models/User";
import { AuthService } from "../services/AuthService";
import { UserService } from "../services/UserService";

export class UserController {
  register(email: string, password: string): User {
    return new UserService().createUser(email, password, new AuthService());
  }

  getProfile(users: User[], email: string): User | undefined {
    return new UserService().getUserById(users, email);
  }
}
