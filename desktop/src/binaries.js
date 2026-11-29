// Locate ffmpeg/ffprobe: DHARA_FFMPEG/DHARA_FFPROBE env, then the packaged copies in
// resources/bin (staged per platform at build time), then the npm static builds (dev), then PATH.
const fs = require("node:fs");
const path = require("node:path");

const exe = (name) => name + (process.platform === "win32" ? ".exe" : "");

function packaged(name) {
  if (!process.resourcesPath) return null;
  const p = path.join(process.resourcesPath, "bin", exe(name));
  return fs.existsSync(p) ? p : null;
}

function fromPackage(name) {
  try {
    let p = require(name);
    p = typeof p === "string" ? p : p.path;
    return p && fs.existsSync(p) ? p : null;
  } catch {
    return null;
  }
}

module.exports = {
  ffmpeg: process.env.DHARA_FFMPEG || packaged("ffmpeg") || fromPackage("ffmpeg-static") || "ffmpeg",
  ffprobe: process.env.DHARA_FFPROBE || packaged("ffprobe") || fromPackage("ffprobe-static") || "ffprobe",
};
