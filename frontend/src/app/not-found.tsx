import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center">
      <p className="tabular text-[52px] leading-none font-bold text-ink/20">404</p>
      <h1 className="text-xl font-bold">Хуудас олдсонгүй</h1>
      <Link href="/" className="text-sm font-semibold text-brand underline-offset-4 hover:underline">
        Нүүр хуудас руу буцах
      </Link>
    </div>
  );
}
