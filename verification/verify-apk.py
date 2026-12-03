import hashlib
import io
import json
from pathlib import Path
import re
from zipfile import ZipFile
from PIL import Image

root = Path(__file__).resolve().parent.parent
apk = root / "app/build/outputs/apk/release/app-release.apk"
output = root / "verification/output"
expected = json.loads((root / "verification/release.json").read_text())
expected_html = (root / "verification/html.sha256").read_text().split()[0]
icons = json.loads((root / "verification/icon-resources.json").read_text(encoding="utf-8"))
verified_icons = []
assert hashlib.sha256((root / "app/src/main/res/drawable-nodpi/app_logo.png").read_bytes()).hexdigest() == icons["sourceSha256"]
resources = {}
current_resource = None
for line in (output / "apk-resources.txt").read_text().splitlines():
    entry = re.match(r"\s*resource 0x[0-9a-fA-F]+ (?:[\w.]+:)?([\w]+/[\w.]+)", line)
    if entry:
        current_resource = entry.group(1)
        resources.setdefault(current_resource, [])
    file_value = re.match(r"\s*\(([^)]*)\).*?\b(res/[^\s]+\.(?:png|xml|webp))\b", line)
    if current_resource and file_value:
        resources[current_resource].append({"config": file_value.group(1), "path": file_value.group(2)})


def resource_path(kind, name, qualifier, suffix):
    candidates = [entry["path"] for entry in resources.get(kind + "/" + name, [])
                  if qualifier in entry["config"].split("-") and entry["path"].endswith(suffix)]
    assert len(candidates) == 1, f"Resource mapping missing or ambiguous: {kind}/{name} ({qualifier}): {candidates}"
    return candidates[0]


with ZipFile(apk) as archive:
    actual = hashlib.sha256(archive.read("assets/index.html")).hexdigest()
    assert actual == expected_html, "Bundled HTML differs from the original v2.10 file"
    assert "classes.dex" in archive.namelist(), "APK must contain executable Android code"
    for source_path, resource in icons["resources"].items():
        source = Path(source_path)
        kind, qualifier = source.parent.name.split("-", 1)
        entry = resource_path(kind, source.stem, qualifier, ".png")
        picture = Image.open(io.BytesIO(archive.read(entry))).convert("RGBA")
        assert list(picture.size) == resource["pixels"], f"Icon dimensions changed: {source_path}"
        assert hashlib.sha256(picture.tobytes()).hexdigest() == resource["rgbaSha256"], f"Icon pixels differ: {source_path}"
        verified_icons.append({"source": source_path, "apkPath": entry, "pixels": resource["pixels"], "rgbaSha256": resource["rgbaSha256"]})
    for name in ["ic_launcher", "ic_launcher_round"]:
        assert resource_path("mipmap", name, "anydpi", ".xml") in archive.namelist(), "Adaptive icon missing"
manifest = (output / "apk-manifest.txt").read_text()
package = re.search(r"^package: name='([^']+)' versionCode='([^']+)' versionName='([^']+)'", manifest, re.MULTILINE)
assert package, "APK package metadata is missing"
assert package.group(1) == expected["applicationId"], "Application identity changed"
assert package.group(2) == str(expected["versionCode"]), "Unexpected APK version code"
assert package.group(3) == expected["versionName"], "Unexpected APK version name"
signature = (output / "signature.txt").read_text()
certificate = re.search(r"^Signer #1 certificate SHA-256 digest: ([0-9a-fA-F]+)$", signature, re.MULTILINE)
assert certificate, "APK signing certificate is missing"
assert certificate.group(1).lower() == expected["certificateSha256"], "Signing certificate changed"
assert "Verified using v2 scheme (APK Signature Scheme v2): true" in signature, "APK v2 signature is missing"
report = {"result": "PASS", **expected, "htmlSha256": actual,
          "apkSha256": hashlib.sha256(apk.read_bytes()).hexdigest(), "bytes": apk.stat().st_size,
          "logoSha256": icons["sourceSha256"], "verifiedIconResources": verified_icons, "iconMaskChecks": icons["maskChecks"]}
output.mkdir(parents=True, exist_ok=True)
(output / "apk-integrity.json").write_text(json.dumps(report, indent=2))
print(json.dumps(report))
