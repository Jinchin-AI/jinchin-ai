import type { Metadata } from "next";
import { Suspense } from "react";
import { UserAdmin } from "@/components/auth/user-admin";
import { requireUser } from "@/lib/server/auth";
import { listClients, listUsers } from "@/lib/server/users";

export const metadata: Metadata = { title: "Хэрэглэгчид" };

async function Users() {
  const me = await requireUser("users");
  const [all, clients] = await Promise.all([listUsers(me.companyId), listClients(me.companyId)]);
  const users = all.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    active: u.active,
    lastLoginAt: u.lastLoginAt,
    clientName: u.clientName,
  }));
  const members = clients.map((c) => ({ ...c, people: all.filter((u) => u.clientId === c.id && u.active).length }));
  return <UserAdmin company={me.companyName} selfId={me.id} users={users} clients={members} />;
}

export default function Page() {
  return (
    <Suspense fallback={<p className="pt-16 text-sm text-ink/55">Ачаалж байна…</p>}>
      <Users />
    </Suspense>
  );
}
