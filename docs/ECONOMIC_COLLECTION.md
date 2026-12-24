# Official economic observations

Use a directory outside any checkout. The collector authenticates with the existing Screeps MCP token in its local configuration and checks the account and active world branch. It reads official shard0 Memory and game time. One fixed read-only console expression per checkpoint supplies controller progress, terminal inventory and the live shadow policy. The Memory ledger provides both economy reports without issuing those console commands. The supplemental result carries its own game tick. If it fails, the ledger is still archived and the live-only fields are unavailable.

From an isolated checkout, start a bounded run with the installed MCP dependencies available.

```sh
data="$HOME/.local/state/stranger-enclave/observations/v0.2.120"
systemd-run --user --unit=enclave-economic-120 --property=Restart=on-failure --property=RestartSec=30 \
  /usr/bin/python3 "$PWD/tools/collect-economy.py" "$data" --account Stranger --ticks 4500
systemctl --user status enclave-economic-120
journalctl --user -u enclave-economic-120 -n 10
python3 tools/summarize-economy.py "$data" --from 79928577 --to 79933077
```

Use `systemctl --user stop enclave-economic-120` to stop. Reissue the start command against the same directory to resume. The database retains the original start and stop ticks even across restarts. The running v0.2.120 collection uses copies of the two collector files under the data directory’s `bin/`; that installation can be resumed using its own script path. A file lock prevents simultaneous writers. The SQLite archive, including its WAL while active, contains private colony data. Keep it local. A checkpoint is scheduled roughly every 100 actual game ticks, with limited time checks and retry backoff. Service availability after logout or reboot depends on the user’s service manager.

`economic.sqlite` contains cumulative checkpoints keyed by version and window endpoints, the completed previous window, and deduplicated point samples keyed by tick. `events` records failed reads and missing live-only data. Run the summary for any inclusive range. It subtracts cumulative checkpoints only within the same window, reports exactly covered intervals and lists unresolvable partial intervals or lost windows. It never prorates a partial interval. An initial snapshot can recover history before collection began. Point stocks, controller progress and the CPU bucket are gauges. Source deliveries less remote body and reservation costs are net remote energy. Regional surplus includes operating costs and boundary flows. Source lifetime deliveries versus accepted workforce spending show observed repayment, but do not identify its exact tick between polls. Raw remote extraction, local replacement-only body costs and missing live data remain unavailable. Run `python3 tests/test_economic_archive.py` to exercise duplicates, restart, rotation, gaps and partial ranges offline.

The deadline uses official game time. A stalled ledger is sampled at the normal interval. At the deadline the collector attempts a final read, records completion and includes any uncovered tail in the default summary. The archive still distinguishes actual receipts from unavailable ticks.
