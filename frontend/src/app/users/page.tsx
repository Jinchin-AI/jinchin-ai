import type { Metadata } from "next";
import { Suspense } from "react";
import { UserAdmin } from "@/components/auth/user-admin";
import { requireUser } from "@/lib/server/auth";
import { listUsers } from "@/lib/server/users";

export const metadata: Metadata = { title: "Хэрэглэгчид" };

async function Users() {
  const me = await requireUser("users");
  const users = (await listUsers(me.companyId)).map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    active: u.active,
    lastLoginAt: u.lastLoginAt,
  }));
  return <UserAdmin company={me.companyName} selfId={me.id} users={users} />;
}

export default function Page() {
  return (
    <Suspense fallback={<p className="pt-16 text-sm text-ink/55">Ачаалж байна…</p>}>
      <Users />
    </Suspense>
  );
}
