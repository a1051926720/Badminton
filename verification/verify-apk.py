import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parent.parent
apk = root / "app/build/outputs/apk/release/app-release.apk"
expected = (root / "verification/html.sha256").read_text().split()[0]
with ZipFile(apk) as archive:
    actual = hashlib.sha256(archive.read("assets/index.html")).hexdigest()
    assert actual == expected, "Bundled HTML differs from the original v2.0 file"
    assert "classes.dex" in archive.namelist(), "APK must contain executable Android code"
report = {"result": "PASS", "version": "2.0", "htmlSha256": actual, "apkSha256": hashlib.sha256(apk.read_bytes()).hexdigest(), "bytes": apk.stat().st_size}
(root / "verification/output").mkdir(parents=True, exist_ok=True)
(root / "verification/output/apk-integrity.json").write_text(json.dumps(report, indent=2))
print(json.dumps(report))
