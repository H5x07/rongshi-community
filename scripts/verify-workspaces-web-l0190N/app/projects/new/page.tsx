import { getCurrentUser } from "../../../lib/auth";
import { redirect } from "next/navigation";
import Builder from "./builder";

export default async function NewProjectPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/projects/new");
  return <Builder isAdmin={user.role === "admin"} />;
}
