import { spawn } from "node:child_process";
import { openSync, closeSync } from "node:fs";
import { resolve } from "node:path";
const log = openSync("./data/dev-server.log", "a");
const child = spawn(process.execPath, [resolve("node_modules/next/dist/bin/next"), "dev", "--hostname", "0.0.0.0", "--port", "3000"], { cwd: process.cwd(), detached: true, stdio: ["ignore", log, log], windowsHide: true });
child.unref(); closeSync(log); console.log(`Project dev server started, PID ${child.pid}, port 3000; log data/dev-server.log`);
