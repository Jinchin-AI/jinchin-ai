// Who an invitation link is for, while it still works: not expired, not used, and the account is open.
import { readInvite } from "./token";
import { getUser, type User } from "./users";

export async function invited(token: string): Promise<User | null> {
  const claim = readInvite(token);
  const u = claim && (await getUser(claim.userId, claim.version));
  return u && u.active && u.sessionVersion === claim.version ? u : null;
}
