import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

// Loaded by the existing Desktop Host through its profile plugin loader.
export const inject = ["connection", "webServer"];
export function apply(ctx, { file }) {
  const url = ctx.connection.authenticatedUrl(
    `${ctx.webServer.protocol}//127.0.0.1:${ctx.webServer.port}`,
  );
  const record = JSON.stringify({ pid: process.pid, url, generation: randomUUID() });
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}`;
  try {
    fs.writeFileSync(temporary, record, { mode: 0o600, flag: "wx" });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  ctx.on("dispose", () => {
    try {
      if (fs.readFileSync(file, "utf8") === record) fs.unlinkSync(file);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  });
}
