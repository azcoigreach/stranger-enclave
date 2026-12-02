# Claim funding and rejection

Runtime `5a440e9` passed the full deterministic gate. At 50,000 reserve floor the sponsor requires 19,800 additional energy and 186 spawn ticks. The estimate includes a 650-energy claimer, two waves of two pioneers and one transporter, 15,000 energy for the spawn site, and 550 for initial local replacement. Fixtures exercise absent storage, a one-energy shortfall, exact funding, competing sponsors, impassable entry, sponsor attack, lost route, Memory serialization and engine capacity refusal. The mission preserves just one energy reservation and one claim slot.

## Ticking-server rejection

A separate GCL 2 world had one owned sponsor, two neutral targets, and an extra seeded claimer representing a competing same-account claim. The scenario wrapper issued that creep's actual claim intent immediately before the production loop on tick 86. The engine accepted the competing intent. The mission claimer reached its own controller on the same tick and received `ERR_GCL_NOT_ENOUGH`. The bot released its 19,150 remaining energy commitment and retained the GCL/ownership retry condition across subsequent ticks. There was no duplicate mission. The normal two-to-three-room progression used a separate GCL 3 seed.

This race was induced in a disposable launcher world with the stock engine. Ordinary gameplay does not receive a second claim intent from the wrapper.
