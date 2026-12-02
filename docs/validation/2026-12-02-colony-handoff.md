# Claim through local replacement

## Ticking-server results

The stock private-server launcher world ran with separate storage, backend, runner and room processors. The initial sponsor had GCL 3, RCL 5, 350,000 stored energy, one spawn, ten extensions, a ready tower, a seeded local workforce and scout vision in the two neighboring candidates. Both child rooms started unowned and without spawns. All construction, harvesting, transfers, subsequent spawns and controller progress used the ordinary engine. A scenario wrapper observed the bot after each tick. Coordinates here identify fixture rooms.

| Observed event | Room two, W3N2 | Room three, W2N3 |
| --- | ---: | ---: |
| Sponsor funded mission | 7 | 4300 |
| Claimer spawn accepted | 9 | 4300 |
| Claim intent / first observed ownership | 65 / 66 | 4332 / 4333 |
| First working spawn | 2219 | 7966 |
| Locally funded replacement miner started / completed | 4290 / 4299 | 10008 / 10014 |
| Verified local hauler energy available / replacement body cost | 257 / 250 | 150 / 150 |
| Local miner harvest recorded since first spawn | 20,350 | 19,956 |
| Imported energy delivered to support | 1,500 | 5,175 |
| Controller downgrade ticks remaining at handoff | 10,000 | 10,000 |
| Sponsor energy at handoff / critical floor | 312,395 / 50,000 | 265,847 / 50,000 |

The child ledger counts resolved transfers from local haulers into the spawn network and deducts local spawn costs. A supply carrier hands imported cargo to a pioneer or bootstrap worker before converting to local hauling. Each replacement was observed alive after its spawn finished. Both children subsequently reported zero estimated continuing need for imports to cover worker replacement and observed upgrading. At tick 4300 the sponsor had five mining WORK and fourteen hauling CARRY. At 10000 those figures were five and nineteen.

Room two had 636 pure wall and 160 pure swamp tiles. Room three had 495 pure wall and 27 pure swamp tiles. Mixed terrain tiles are excluded from those counts. The measured survey path lengths were 29 and 32 respectively. The bot chose its own building sites.

## Interrupted supply and restart

The run began with runtime `14f6762`. At tick 4302 the scenario reloaded runtime `7c84964` during the second mission. Its claimer name, reserved funding and target survived. At 5806 the scenario shortened a pioneer's lifetime to one tick and inserted a hostile with a 25-tick remaining lifetime in room three. Construction reached 10,788 progress and paused. At 7300 the bot still reported blocked supply, zero support crews and 13,450 energy reserved. At 7330 it spawned a replacement pioneer following the threat cooldown. Three support creeps were present or spawning by the 7400 sample. The original site resumed and completed at 7966. The handoff released the outstanding provision.

The sponsor advanced from one owned room to two at 66, then to three at 4333. At 4300 it had one eligible target, at 5800 three rooms were owned and three targets ranked eligible, and at 10000 three were owned with six targets ranked eligible. GCL remained 3. At the later census (10614), the 81-room inventory contained three owned rooms, four eligible, 73 awaiting survey, and one resource room. No fourth mission was admitted.

## Other runs and deterministic gates

- An uninterrupted run at `5f1546a` reached the two handoffs at 3701 and 7276. Room two paid 250 from 270 local energy, and room three paid 250 from 272. The sponsor retained 318,073 and 291,568 respectively.
- A smaller initial reserve produced one handoff at 7386, then deferred the next mission. Room two paid 150 from 150, kept 10,000 controller ticks, and left 54,620 in sponsor storage.
- Full validation at `7c84964` passed 263 tests, strict checking and independent-process deterministic replay. Regression cases cover site reuse, loss, blocked support, saved state, additional wave affordability, imported-cargo exclusion, successful local replacement and exhausted GCL. The separate funding report records an actual same-tick GCL rejection.
- The launcher databases and generated logs stayed outside tracked source. Both synthetic survey vision and starting resources were supplied. These numbers describe the seeded worlds.
