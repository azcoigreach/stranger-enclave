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
parser.add_argument("--bot-root", type=Path, help="Use this checkout's seeder and game modules")
parser.add_argument("--tcp-storage", action="store_true", help="Use a third loopback port instead of storage.sock")
parser.add_argument("--observer-timeout", type=int, help="Wall-clock seconds allowed for a slow private replay")
args = parser.parse_args()
if args.observer_timeout is not None and args.observer_timeout <= 0:
    parser.error("observer timeout must be positive")
if not 1 <= args.port <= 65535 - (2 if args.tcp_storage else 1):
    parser.error("port range exceeds available ports")
server = args.server.resolve()
work = args.directory.resolve()
tools = Path(__file__).resolve().parent
seed_tools = args.bot_root.resolve() / "tools" if args.bot_root else tools
fixture = tools.parent / "tests/fixtures" / args.fixture
subprocess.run([sys.executable, seed_tools / "seed-private-world.py", server, fixture,
                work, args.variant], check=True)
modules = server / "package/node_modules"
node = server / "resources/node"
launcher = modules / "@screeps/launcher"
command = [node, launcher / "bin/screeps.js", "start", "--port", str(args.port),
           "--cli_port", str(args.port + 1), "--host", "127.0.0.1", "--cli_host", "127.0.0.1",
           "--db", "db.json", "--assetdir", launcher / "init_dist/assets", "--modfile",
           work / "mods.json", "--runner_threads", "1", "--processors_cnt", "1", "--logdir", "logs"]
env = os.environ.copy()
storage = str(work / "storage.sock")
if args.tcp_storage:
    storage = str(args.port + 2)
    env['STORAGE_HOST'] = '127.0.0.1'
    (work / ".screepsrc").write_text(f"storage_port = {storage}\n")


def storage_ready():
    if not args.tcp_storage:
        return (work / "storage.sock").is_socket()
    # Wait for this launcher's own listen message. A busy port could otherwise
    # connect the watcher to an unrelated world.
    status = work / "logs/storage.log"
    return status.exists() and f"Storage listening on {storage}" in status.read_text().splitlines()


with (work / "launcher.log").open("w") as log:
    engine = subprocess.Popen(command, cwd=work, env=env, start_new_session=True, stdout=log, stderr=log)
    watcher = None
    try:
        deadline = time.monotonic() + 45
        while not storage_ready():
            if engine.poll() is not None or time.monotonic() > deadline:
                raise RuntimeError("Storage startup failed; see launcher.log")
            time.sleep(0.05)
        env["STORAGE_PORT"] = storage
        watcher = subprocess.Popen([node, tools / "watch-private-world.cjs", modules,
                                    args.variant, str(args.ticks)], cwd=work, env=env)
        if watcher.wait(timeout=args.observer_timeout or max(90, args.ticks)) != 0:
            raise RuntimeError("Scenario observer failed")
    finally:
        if watcher and watcher.poll() is None:
            watcher.terminate()
            watcher.wait()
        if engine.poll() is None:
            os.killpg(engine.pid, signal.SIGTERM)
            engine.wait()
