// 에이전트 API 들이 함께 쓰는 서버 연결부: 관리자 확인, 상품 읽기, 외부 서비스 연결.
import nodemailer from 'nodemailer';
import { cookies, headers } from 'next/headers';
import { verifyAdminToken } from '@/lib/auth';
import { currentAdminSite, adminProductScopeSql } from '@/lib/admin-site';
import shopPool from '@/lib/db-shop';
import osPool from '@/lib/db';
import { claudeAgentLlm, claudeConfigured, type AgentLlm, type ProductBrief } from '@/lib/agent/claude';
import { graphInstagramProvider, instagramConfigured, type InstagramProvider } from '@/lib/agent/instagram';
import { senderConfig, type MailTransport, type SenderConfig } from '@/lib/agent/proposal';
import type { SiteKey } from '@/lib/sites';
import type { Row } from '@/lib/agent/db';

export async function agentAdmin() {
  const token = (await cookies()).get('admin_token')?.value;
  if (!token) return null;
  const admin = await verifyAdminToken(token);
  if (!admin) return null;
  const site = (await currentAdminSite()).key;
  return { admin, site };
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AgentProduct = ProductBrief & { id: string; defaultCommission: number | null; mainImage: string | null };

function plain(html: string | null): string | null {
  if (!html) return null;
  return html.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1200) || null;
}

function toProduct(r: Row): AgentProduct {
  return {
    id: r.id, name: r.name, brand: r.brand ?? null, category: r.category ?? null,
    price: r.price === null ? null : Number(r.price), groupbuyPrice: r.link_price === null || r.link_price === undefined ? null : Number(r.link_price),
    description: plain(r.description ?? null), defaultCommission: r.influencer_rate === null || r.influencer_rate === undefined ? null : Number(r.influencer_rate),
    mainImage: r.main_image ?? null,
  };
}

/** 이 관리자 사이트 범위의 공구 상품. 판매 종료·보관된 상품은 뺀다. */
export async function listAgentProducts(site: SiteKey): Promise<AgentProduct[]> {
  const c = adminProductScopeSql(site, 'category', 1);
  const { rows } = await shopPool.query(
    `SELECT id,name,brand,category,price,link_price,influencer_rate,main_image,NULL::text description
       FROM products_shop WHERE ${c.sql} AND archived_at IS NULL
      ORDER BY created_at DESC LIMIT 200`, [c.param]);
  return rows.map(toProduct);
}

export async function loadAgentProduct(site: SiteKey, id: string): Promise<AgentProduct | null> {
  if (!UUID.test(id)) return null;
  const c = adminProductScopeSql(site, 'category', 2);
  const { rows } = await shopPool.query(
    `SELECT id,name,brand,category,price,link_price,influencer_rate,main_image,description
       FROM products_shop WHERE id=$1 AND ${c.sql} AND archived_at IS NULL`, [id, c.param]);
  return rows[0] ? toProduct(rows[0]) : null;
}

/** 이미 등록된 인플루언서 중 인스타 계정. 옛 OS 데이터는 제외(shop_managed). */
export async function influencerSeeds(): Promise<string[]> {
  const { rows } = await osPool.query(
    `SELECT handle FROM influencers WHERE shop_managed = true AND handle IS NOT NULL
        AND (platform ILIKE '%insta%' OR platform LIKE '%인스타%') LIMIT 200`);
  return rows.map(r => String(r.handle));
}

export function agentInstagram(): InstagramProvider | null {
  return instagramConfigured() ? graphInstagramProvider() : null;
}

export function agentLlm(): AgentLlm | null {
  return claudeConfigured() ? claudeAgentLlm() : null;
}

export async function agentSender(): Promise<SenderConfig | null> {
  return senderConfig(process.env, (await headers()).get('host') ?? undefined);
}

/** Gmail SMTP 발송. 거절이 확실할 때(5xx·수신자 거부)만 definite. 나머지는 확인이 필요한 결과로 남긴다. */
export const gmailTransport = (senderName: string): MailTransport => async mail => {
  const transport = nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 587, secure: false, requireTLS: true,
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 15000,
  });
  try {
    const result = await transport.sendMail({
      from: { name: senderName, address: process.env.GMAIL_USER! },
      ...(process.env.AGENT_REPLY_TO ? { replyTo: process.env.AGENT_REPLY_TO } : {}),
      to: mail.to, subject: mail.subject, text: mail.text, headers: mail.headers,
      disableFileAccess: true, disableUrlAccess: true,
    });
    if (result.accepted?.some(a => typeof a === 'string' && a.toLowerCase() === mail.to)) return { ok: true };
    return { ok: false, definite: true, code: 'RECIPIENT_REJECTED' };
  } catch (error) {
    const code = (error as { responseCode?: number }).responseCode;
    if (typeof code === 'number' && code >= 500) return { ok: false, definite: true, code: `SMTP_${code}` };
    return { ok: false, definite: false, code: 'SMTP_UNCERTAIN' };
  } finally {
    transport.close();
  }
};
