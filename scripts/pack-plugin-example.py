"""Rebuild public/kits/solen-plugin-example.zip from the two local upstream checkouts."""
import io
import subprocess
import sys
import zipfile
from pathlib import Path

SITE = Path(__file__).resolve().parents[1]
SDK_TAG = "v0.6.1"
EXAMPLE_REV = "a761ed525c1a0af9b828a529ec842201c652532d"


def source(repo, rev, path):
    return subprocess.check_output(["git", "-C", repo, "show", f"{rev}:{path}"])


def main():
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python3 scripts/pack-plugin-example.py <solen-repo> <plugins-repo>")
    app, plugins = sys.argv[1:]
    paths = {
        "solen_plugin.py": source(app, SDK_TAG, "crates/plugin/src/solen_plugin.py"),
        "LICENSE-sdk": source(app, SDK_TAG, "LICENSE"),
        "LICENSE-example": source(plugins, EXAMPLE_REV, "LICENSE"),
        "run_example.py": (SITE / "src/data/plugin-example/run_example.py").read_bytes(),
        "SOURCES.txt": (f"https://github.com/solen-app/solen/tree/{SDK_TAG}/crates/plugin/src\n"
                        f"https://github.com/solen-app/plugins/tree/{EXAMPLE_REV}/plugins/example\n"
                        "https://solenapp.org/plugins/develop\n").encode(),
    }
    for name in ("main.py", "plugin.json", "claims.tests.json", "README.md"):
        paths[f"example/{name}"] = source(plugins, EXAMPLE_REV, f"plugins/example/{name}")
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as bundle:
        for name, content in sorted(paths.items()):
            info = zipfile.ZipInfo(name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            bundle.writestr(info, content, compress_type=zipfile.ZIP_DEFLATED)
    (SITE / "public/kits/solen-plugin-example.zip").write_bytes(archive.getvalue())


if __name__ == "__main__":
    main()
