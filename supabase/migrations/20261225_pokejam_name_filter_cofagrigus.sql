-- Allows the Pokémon name Cofagrigus (#563), which contains the blocked term "fag". Mirrors `allowAdded` in
-- src/multiplayer/ranked/nameFilterData.json (the 20261114 seed is generated from `allow` only and is already applied).
-- Narrowest rule the filter supports: an allow word is removed from the (normalised) name before the severe check, so only the
-- exact word "cofagrigus" is exempt, wherever it sits in a name. Anything else still counts: "fag", "faggot", "xfagx" and
-- "cofagrigusfag" stay blocked. Case, look-alikes ("c0fagrigu5") and repeats get the same normalisation as every other name.
-- Safe to run again.
insert into public.pokejam_name_blocklist(kind, term) values ('allow', public.pokejam_name_collapse('cofagrigus'))
  on conflict do nothing;
