-- Keeps the server's Pokémon list in step with the game's (src/data/pokemon.ts): all 88 Gen 7 Pokémon (#722-809).
-- No Alola name trips the name filter, so no allow entry is needed. Social drafts deal from this list, so apply it
-- after the client with these Pokémon is live. Safe to run again.
insert into public.pokejam_mons(dex, pos) values
  (722,'SG'), (723,'SF'), (724,'SG'), (725,'PG'), (726,'SG'), (727,'C'), (728,'SG'), (729,'SG'), (730,'SG'), (731,'PG'),
  (732,'PG'), (733,'PF'), (734,'SG'), (735,'SF'), (736,'SG'), (737,'SF'), (738,'SF'), (739,'SG'), (740,'PF'), (741,'PG'),
  (742,'PG'), (743,'PG'), (744,'PG'), (745,'SG'), (746,'PG'), (747,'SG'), (748,'SF'), (749,'PF'), (750,'C'), (751,'SF'),
  (752,'C'), (753,'SG'), (754,'PF'), (755,'SF'), (756,'SF'), (757,'PG'), (758,'SG'), (759,'SG'), (760,'C'), (761,'SF'),
  (762,'SG'), (763,'PF'), (764,'PG'), (765,'C'), (766,'C'), (767,'PG'), (768,'C'), (769,'SF'), (770,'C'), (771,'SF'),
  (772,'C'), (773,'C'), (774,'PG'), (775,'SG'), (776,'C'), (777,'PG'), (778,'PG'), (779,'SG'), (780,'C'), (781,'C'),
  (782,'SG'), (783,'SF'), (784,'C'), (785,'SF'), (786,'SG'), (787,'PF'), (788,'SF'), (789,'PG'), (790,'C'), (791,'C'),
  (792,'C'), (793,'PG'), (794,'C'), (795,'SG'), (796,'C'), (797,'C'), (798,'SF'), (799,'C'), (800,'C'), (801,'SF'),
  (802,'PG'), (803,'PG'), (804,'C'), (805,'C'), (806,'SG'), (807,'SG'), (808,'SG'), (809,'C')
on conflict (dex) do update set pos = excluded.pos;
