import { getAgencyLogo } from "@/lib/settings";

export async function GET() {
  const logo = await getAgencyLogo();
  if (!logo) return new Response("Chưa có logo", { status: 404 });
  return new Response(Buffer.from(logo.b64, "base64"), { headers: { "content-type": logo.mime, "cache-control": "no-store" } });
}
