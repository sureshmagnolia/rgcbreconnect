"use client";
import { useEffect, useState } from "react";

/** Greets in the member's own local time (they live all over the world). */
export function Greeting({ name }: { name: string }) {
  const [hello, setHello] = useState("Hello");
  useEffect(() => {
    const h = new Date().getHours();
    setHello(h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening");
  }, []);
  return <>{hello}, {name.split(" ")[0]}</>;
}
