"""A scout has just crossed from the owned room into a neutral neighbor."""
obj('controller', 13, 27, remote, level=0)
obj('source', 12, 25, remote, energy=1500, energyCapacity=1500)
creep('survey', 'scout', ['move'], 0, 25, remote)
