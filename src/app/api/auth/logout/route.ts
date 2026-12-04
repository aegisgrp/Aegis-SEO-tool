import { NextResponse } from "next/server";
import { authConfig, SESSION_COOKIE } from "@/lib/auth";

export async function POST() {
  const res = NextResponse.redirect(new URL("/login", authConfig.appUrl), 303);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
