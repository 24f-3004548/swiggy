import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginView } from "@/components/account/login-form";

export const metadata: Metadata = { title: "Account" };

export default function LoginPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-12">
      <Suspense fallback={<div aria-busy="true" aria-label="Loading account" className="h-96" />}>
        <LoginView />
      </Suspense>
    </div>
  );
}
