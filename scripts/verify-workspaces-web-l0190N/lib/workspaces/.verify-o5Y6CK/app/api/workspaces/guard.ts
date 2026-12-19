import type { NextRequest } from "next/server";

export function sameSite(request: NextRequest) {
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  return (!site || site === "same-origin") &&
    (!origin || origin === `${request.nextUrl.protocol}//${request.headers.get("host")}`);
}
