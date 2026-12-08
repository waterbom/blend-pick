import ShipDatesAdmin from "@/components/admin/ShipDatesAdmin";

export default async function Page({params}:{params:Promise<{id:string}>}) {
  return <ShipDatesAdmin productId={(await params).id}/>;
}
