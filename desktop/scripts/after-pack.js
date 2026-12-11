// electron-builder afterPack.
// Windows: stamp icon + version info into the exe with resedit (pure JS), instead of rcedit under
//   Wine, which doesn't run on Apple Silicon build machines.
// macOS: without a Developer ID certificate, re-sign the bundle ad-hoc. Packaging edits the app
//   (Info.plist, asar), which breaks Electron's original signature, and Apple Silicon refuses to
//   launch code with a broken signature ("dhara is damaged").
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

exports.default = async function afterPack(context) {
  if (context.electronPlatformName === "darwin") return adhocSign(context);
  if (context.electronPlatformName === "win32") return stampWindowsExe(context);
};

function adhocSign(context) {
  if (process.env.CSC_NAME || process.env.CSC_LINK) return; // a real identity is configured: electron-builder signs
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" });
  execFileSync("codesign", ["--verify", "--deep", "--strict", app], { stdio: "inherit" });
  console.log(`  • ad-hoc signed ${path.basename(app)}`);
}

async function stampWindowsExe(context) {
  const ResEdit = await import("resedit");
  const { appInfo } = context.packager;
  const exePath = path.join(context.appOutDir, `${appInfo.productFilename}.exe`);
  const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exe);

  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(__dirname, "..", "build", "icon.ico")));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const groupId = groups.length ? groups[0].id : 1;
  const lang = groups.length ? groups[0].lang : 1033;
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, groupId, lang, ico.icons.map((i) => i.data));

  const [vi] = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const v = appInfo.version.split(".").map(Number);
  vi.setFileVersion(v[0], v[1], v[2], 0, 1033);
  vi.setProductVersion(v[0], v[1], v[2], 0, 1033);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, {
    FileDescription: "dhara",
    ProductName: appInfo.productName,
    CompanyName: "dhara",
    LegalCopyright: appInfo.copyright,
    InternalName: appInfo.productFilename,
    OriginalFilename: `${appInfo.productFilename}.exe`,
    FileVersion: appInfo.version,
    ProductVersion: appInfo.version,
  });
  vi.outputToResourceEntries(res.entries);

  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
  console.log(`  • stamped icon + version into ${path.basename(exePath)}`);
}
