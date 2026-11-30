import { notFound } from 'next/navigation';
import { currentAdminSite } from '@/lib/admin-site';
import PartyAdmin from '@/components/dangung/PartyAdmin';
import DangungAdmin from '@/components/dangung/Admin';
export default async function Page(){if((await currentAdminSite()).key!=='blendpick')notFound();return <div className="mx-auto max-w-6xl space-y-8"><DangungAdmin/><PartyAdmin/></div>;}
