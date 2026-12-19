import AuthForm from "../auth-form";
export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const params = await searchParams;
  return <AuthForm mode="register" next={params.next || "/"} />;
}
