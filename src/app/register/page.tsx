import { Suspense } from "react";
import { RegistrationFlow } from "@/components/registration-flow";

export default function RegisterPage({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  return <Suspense fallback={<div className="dashboard-loading">Loading registration…</div>}><RegisterForm searchParams={searchParams} /></Suspense>;
}

async function RegisterForm({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  const params = await searchParams;
  return <RegistrationFlow initialRole={params.role === "provider" ? "provider" : "customer"} />;
}
