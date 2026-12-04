"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Làm mới trang định kỳ khi còn job đang chạy. */
export function AutoRefresh({ active, ms = 4000 }: { active: boolean; ms?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), ms);
    return () => clearInterval(t);
  }, [active, ms, router]);
  return null;
}
