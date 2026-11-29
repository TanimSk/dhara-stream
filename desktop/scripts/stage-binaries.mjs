// Copy only the target platform's ffmpeg + ffprobe into vendor/<platform>-<arch>/ for packaging.
// Usage: node scripts/stage-binaries.mjs win32 x64
import { execSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [platform = process.platform, arch = process.arch] = process.argv.slice(2);
const ext = platform === "win32" ? ".exe" : "";
const nm = join(root, "node_modules");

const ffmpeg = join(nm, "ffmpeg-static", `ffmpeg${ext}`);
if (!existsSync(ffmpeg) || platform !== process.platform) {
  // ffmpeg-static's own installer fetches the build for another platform.
  execSync("node install.js", {
    cwd: join(nm, "ffmpeg-static"),
    stdio: "inherit",
    env: { ...process.env, npm_config_platform: platform, npm_config_arch: arch },
  });
}
const ffprobe = join(nm, "ffprobe-static", "bin", platform, arch, `ffprobe${ext}`);
if (!existsSync(ffprobe)) throw new Error(`no ffprobe for ${platform}-${arch}`);

const out = join(root, "vendor", `${platform}-${arch}`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyFileSync(ffmpeg, join(out, `ffmpeg${ext}`));
copyFileSync(ffprobe, join(out, `ffprobe${ext}`));
if (!ext) for (const f of ["ffmpeg", "ffprobe"]) chmodSync(join(out, f), 0o755);
console.log(`staged ffmpeg + ffprobe → vendor/${platform}-${arch}`);
