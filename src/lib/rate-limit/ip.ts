import "server-only";
import { isIP } from "node:net";

export function canonicalIp(raw: string): string {
  const kind = isIP(raw);
  if (!kind) throw Error("Invalid IP");
  if (kind === 4) return raw;
  let canonical = "";
  try {
    canonical = new URL(`http://[${raw}]/`).hostname.slice(1, -1).toLowerCase();
  } catch {
    throw Error("Invalid IP");
  }
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(canonical);
  if (mapped) {
    const a = parseInt(mapped[1]!, 16),
      b = parseInt(mapped[2]!, 16);
    return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  return canonical;
}
