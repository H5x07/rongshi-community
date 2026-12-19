export function validateCredentials(value: unknown) {
  if (!value || typeof value !== "object") return "请输入用户名和密码";
  const input = value as Record<string, unknown>;
  const username = typeof input.username === "string" ? input.username.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (!/^[a-z0-9_]{3,24}$/.test(username)) return "用户名需为 3-24 位字母、数字或下划线";
  if (password.length < 8 || password.length > 128) return "密码需为 8-128 位";
  return { username, password };
}
