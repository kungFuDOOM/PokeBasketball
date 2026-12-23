-- Keeps the server's Pokémon list in step with the game's (src/data/pokemon.ts): all 72 Gen 6 Pokémon (#650-721).
-- Tyrantrum (#697) is already in 20261101 and is listed again so the range is whole. No Kalos name trips the name filter,
-- so no allow entry is needed. Social drafts deal from this list, so apply it after the client with these Pokémon is live.
-- Safe to run again.
insert into public.pokejam_mons(dex, pos) values
  (650,'SG'), (651,'SF'), (652,'C'), (653,'PG'), (654,'SG'), (655,'SG'), (656,'PG'), (657,'PG'), (658,'SG'), (659,'PG'),
  (660,'SF'), (661,'PG'), (662,'SG'), (663,'SF'), (664,'SG'), (665,'SF'), (666,'SG'), (667,'PG'), (668,'SG'), (669,'PG'),
  (670,'PG'), (671,'PG'), (672,'SG'), (673,'PF'), (674,'SG'), (675,'C'), (676,'SF'), (677,'PG'), (678,'PG'), (679,'SF'),
  (680,'PF'), (681,'PF'), (682,'SF'), (683,'PF'), (684,'SG'), (685,'SF'), (686,'SG'), (687,'PF'), (688,'PG'), (689,'C'),
  (690,'SF'), (691,'C'), (692,'SG'), (693,'SF'), (694,'PG'), (695,'PG'), (696,'SF'), (697,'C'), (698,'PF'), (699,'C'),
  (700,'SF'), (701,'SG'), (702,'PG'), (703,'PG'), (704,'PG'), (705,'SG'), (706,'C'), (707,'PG'), (708,'SG'), (709,'PF'),
  (710,'SG'), (711,'SF'), (712,'PF'), (713,'C'), (714,'PG'), (715,'SG'), (716,'C'), (717,'C'), (718,'C'), (719,'SF'),
  (720,'SG'), (721,'C')
on conflict (dex) do update set pos = excluded.pos;
