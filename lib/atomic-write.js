import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Write through a sibling temp file so readers never see a partial file.
 * Windows rejects the rename with EPERM/EBUSY while another process holds the
 * target open, so retry briefly. The temp file is removed on every exit path.
 */
export function writeFileAtomicSync(path, body) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tmp, body, "utf8");
    let lastError;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        renameSync(tmp, path);
        return;
      } catch (error) {
        lastError = error;
        if (error?.code !== "EPERM" && error?.code !== "EBUSY") throw error;
        pause(25 * (attempt + 1));
      }
    }
    throw lastError;
  } finally {
    rmSync(tmp, { force: true });
  }
}
