import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/lib/contracts";

/** Client Supabase para o navegador (só leitura de sessão/realtime; regras de negócio ficam no servidor). */
export function createSupabaseBrowserClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  );
}
