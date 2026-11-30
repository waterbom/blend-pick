import { notFound } from 'next/navigation';
import Header from '@/components/Header';
import { currentSite } from '@/lib/site-server';
import PartyResult from '@/components/dangung/PartyResult';
import '@/components/dangung/dangung.css';

export const metadata={title:'단궁 파티룸 예약 확인',robots:{index:false,follow:false},referrer:'no-referrer'};
export default async function PartyResultPage(){
 if((await currentSite()).key!=='blendpick')notFound();
 return <><Header/><div className="dangung"><PartyResult/></div></>;
}
