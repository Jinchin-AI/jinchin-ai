import type { Metadata } from "next";
import { Suspense } from "react";
import { CompanyForm } from "@/components/auth/company-form";
import { Card, Loading, PageHead } from "@/components/dashboard/parts";
import { requireUser } from "@/lib/server/auth";
import { getCompany } from "@/lib/server/company-store";
import { storageState } from "@/lib/server/problem";

export const metadata: Metadata = { title: "Компани" };

async function Company() {
  const me = await requireUser("company");
  // First the database itself: when it is behind the site, the profile cannot be read either.
  const s = await storageState();
  const broken = s.missing.length > 0 || s.down;
  return (
    <div className="flex w-full max-w-[720px] flex-col gap-5">
      <PageHead title="Компани" lead="Үнийн санал дээр хэвлэгдэх мэдээлэл, компанийн тохиргоо." />
      {!broken && <CompanyForm c={await getCompany(me.companyId)} />}
      <Card title="Мэдээллийн сан">
        {s.where === "local" ? (
          <p className="text-sm text-ink/70">Энэ компьютер дээрх туршилтын сан. Бүтэц нь өөрөө шинэчлэгдэнэ.</p>
        ) : s.missing.length > 0 ? (
          <div role="alert" className="flex flex-col gap-2 text-sm">
            <p className="font-semibold text-warn">Бүтэц нь сайтын хувилбараас хоцорсон тул зарим хуудас ажиллахгүй.</p>
            <p>Supabase-ийн SQL Editor дээр төслийн docs хавтаснаас эдгээрийг дарааллаар нь ажиллуулна уу:</p>
            <ol className="list-decimal pl-5">
              {s.missing.map((f) => (
                <li key={f} className="font-mono text-[13px] break-all">
                  {f}
                </li>
              ))}
            </ol>
          </div>
        ) : s.down ? (
          <p role="alert" className="text-sm text-warn">
            Мэдээллийн сан хариу өгсөнгүй. Дараа дахин шалгана уу.
          </p>
        ) : (
          <p className="text-sm text-ink/70">Холбогдсон, бүтэц нь сайтын хувилбартай таарч байна.</p>
        )}
      </Card>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Company />
    </Suspense>
  );
}
