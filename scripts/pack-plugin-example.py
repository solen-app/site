"""Rebuild public/kits/solen-plugin-example.zip from the two local upstream checkouts."""
import argparse
import io
import subprocess
import zipfile
from pathlib import Path

SITE = Path(__file__).resolve().parents[1]
DEFAULT_SDK_REV = "v0.6.1"
DEFAULT_EXAMPLE_REV = "a761ed525c1a0af9b828a529ec842201c652532d"


def source(repo, rev, path):
    return subprocess.check_output(["git", "-C", repo, "show", f"{rev}:{path}"])


def main():
    parser = argparse.ArgumentParser(
        description="Rebuild public/kits/solen-plugin-example.zip from clean git revisions.",
    )
    parser.add_argument("solen_repo", help="Path to local solen-app/solen checkout")
    parser.add_argument("plugins_repo", help="Path to local solen-app/plugins checkout")
    parser.add_argument("--sdk-rev", default=DEFAULT_SDK_REV, help="Git ref in solen-app/solen for solen_plugin.py")
    parser.add_argument("--example-rev", default=DEFAULT_EXAMPLE_REV, help="Git ref in solen-app/plugins for plugins/example")
    args = parser.parse_args()

    sdk_rev = args.sdk_rev
    example_rev = args.example_rev
    paths = {
        "solen_plugin.py": source(args.solen_repo, sdk_rev, "crates/plugin/src/solen_plugin.py"),
        "LICENSE-sdk": source(args.solen_repo, sdk_rev, "LICENSE"),
        "LICENSE-example": source(args.plugins_repo, example_rev, "LICENSE"),
        "run_example.py": (SITE / "src/data/plugin-example/run_example.py").read_bytes(),
        "SOURCES.txt": (f"https://github.com/solen-app/solen/tree/{sdk_rev}/crates/plugin/src\n"
                        f"https://github.com/solen-app/plugins/tree/{example_rev}/plugins/example\n"
                        "https://solenapp.org/plugins/develop\n").encode(),
    }
    for name in ("main.py", "plugin.json", "claims.tests.json", "README.md"):
        paths[f"example/{name}"] = source(args.plugins_repo, example_rev, f"plugins/example/{name}")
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
