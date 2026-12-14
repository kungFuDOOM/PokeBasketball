-- Records a one-row fix to the server's Pokémon list: Braviary (#628) is PF in the game (src/data/pokemon.ts) and
-- was listed as PF in 20261102_pokejam_mons_sync.sql, but its row was missing from the live pokejam_mons after the
-- Unova migration (20261224 skipped #628 because it was expected to exist already). Safe to run again.
insert into public.pokejam_mons(dex, pos) values (628, 'PF')
on conflict (dex) do update set pos = excluded.pos;
