import { notFound } from 'next/navigation';
import Header from '@/components/Header';
import { currentSite } from '@/lib/site-server';
import { DangungHero, DangungNavigation, DangungIntro, DangungStory, DangungGuide, DangungClosing } from '@/components/dangung/Landing';
import { DangungAvailabilityProvider } from '@/components/dangung/Availability';
import BookingTabs from '@/components/dangung/BookingTabs';
import DangungInteractions from '@/components/dangung/Interactions';
import '@/components/dangung/dangung.css';
import '@/components/dangung/stay.css';
export const metadata={
 title:'단궁 × 블랜드픽 | 한옥 정원 독채 숙박·파티룸·촬영대관',
 description:'사계절 한옥 정원, 새롭게 단장한 객실, 독채 전용 바비큐와 바로 옆 한식·카페까지. 단궁에서 친구·가족과 함께할 하루를 만나보세요.',
 alternates:{canonical:'https://shop.blendpunch.com/hotel/dangung'},
 openGraph:{title:'단궁 × 블랜드픽',description:'한옥의 멋, 정원의 여유. 함께여서 더 좋은 하루.',url:'https://shop.blendpunch.com/hotel/dangung',images:[{url:'https://shop.blendpunch.com/hotel/dangung/photo-01.jpg'}]},
};
export default async function DangungPage(){
 if((await currentSite()).key!=='blendpick')notFound();
 return <><Header/><div className="dangung dg-stay-page" data-dangung-version="2026-11-booking-calendar-tabs-1"><DangungAvailabilityProvider>
  <DangungHero/>
  <DangungNavigation/>
  <main>
   <DangungIntro/>
   <div className="dgs-layout">
    <div className="dgs-main-story"><DangungStory/></div>
    <aside className="dgs-reservation-rail" aria-label="단궁 독채·파티룸 예약"><BookingTabs clientKey={process.env.TOSS_CLIENT_KEY||''} contact="https://pf.kakao.com/_VyING/chat"/></aside>
    <div className="dgs-main-guide"><DangungGuide/></div>
   </div>
  </main>
  <DangungClosing/>
  <DangungInteractions/>
 </DangungAvailabilityProvider></div></>;
}
