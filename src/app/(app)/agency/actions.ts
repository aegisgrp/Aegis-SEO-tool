"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { setSetting, type Agency } from "@/lib/settings";
import { sql } from "@/lib/db";

const FIELDS: (keyof Agency)[] = ["name", "legal_name", "address", "phone", "email", "website", "prepared_by", "access_email", "social_account"];

export async function saveAgency(fd: FormData) {
  const value = Object.fromEntries(FIELDS.map((f) => [f, String(fd.get(f) ?? "").trim()]));
  if (!value.name) value.name = "Aegis";
  await setSetting("agency", value);

  let err = "";
  const logo = fd.get("logo");
  if (logo instanceof File && logo.size > 0) {
    if (!["image/png", "image/jpeg"].includes(logo.type)) err = "Logo phải là file PNG hoặc JPG.";
    else if (logo.size > 400_000) err = "Logo nặng quá 400 KB, hãy dùng file nhỏ hơn.";
    else await setSetting("agency_logo", { mime: logo.type, b64: Buffer.from(await logo.arrayBuffer()).toString("base64") });
  }
  if (fd.get("remove_logo")) await sql`delete from app_settings where key = 'agency_logo'`;
  revalidatePath("/agency");
  redirect(err ? `/agency?err=${encodeURIComponent(err)}` : "/agency?saved=1");
}
