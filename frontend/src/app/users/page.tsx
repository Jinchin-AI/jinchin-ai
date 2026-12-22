import type { Metadata } from "next";
import { Suspense } from "react";
import { UserBoard } from "@/components/auth/user-admin";
import { Loading, PageHead } from "@/components/dashboard/parts";
import { requireUser } from "@/lib/server/auth";
import { clientCompanies, listMembers } from "@/lib/server/staff";

export const metadata: Metadata = { title: "Хэрэглэгчид" };

async function Users({ searchParams }: Pick<PageProps<"/users">, "searchParams">) {
  const me = await requireUser("users");
  const { invite, state } = await searchParams;
  const [list, firms] = await Promise.all([listMembers(me), clientCompanies(me)]);
  return (
    <div className="flex w-full max-w-[1160px] flex-col gap-5">
      <PageHead title="Хэрэглэгчид" lead="Ажилтан, харилцагчийн эрх, нэвтрэлт. Админ эрх мэргэжлийн эрхээс тусдаа." />
      <UserBoard key={`${invite}-${state}`} list={list} firms={firms} selfId={me.id} now={new Date().getTime()} inviting={invite === "1"} state={typeof state === "string" ? state : ""} />
    </div>
  );
}

export default function Page({ searchParams }: PageProps<"/users">) {
  return (
    <Suspense fallback={<Loading />}>
      <Users searchParams={searchParams} />
    </Suspense>
  );
}
