#!/usr/bin/env python3
import fcntl
import json
import os
import pty
import re
import select
import shutil
import signal
import struct
import subprocess
import sys
import tempfile
import termios
import time
import urllib.request
from pathlib import Path

package = Path(sys.argv[1]).resolve()
version = sys.argv[2]
cli = package / "devver"
tools = package / "servers" / version
runtime_path = "/usr/bin:/bin"
if shutil.which("node", path=runtime_path) or shutil.which("bun", path=runtime_path):
    raise RuntimeError("Standalone verification requires a Node/Bun-free PATH")


def run(args, cwd, env):
    result = subprocess.run(args, cwd=cwd, env=env, capture_output=True, timeout=120)
    output = result.stdout.decode() + result.stderr.decode()
    if result.returncode != 0:
        raise RuntimeError(f"{args} failed: {output}")
    return output


def stop(process):
    if process.poll() is None:
        os.killpg(process.pid, signal.SIGTERM)
        try:
            process.wait(timeout=15)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait()


def verify_tui(cwd, env):
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 110, 0, 0))
    child = subprocess.Popen(
        [cli, "tui"], cwd=cwd, env=env, stdin=slave, stdout=slave,
        stderr=slave, start_new_session=True,
    )
    os.close(slave)
    output = bytearray()
    try:
        deadline = time.monotonic() + 30
        while b"quit" not in output:
            if time.monotonic() > deadline or child.poll() is not None:
                raise RuntimeError(f"TUI did not render: {output.decode(errors='replace')}")
            if select.select([master], [], [], 0.1)[0]:
                output.extend(os.read(master, 65536))
        os.write(master, b"q")
        deadline = time.monotonic() + 10
        while child.poll() is None:
            if time.monotonic() > deadline:
                raise RuntimeError("TUI did not exit after q")
            if select.select([master], [], [], 0.1)[0]:
                try:
                    output.extend(os.read(master, 65536))
                except OSError:
                    break
        if child.wait(timeout=5) != 0:
            raise RuntimeError(f"TUI failed: {output.decode(errors='replace')}")
        print("PASS native OpenTUI rendered and exited with q")
    finally:
        stop(child)
        os.close(master)


with tempfile.TemporaryDirectory(prefix="devver-standalone-smoke-") as temporary:
    root = Path(temporary).resolve()
    site = root / "site"
    site.mkdir()
    env = {
        "HOME": temporary, "PATH": runtime_path, "TERM": "xterm-256color",
        "DEVVER_REDUCED_MOTION": "1",
        **{f"XDG_{kind}_HOME": str(root / kind.lower()) for kind in ["DATA", "CONFIG", "CACHE", "STATE"]},
    }
    output = run([cli, "--version"], root, env)
    if f"devver v{version}" not in output:
        raise RuntimeError(f"Wrong CLI version: {output}")
    if "devver <subcommand> [flags]" not in run([cli, "--help"], root, env):
        raise RuntimeError("CLI help is missing")
    for tool in ["pitchfork", "ferron", "aube", "fnox"]:
        print(run([tools / tool, "--version"], root, env).strip())
    print("PASS CLI version/help and all bundled tools without Node or Bun")
    with tempfile.TemporaryFile() as log:
        server = subprocess.Popen(
            [tools / "devver-server", "cross-smoke", "0"], cwd=root, env=env,
            stdout=log, stderr=log, start_new_session=True,
        )
        try:
            deadline = time.monotonic() + 30
            while True:
                log.seek(0)
                output = log.read().decode()
                control = re.search(r"http://127\.0\.0\.1:\d+/api/v1", output)
                if control:
                    break
                if server.poll() is not None or time.monotonic() > deadline:
                    raise RuntimeError(f"Packaged server did not start: {output}")
                time.sleep(0.1)
            url = control.group()
            with urllib.request.urlopen(f"{url}/identity", timeout=5) as response:
                if json.load(response)["name"] != "cross-smoke":
                    raise RuntimeError("Wrong server identity")
            run([cli, "attach", url], root, env)
            (site / "index.html").write_text("<h1>cross-compiled deployment</h1>")
            (site / ".devver.yaml").write_text("static:\n  directory: .\n")
            run(["git", "init", "-q", "-b", "main"], site, env)
            run(["git", "add", "index.html", ".devver.yaml"], site, env)
            run(["git", "-c", "user.name=Smoke", "-c", "user.email=smoke@example.invalid", "commit", "-qm", "Cross-compiled deployment"], site, env)
            deployed = run([cli, "deploy"], site, env)
            app = re.search(r"App URL: (http://[^\s]+)", deployed)
            if app is None:
                raise RuntimeError(f"Deployment URL missing: {deployed}")
            html = run(["curl", "--fail", "--silent", "--noproxy", "*", app.group(1)], root, env)
            if html != "<h1>cross-compiled deployment</h1>":
                raise RuntimeError(f"Wrong deployment response: {html}")
            print("PASS packaged server identity and static deployment through Pitchfork/Ferron")
            verify_tui(site, env)
        except Exception:
            log.seek(0)
            print(log.read().decode(), file=sys.stderr)
            raise
        finally:
            stop(server)
