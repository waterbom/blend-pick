import { productFactRows } from "@/lib/product-facts";

export default function ProductFactsCard({ facts }: { facts?: unknown }) {
  const entries = productFactRows(facts);
  if (!entries.length) return null;
  return (
    <section className="my-4 rounded-xl border border-stone-200 bg-stone-50 p-4 text-left text-stone-900" aria-label="구매 전 상품정보">
      <h2 className="mb-2 text-base font-bold">구매 전 상품정보</h2>
      <dl className="divide-y divide-stone-200 text-sm leading-relaxed">
        {entries.map(({ key, label, text }) => (
          <div key={key} className="grid gap-1 py-2 min-[420px]:grid-cols-[8.5rem_minmax(0,1fr)]">
            <dt className="font-semibold">{label}</dt>
            <dd className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
