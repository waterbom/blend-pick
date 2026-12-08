/** Serializable product data shared by the homepage server and client. */
export interface HomeProduct {
  id: string;
  name: string;
  brand: string;
  category: string;
  price: number;
  original_price: number | null;
  stock: number;
  status: string;
  main_image: string | null;
  shipping_label: string;
  sale_closed: boolean;
}

export interface HomeUpcoming {
  id: string;
  name: string;
  brand: string;
  main_image: string | null;
  open_label: string;
}

/** Split visible catalog items without promoting an unavailable offer. */
export function splitHomeProducts<T extends Pick<HomeProduct, "status" | "stock" | "sale_closed">>(products: readonly T[]) {
  const current: T[] = [], past: T[] = [];
  for (const product of products) {
    (product.status === "active" && product.stock !== 0 && !product.sale_closed ? current : past).push(product);
  }
  return { current, past };
}
