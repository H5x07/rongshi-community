import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

export function aiConfigReady() {
  return Buffer.byteLength(process.env.AI_CONFIG_SECRET ?? "", "utf8") >= 32;
}

function masterKey() {
  if (!aiConfigReady()) throw new Error("AI 配置尚未完成");
  return scryptSync(process.env.AI_CONFIG_SECRET!, "rongshi-ai", 32);
}

export function encryptAiKey(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `v1:${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${data.toString("base64")}`;
}

export function decryptAiKey(value: string) {
  try {
    const [version, iv, tag, data, extra] = value.split(":");
    if (version !== "v1" || !iv || !tag || !data || extra !== undefined) throw new Error();
    if (Buffer.from(iv, "base64").length !== 12 || Buffer.from(tag, "base64").length !== 16) throw new Error();
    const decipher = createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
  } catch { throw new Error("无法读取 AI 凭据"); }
}
