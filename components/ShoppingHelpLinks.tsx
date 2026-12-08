import Link from "next/link";

export default function ShoppingHelpLinks({ food = false }: { food?: boolean }) {
  const link = "inline-flex min-h-11 items-center gap-1 font-semibold text-[#244b1f] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2";
  return (
    <aside className="my-4 rounded-xl border border-[#e4e1d6] bg-[#faf9f5] px-4 py-3 text-sm leading-relaxed text-[#273022]" aria-label="배송과 상품 문의">
      <strong className="block">배송·상품 문제는 여기서 확인하세요</strong>
      <p className="mt-1 break-words text-[#4a5442]">{food
        ? "출고는 상품을 보내는 날이에요. 받은 상품에 파손·누락이나 품질 문제가 있다면 주문 정보를 확인한 뒤 문의해 주세요."
        : "주문 정보와 배송 상태를 확인할 수 있어요. 파손·누락이나 오배송은 교환·반품 안내에서 문의 방법을 확인해 주세요."}</p>
      <div className="flex flex-wrap gap-x-5">
        <Link className={link} href="/orders/lookup">주문·배송 조회 <span aria-hidden="true">↗</span></Link>
        <Link className={link} href="/guide#returns">교환·반품 안내 <span aria-hidden="true">↗</span></Link>
      </div>
    </aside>
  );
}
