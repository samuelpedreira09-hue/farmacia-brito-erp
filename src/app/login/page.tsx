import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "Entrar — Farmácia Brito",
};

export default function LoginPage() {
  return (
    <main className="flex min-h-svh flex-1 items-center justify-center bg-background px-4 py-10">
      <Suspense fallback={<div className="h-96 w-full max-w-sm animate-pulse rounded-xl bg-muted" role="status" aria-label="Carregando" />}>
        <LoginForm />
      </Suspense>
    </main>
  );
}
