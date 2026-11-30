import { cookies } from 'next/headers';
import { guard, owner, body, failure } from '@/lib/dangung-server';
import { BookingError } from '@/lib/dangung-core.cjs';
import { party, partyPaymentReady } from '@/lib/dangung-party-server';
import { isPhoneVerified } from '@/lib/phone-verify';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(value:unknown)=>Response.json(value,{headers:{'Cache-Control':'no-store'}});

export async function GET(req:Request){
 try{
  await guard();
  const query=new URL(req.url).searchParams;
  if(query.has('id'))return json(await party.status(query.get('id'),await owner()));
  if(query.has('requestId'))return json(await party.status(query.get('requestId'),await owner(),true));
  const data=await party.availability(query.get('day')??undefined);
  if(data.enabled)await owner(true);
  return json(data.enabled && !query.has('day') ? {...data,clientKey:process.env.TOSS_CLIENT_KEY} : data);
 }catch(e){return failure(e);}
}
export async function POST(req:Request){
 try{
  await guard(req);
  const input=await body(req);
  if(input?.action==='confirm')return json(await party.confirm(input,await owner()));
  if(input?.action==='reconcile')return json(await party.reconcile(input.orderId,await owner()));
  if(input?.action!=='request')throw new BookingError('잘못된 요청입니다.');
  if(!partyPaymentReady())throw new BookingError('파티룸 온라인 결제를 준비 중입니다.',503);
  const token=(await cookies()).get('phone_verified')?.value??'';
  if(!await isPhoneVerified(token,input.buyerPhone??''))throw new BookingError('휴대폰 인증을 완료해 주세요.');
  return json(await party.request(input,await owner()));
 }catch(e){return failure(e);}
}
