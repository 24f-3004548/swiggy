"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { switchDemo } from "@/lib/client/demo-mode";

export function DemoButton({ exit = false }: { exit?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="my-4">
      <button type="button" onClick={() => {
        try { switchDemo(!exit); } catch { setFailed(true); }
      }} className="inline-flex min-h-12 items-center gap-3 rounded-xl bg-[#ff892c] px-5 font-semibold text-[#191715] transition-colors hover:bg-[#ff9e53] active:bg-[#fa8019]">
        {exit ? "Exit demo" : "Try demo"} <ArrowRight size={18} aria-hidden="true" />
      </button>
      {failed && <p role="alert">Allow browser storage to switch modes.</p>}
    </div>
  );
}
