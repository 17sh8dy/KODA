import { validateEmail } from "../util/validation";

export class EmailSender {
  send(to: string, body: string): boolean {
    return validateEmail(to) && body.length > 0;
  }
}
