"use strict";
// Daily log files in logs/, kept for 30 days, plus console output.
const fs = require("fs");
const path = require("path");

function createLogger(dir, keepDays = 30) {
  fs.mkdirSync(dir, { recursive: true });
  let lastClean = 0;
  const clean = () => {
    if (Date.now() - lastClean < 6 * 3600 * 1000) return;
    lastClean = Date.now();
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      try { if (Date.now() - fs.statSync(p).mtimeMs > keepDays * 86400000) fs.unlinkSync(p); } catch {}
    }
  };
  const write = (level, msg) => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const line = `${day} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} [${level}] ${msg}`;
    (level === "ERROR" ? console.error : console.log)(line);
    try { fs.appendFileSync(path.join(dir, `bridge-${day}.log`), line + "\n", "utf8"); } catch {}
    clean();
  };
  return {
    info: (m) => write("INFO", m),
    warn: (m) => write("WARN", m),
    error: (m) => write("ERROR", m),
  };
}

module.exports = { createLogger };
