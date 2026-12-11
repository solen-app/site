"""Send one handshake and one offline resolve request to the official example."""
import json
import subprocess
import sys
from pathlib import Path


def request(process, message):
    process.stdin.write(json.dumps(message) + "\n")
    process.stdin.flush()
    for line in process.stdout:
        frame = json.loads(line)
        if frame["id"] != message["id"]:
            raise ValueError(f"Unexpected response ID: {frame}")
        if "error" in frame:
            raise RuntimeError(frame["error"])
        if "ok" in frame:
            return frame["ok"]
    raise RuntimeError(f"Plugin exited before a final response (exit {process.wait()})")


def main():
    directory = Path(__file__).resolve().parent
    command = [sys.executable, "-I", "-X", "utf8", "solen_plugin.py", "--boot", "example", "main.py"]
    with subprocess.Popen(command, cwd=directory, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          text=True, encoding="utf-8") as process:
        try:
            hello = request(process, {"id": 0, "op": "hello", "protocol": 1,
                                      "runtimes": {"python": sys.executable}, "data_dir": ".",
                                      "cache_dir": ".", "settings": {}})
            print(f"hello    {hello['id']} {hello['version']}", flush=True)
            resolved = request(process, {"id": 1, "op": "resolve", "url": "https://example.test/v/100",
                                         "proxy": "", "cookies": [], "site": "example.test", "expected_id": None})
            media = resolved["media"]
            fmt = media["formats"][0]
            print(f"resolve  {media['id']}  {fmt['id']}  {fmt['width']}x{fmt['height']}  {fmt['protocol']}", flush=True)
        finally:
            process.stdin.close()
        if code := process.wait():
            raise SystemExit(code)


if __name__ == "__main__":
    main()
