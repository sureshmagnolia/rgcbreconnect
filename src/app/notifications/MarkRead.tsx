"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { markNotificationsRead } from "@/app/social-actions";

export function MarkRead() {
  const router = useRouter();
  useEffect(() => { markNotificationsRead().then(() => router.refresh()); }, [router]);
  return null;
}
