import fs from "node:fs";

export function readDesktopHost(file) {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || (stat.mode & 0o077) ||
        (process.getuid && stat.uid !== process.getuid())) throw Error();
    const record = JSON.parse(fs.readFileSync(file, "utf8"));
    const url = new URL(record.url);
    // DSH 0.3: a bridge-owned credential cookie on a bare loopback origin.
    if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" ||
        !url.port || url.username || url.password || url.pathname !== "/" || url.search ||
        typeof record.cookie !== "string" ||
        !/^pokite-dsh-bridge=[A-Za-z0-9_-]{43}$/.test(record.cookie) ||
        !Number.isSafeInteger(record.pid) || record.pid <= 0 ||
        typeof record.generation !== "string" || !record.generation) throw Error();
    process.kill(record.pid, 0);
    return { ...record, origin: url.origin };
  } catch {
    throw Object.assign(Error("DeepSeek Harness 桌面连接不可用：请打开桌面版并确认已安装 Pokite 连接插件"),
      { code: "DSH_DESKTOP_UNAVAILABLE", status: 503 });
  }
}
