"use server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "../../lib/auth";
import { createAdminInvite, resetUserPassword, setUserDisabled, setUserRole, revokeInvite } from "../../lib/admin";
async function run(fn: (id: number) => { ok?: string; error?: string }) { const user = await getCurrentUser(); if (!user || user.role !== "admin") return { error: "仅管理员可操作" }; try { const result = fn(user.id); revalidatePath("/admin"); return result; } catch (e) { return { error: e instanceof Error ? e.message : "操作失败" }; } }
export async function adminUserAction(formData: FormData) { const target = Number(formData.get("userId")); const action = String(formData.get("action")); return run((id) => action === "disable" ? setUserDisabled(id, target, true) : action === "reactivate" ? setUserDisabled(id, target, false) : setUserRole(id, target, String(formData.get("role")) as "member" | "admin")); }
export async function adminPasswordAction(formData: FormData) { return run((id) => resetUserPassword(id, Number(formData.get("userId")), formData.get("password"))); }
export async function adminInviteAction(formData: FormData) { return run((id) => revokeInvite(id, Number(formData.get("inviteId")))); }
export async function adminCreateInviteAction(formData: FormData) { return run((id) => createAdminInvite(id, formData.get("role"), formData.get("label"))); }
