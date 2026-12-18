import { requireRole } from "@/lib/supabase/authorization";

export default async function TriviaLayout({ children }: { children: React.ReactNode }) {
  await requireRole(["COORDINADOR", "SUPERVISOR", "JEFE"]);
  return children;
}
