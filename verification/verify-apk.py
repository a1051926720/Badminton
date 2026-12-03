import hashlib
import json
from pathlib import Path
import re
from zipfile import ZipFile

root = Path(__file__).resolve().parent.parent
apk = root / "app/build/outputs/apk/release/app-release.apk"
output = root / "verification/output"
expected = json.loads((root / "verification/release.json").read_text())
expected_html = (root / "verification/html.sha256").read_text().split()[0]
icons = json.loads((root / "verification/icon-resources.json").read_text(encoding="utf-8"))
verified_icons = []
with ZipFile(apk) as archive:
    actual = hashlib.sha256(archive.read("assets/index.html")).hexdigest()
    assert actual == expected_html, "Bundled HTML differs from the original v2.7 file"
    assert "classes.dex" in archive.namelist(), "APK must contain executable Android code"
    for source_path, resource in icons["resources"].items():
        source = Path(source_path)
        directory = source.parent.name
        pattern = re.compile(r"^res/" + re.escape(directory) + r"(?:-v\d+)?/" + re.escape(source.name) + r"$")
        entries = [entry for entry in archive.namelist() if pattern.match(entry)]
        assert len(entries) == 1, f"Icon resource missing or ambiguous: {source_path}"
        assert hashlib.sha256(archive.read(entries[0])).hexdigest() == resource["sha256"], f"Icon differs: {source_path}"
        verified_icons.append(entries[0])
    assert "res/mipmap-anydpi-v26/ic_launcher.xml" in archive.namelist(), "Adaptive icon missing"
    assert "res/mipmap-anydpi-v26/ic_launcher_round.xml" in archive.namelist(), "Adaptive round icon missing"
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
