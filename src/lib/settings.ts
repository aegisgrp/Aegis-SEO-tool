// Cài đặt chung của app (thông tin agency in lên proposal, tin nhắn mẫu).
import { sql } from "./db";

export type Agency = {
  name: string;
  legal_name: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  prepared_by: string;
  /** Email nhận quyền truy cập từ khách (Google Business Profile...). */
  access_email: string;
  /** Tài khoản Facebook / LinkedIn nhận quyền xem số liệu. */
  social_account: string;
};

const DEFAULT_AGENCY: Agency = { name: "Aegis", legal_name: "", address: "", phone: "", email: "", website: "", prepared_by: "", access_email: "", social_account: "" };

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const [r] = await sql`select value from app_settings where key = ${key}`;
  return r ? (r.value as T) : fallback;
}

export async function setSetting(key: string, value: unknown) {
  await sql`insert into app_settings (key, value) values (${key}, ${sql.json(value as any)})
    on conflict (key) do update set value = excluded.value, updated_at = now()`;
}

export async function getAgency(): Promise<Agency> {
  return { ...DEFAULT_AGENCY, ...(await getSetting<Partial<Agency>>("agency", {})) };
}

export type Logo = { mime: string; b64: string };
export async function getAgencyLogo(): Promise<Logo | null> {
  return getSetting<Logo | null>("agency_logo", null);
}
