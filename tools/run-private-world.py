"""Run a newly seeded launcher world and stop its process group after the requested tick."""
import argparse
import os
from pathlib import Path
import signal
import subprocess
import sys
import time

parser = argparse.ArgumentParser()
parser.add_argument("server", type=Path)
parser.add_argument("fixture", help="Python seed under tests/fixtures")
parser.add_argument("directory", type=Path, help="New disposable directory")
parser.add_argument("variant")
parser.add_argument("port", type=int, help="First of two unused loopback ports")
parser.add_argument("ticks", type=int)
args = parser.parse_args()
server = args.server.resolve()
work = args.directory.resolve()
tools = Path(__file__).resolve().parent
subprocess.run([sys.executable, tools / "seed-private-world.py", server, args.fixture,
                work, args.variant], check=True)
modules = server / "package/node_modules"
node = server / "resources/node"
launcher = modules / "@screeps/launcher"
command = [node, launcher / "bin/screeps.js", "start", "--port", str(args.port),
           "--cli_port", str(args.port + 1), "--host", "127.0.0.1", "--cli_host", "127.0.0.1",
           "--db", "db.json", "--assetdir", launcher / "init_dist/assets", "--modfile",
           work / "mods.json", "--runner_threads", "1", "--processors_cnt", "1", "--logdir", "logs"]
with (work / "launcher.log").open("w") as log:
    engine = subprocess.Popen(command, cwd=work, start_new_session=True, stdout=log, stderr=log)
    watcher = None
    try:
        deadline = time.monotonic() + 45
        while not (work / "storage.sock").is_socket():
            if engine.poll() is not None or time.monotonic() > deadline:
                raise RuntimeError("Storage startup failed; see launcher.log")
            time.sleep(0.05)
        env = dict(os.environ, STORAGE_PORT=str(work / "storage.sock"))
        watcher = subprocess.Popen([node, tools / "watch-private-world.cjs", modules,
                                    args.variant, str(args.ticks)], cwd=work, env=env)
        if watcher.wait(timeout=max(90, args.ticks)) != 0:
            raise RuntimeError("Scenario observer failed")
    finally:
        if watcher and watcher.poll() is None:
            watcher.terminate()
            watcher.wait()
        if engine.poll() is None:
            os.killpg(engine.pid, signal.SIGTERM)
            engine.wait()
