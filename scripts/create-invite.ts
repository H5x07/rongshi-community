import "dotenv/config";
import { randomBytes } from "node:crypto";
import { db } from "../lib/db";
import { inviteCodes } from "../lib/db/schema";
import { hashInvite } from "../lib/auth";

const code = process.env.INVITE_CODE?.trim().toUpperCase() || `DEV-${randomBytes(6).toString("hex").toUpperCase()}`;
const role = process.env.INVITE_ROLE === "admin" ? "admin" : "member";
const now = new Date();
db.insert(inviteCodes).values({ codeHash: hashInvite(code), role, label: process.env.INVITE_LABEL || `${role} development invite`, createdAt: now, updatedAt: now }).run();
console.log(`Created invite code: ${code}`);
console.log(`Invite role: ${role}`);
console.log("This code is shown once. Store it securely and do not use this dev helper for production provisioning.");
