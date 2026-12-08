import ProductFormClient from "@/components/admin/ProductFormClient";

export default async function EditProductPage({params,searchParams}:{
  params:Promise<{id:string}>; searchParams:Promise<{step?:string|string[]}>;
}) {
  const [{id},query]=await Promise.all([params,searchParams]);
  return <ProductFormClient mode="edit" productId={id} initialStep={query.step==="options"?1:0} />;
}
