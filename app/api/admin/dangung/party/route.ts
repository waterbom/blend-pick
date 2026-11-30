import { guard, body, failure } from '@/lib/dangung-server';
import { BookingError } from '@/lib/dangung-core.cjs';
import { party, partyPaymentReady } from '@/lib/dangung-party-server';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(value:unknown)=>Response.json(value,{headers:{'Cache-Control':'no-store'}});

export async function GET(){
 try{await guard(undefined,true);return json({...await party.admin(),paymentReady:partyPaymentReady()});}catch(e){return failure(e);}
}
export async function POST(req:Request){
 try{
  await guard(req,true);
  const input=await body(req);
  switch(input?.action){
   case 'configure':
    if(input.config?.enabled&&!partyPaymentReady())throw new BookingError('토스 실결제 및 휴대폰 인증 설정을 먼저 확인해 주세요.',409);
    return json(await party.configure(input));
   case 'block':return json(await party.block(input));
   case 'releaseBlock':return json(await party.releaseBlock(input.id));
   case 'reconcile':return json(await party.reconcile(input.id));
   case 'refund':return json(await party.cancel(input.id,input.amount,input.reason));
   default:throw new BookingError('잘못된 요청입니다.');
  }
 }catch(e){return failure(e);}
}
