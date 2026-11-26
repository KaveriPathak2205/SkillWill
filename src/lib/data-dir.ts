import "server-only";

import path from "node:path";

export function dataDir() {
  if (process.env.VERCEL) return "/tmp/skillloop";
  return path.join(process.cwd(), "data");
}
