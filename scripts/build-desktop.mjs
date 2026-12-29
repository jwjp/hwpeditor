// The same app for the desktop, in its own folder.
import { execSync } from "node:child_process";

const env = { ...process.env, BASE: "/", OUT: "dist-desktop" };
for (const command of ["npm run assets", "npx tsc --noEmit", "npx vite build", "node scripts/postbuild.mjs"]) execSync(command, { env, stdio: "inherit" });
