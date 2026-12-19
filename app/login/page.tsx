import AuthForm from "../auth-form";
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const params = await searchParams;
  return <AuthForm mode="login" next={params.next || "/"} />;
}
