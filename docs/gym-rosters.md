# Gym rosters (themed pass)

These are the fixed franchise rosters (`src/franchise/gymRosters.ts`), captured from the drafter.

Unova's rosters are hand-set: every member matches its gym's type and nearly all are Gen 5 (Gyarados, Ice and Dragon use other gens where Unova lacks the type), rated with gym-only Gen 5 cards in `gymRatings.ts`; the Elite line shows its fielded 96-98 cards and lineup bonus (`difficulty.ts`).

Kalos's rosters are hand-set the same way: every member matches its gym's type, with Gen 6 where Kalos has the type and older on-type Pokémon where it is thin (only three Kalos Bug types, for one). Gym-only ratings are on Gen 6 cards only. Fighting has no point guard, so Korrina's five gets no lineup bonus.

Alola's rosters are hand-set the same way: every member matches its gym's type, with Gen 7 where Alola has the type and older on-type Pokémon where it is thin (Dark and Ground, for one). Gym-only ratings are on Gen 7 cards only. Ground has no point guard at 77, so Hapu starts Dugtrio.

Held: the 91 test team (Alakazam, Lucario, Charizard, Garchomp, Snorlax; card 91, game 91).
Each line is starting five, then bench in brackets, then card OVR + boost = game strength. ★ is the gym star. † is off-type.

## Kanto
Gym 1 Brock (Rock): Dugtrio 76 PG, Aerodactyl 81 SG, Gengar† 83 SF, ★Rhydon 79 PF, Onix 74 C [Golem 77 PF, Venomoth† 76 SG, Fearow† 72 SF, Dragonair† 69 PF, Staryu† 66 PG] 81+10=91 · 4 on-type
Gym 2 Misty (Water): Rapidash† 83 PG, Poliwhirl 76 SG, Kabutops 85 SF, ★Blastoise 88 PF, Dewgong 79 C [Weezing† 78 C, Magmar† 76 SF, Mr. Mime† 73 PF, Voltorb† 66 PG, Weepinbell† 65 SG] 84+8=92 · 4 on-type
Gym 3 Lt. Surge (Electric): Pikachu 80 PG, Magneton 83 SG, ★Zapdos 91 SF, Poliwrath† 81 PF, Cloyster† 83 C [Hitmonchan† 78 SG, Persian† 76 PG, Tentacruel† 75 SF, Clefable† 70 PF, Tangela† 69 SF] 86+7=93 · 3 on-type
Gym 4 Erika (Grass): Electrode† 84 PG, Ivysaur 78 SG, Victreebel 84 SF, Pinsir† 83 PF, ★Venusaur 88 C [Hitmonlee† 78 SF, Butterfree† 76 SG, Slowbro† 73 PF, Machoke† 69 PF, Eevee† 67 PG] 85+10=95 · 3 on-type
Gym 5 Koga (Poison): Jolteon† 87 PG, Haunter 82 SG, ★Articuno† 89 SF, Nidoqueen 83 PF, Muk 82 C [Ponyta† 78 SG, Arbok 76 SF, Sandslash† 73 PF, Seaking† 70 PF, Abra† 69 PG] 87+10=97 · 3 on-type
Gym 6 Sabrina (Psychic): ★Mew 93 PG, Kadabra 77 SG, Vaporeon† 89 SF, Hypno 87 PF, Gyarados† 87 C [Kingler† 78 PF, Charmeleon† 76 SG, Pidgeot† 75 SF, Seadra† 71 SF, Raticate† 69 PG] 89+10=99 · 3 on-type
Gym 7 Blaine (Fire): Ninetales 85 PG, Golduck† 88 SG, ★Moltres 90 SF, Flareon 82 PF, Lapras† 88 C [Electabuzz† 79 PG, Tauros† 77 SF, Vileplume† 74 PF, Beedrill† 65 SG, Metapod† 51 C] 89+11=100 · 3 on-type
Gym 8 Giovanni (Ground): Raichu† 89 PG, Marowak 89 SG, ★Mewtwo† 96 SF, Nidoking 89 PF, Exeggutor† 88 C [Kangaskhan† 81 PF, Dodrio† 77 SF, Wartortle† 74 PG, Gastly† 66 SG, Kakuna† 53 C] 92+9=101 · 2 on-type
Elite The Elite Four (Ice/Fighting/Ghost/Dragon): Starmie† 92 PG, Primeape 89 SG, Arcanine† 92 SF, Machamp 91 PF, ★Dragonite 92 C [Scyther† 83 SG, Jynx 78 PG, Omastar† 76 PF, Golbat† 72 SF, Lickitung† 64 C] 93+12=105 · 3 on-type

## Johto
Gym 1 Falkner (Flying): ★Crobat 87 PG, Aerodactyl 81 SG, Typhlosion† 85 SF, Nidoking† 89 PF, Gyarados 87 C [Victreebel† 84 SF, Jynx† 78 PG, Miltank† 77 PF, Charmeleon† 76 SG, Mantine 72 C] 88+4=92 · 3 on-type
Gym 2 Bugsy (Bug): Rapidash† 83 PG, Scyther 83 SG, ★Scizor 86 SF, Pinsir 83 PF, Forretress 80 C [Kabutops† 85 SF, Pikachu† 80 PG, Rhydon† 79 PF, Butterfree 76 SG, Slowking† 74 C] 85+8=93 · 4 on-type
Gym 3 Whitney (Normal): Persian 76 PG, Marowak† 89 SG, Dodrio 77 SF, Ursaring 84 PF, ★Snorlax 89 C [Houndoom† 84 SG, Kangaskhan 81 PF, Weezing† 78 C, Magmar† 76 SF, Ledian† 68 PG] 85+10=95 · 4 on-type
Gym 4 Morty (Ghost): Electrode† 84 PG, Haunter 82 SG, ★Gengar 83 SF, Entei† 88 PF, Exeggutor† 88 C [Ampharos† 83 PF, Umbreon† 78 SF, Hitmonchan† 78 SG, Blissey† 75 C, Misdreavus 71 PG] 87+9=96 · 2 on-type
Gym 5 Chuck (Fighting): Celebi† 82 PG, Primeape 89 SG, Hitmonlee 78 SF, ★Heracross 90 PF, Meganium† 87 C [Hypno† 87 PF, Muk† 82 C, Ponyta† 78 SG, Dugtrio† 76 PG, Tentacruel† 75 SF] 87+11=98 · 3 on-type
Gym 6 Jasmine (Steel): Ninetales† 85 PG, Magneton 83 SG, Feraligatr† 86 SF, Skarmory 85 PF, ★Steelix 87 C [Suicune† 88 C, Poliwrath† 81 PF, Ivysaur† 78 SG, Arbok† 76 SF, Wartortle† 74 PG] 87+13=100 · 3 on-type
Gym 7 Pryce (Ice): Jolteon† 87 PG, Raikou† 88 SG, Vaporeon† 89 SF, Machamp† 91 PF, ★Venusaur† 88 C [Lapras 88 C, Flareon† 82 PF, Tauros† 77 SF, Xatu† 76 SG, Sneasel 73 PG] 91+12=103 · 0 on-type
Gym 8 Clair (Dragon): Raichu† 89 PG, Kingdra 90 SG, Arcanine† 92 SF, Donphan† 91 PF, ★Dragonite 92 C [Golduck† 88 SG, Nidoqueen† 83 PF, Dewgong† 79 C, Jumpluff† 75 PG, Pidgeot† 75 SF] 93+11=104 · 2 on-type
Elite Champion Lance (Psychic/Poison/Fighting/Dark/Dragon): Starmie 92 PG, Espeon 92 SG, Ho-Oh† 94 SF, Lugia 95 PF, ★Tyranitar 89 C [Blastoise† 88 PF, Cloyster† 83 C, Electabuzz† 79 PG, Kadabra 77 SG, Stantler† 73 SF] 94+12=106 · 4 on-type

## Hoenn
Gym 1 Roxanne (Rock): Raichu† 89 PG, Aerodactyl 81 SG, Kabutops 85 SF, Donphan† 91 PF, ★Aggron 89 C [Gyarados† 87 C, Victreebel† 84 SF, Poliwrath† 81 PF, Ninjask† 80 PG, Butterfree† 76 SG] 89+5=94 · 3 on-type
Gym 2 Brawly (Fighting): Sceptile† 88 PG, Marowak† 89 SG, Hitmonlee 78 SF, Machamp 91 PF, ★Hariyama 83 C [Golduck† 88 SG, Skarmory† 85 PF, Cloyster† 83 C, Jynx† 78 PG, Arbok† 76 SF] 88+6=94 · 3 on-type
Gym 3 Wattson (Electric): ★Manectric 81 PG, Magneton 83 SG, Blaziken† 84 SF, Ampharos 83 PF, Regirock† 90 C [Lapras† 88 C, Rapidash† 83 PG, Haunter† 82 SG, Flareon† 82 PF, Umbreon† 78 SF] 86+9=95 · 3 on-type
Gym 4 Flannery (Fire): Ninetales 85 PG, Houndoom 84 SG, ★Charizard 91 SF, Groudon† 92 PF, Tyranitar† 89 C [Blastoise† 88 PF, Scizor† 86 SF, Wailord† 81 C, Ivysaur† 78 SG, Grovyle† 75 PG] 90+7=97 · 3 on-type
Gym 5 Norman (Normal): Gardevoir† 89 PG, Primeape† 89 SG, Tauros 77 SF, Ursaring 84 PF, ★Slaking 91 C [Venusaur† 88 C, Electrode† 84 PG, Pinsir† 83 PF, Sharpedo† 76 SF, Charmeleon† 76 SG] 88+11=99 · 3 on-type
Gym 6 Winona (Flying): Crobat 87 PG, Deoxys† 95 SG, Dodrio 77 SF, ★Salamence 87 PF, Dragonite 92 C [Nidoking† 89 PF, Steelix† 87 C, Scyther 83 SG, Electabuzz† 79 PG, Shiftry† 74 SF] 90+11=101 · 4 on-type
Gym 7 Tate & Liza (Psychic): Jirachi 89 PG, ★Espeon 92 SG, Arcanine† 92 SF, Hypno 87 PF, Exeggutor 88 C [Registeel† 86 C, Feraligatr† 86 SF, Nidoqueen† 83 PF, Pikachu† 80 PG, Kadabra 77 SG] 92+12=104 · 4 on-type
Gym 8 Juan (Water): ★Starmie 92 PG, Kingdra 90 SG, Vaporeon 89 SF, Milotic 90 PF, Kyogre 92 C [Swampert 87 PF, Meganium† 87 C, Gengar† 83 SF, Swellow† 79 PG, Hitmonchan† 78 SG] 93+12=105 · 5 on-type
Elite Champion Steven (Dark/Ghost/Ice/Dragon/Steel): Mawile 88 PG, Latios 93 SG, Latias 91 SF, Rayquaza 96 PF, ★Metagross 90 C [Heracross† 90 PF, Jolteon† 87 PG, Typhlosion† 85 SF, Muk† 82 C, Ponyta† 78 SG] 94+13=107 · 5 on-type

## Sinnoh
Gym 1 Roark (Rock): Gardevoir† 89 PG, Aerodactyl 81 SG, Kabutops 85 SF, Heracross† 90 PF, ★Rhyperior 85 C [Aggron 89 C, Crobat† 87 PG, Ursaring† 84 PF, Yanmega† 79 SF, Mesprit† 79 SG] 88+7=95 · 3 on-type
Gym 2 Gardenia (Grass): Sceptile 88 PG, Kingdra† 90 SG, Victreebel 84 SF, Donphan† 91 PF, ★Tangrowth 85 C [Tyranitar† 89 C, Jolteon† 87 PG, Skarmory† 85 PF, Houndoom† 84 SG, Umbreon† 78 SF] 90+5=95 · 3 on-type
Gym 3 Maylene (Fighting): Leafeon† 87 PG, ★Lucario 87 SG, Gallade 82 SF, Machamp 91 PF, Hariyama 83 C [Marowak† 89 SG, Swampert† 87 PF, Mamoswine† 82 C, Shaymin† 82 PG, Hitmonlee 78 SF] 88+8=96 · 4 on-type
Gym 4 Crasher Wake (Water): Manaphy 82 PG, ★Floatzel 80 SG, Vaporeon 89 SF, Milotic 90 PF, Lapras 88 C [Primeape† 89 SG, Empoleon 85 C, Typhlosion† 85 SF, Pinsir† 83 PF, Manectric† 81 PG] 88+10=98 · 5 on-type
Gym 5 Fantina (Ghost): ★Mismagius 81 PG, Haunter 82 SG, Gengar 83 SF, Giratina 94 PF, Slaking† 91 C [Nidoking† 89 PF, Heatran† 86 C, Electrode† 84 PG, Toxicroak† 80 SF, Glaceon† 76 SG] 88+12=100 · 4 on-type
Gym 6 Byron (Steel): Mawile 88 PG, Magneton 83 SG, Scizor 86 SF, Magnezone 91 PF, ★Steelix 87 C [Hippowdon† 87 C, Hypno† 87 PF, Ninetales† 85 PG, Magmortar† 81 SG, Honchkrow† 76 SF] 89+13=102 · 5 on-type
Gym 7 Candice (Ice): ★Weavile 86 PG, Espeon† 92 SG, Arcanine† 92 SF, Dialga† 95 PF, Regigigas† 93 C [Venusaur† 88 C, Infernape† 87 SG, Togekiss† 83 PG, Nidoqueen† 83 PF, Ambipom† 76 SF] 94+11=105 · 1 on-type
Gym 8 Volkner (Electric): Raichu 89 PG, Darkrai† 92 SG, Luxray 89 SF, ★Electivire 91 PF, Arceus† 97 C [Golduck† 88 SG, Torterra† 87 C, Salamence† 87 PF, Blaziken† 84 SF, Roserade† 80 PG] 94+12=106 · 3 on-type
Elite Champion Cynthia (Bug/Ground/Fire/Psychic/Dragon): Starmie 92 PG, Azelf 92 SG, Palkia 94 SF, ★Garchomp 89 PF, Dragonite 92 C [Metagross 90 C, Blastoise† 88 PF, Feraligatr† 86 SF, Rapidash 83 PG, Porygon-Z† 82 SG] 94+14=108 · 5 on-type

## Unova
Gym 1 Cilan · Chili · Cress (Grass/Fire/Water): Whimsicott 85 PG, Simisage 86 SG, Heatmor 83 SF, ★Emboar 86 PF, Serperior 85 C [Virizion 85 C, Darmanitan 80 PF, Samurott 79 PF, Simipour 79 SG, Simisear 79 SG] 87+9=96 · 5 on-type
Gym 2 Lenora (Normal): Meloetta 87 PG, Tranquill 78 SG, Watchog 80 SF, ★Braviary 88 PF, Bouffalant 83 C [Cinccino 81 PG, Unfezant 81 PF, Stoutland 80 PF, Sawsbuck 78 PF, Audino 67 PF] 85+11=96 · 5 on-type
Gym 3 Burgh (Bug): ★Accelgor 88 PG, Karrablast 85 SG, Genesect 88 SF, Escavalier 85 PF, Crustle 85 C [Volcarona 84 SF, Leavanny 84 SF, Scolipede 82 C, Durant 80 PG, Whirlipede 60 PF] 88+9=97 · 5 on-type
Gym 4 Elesa (Electric): Emolga 86 PG, ★Thundurus 90 SG, Zebstrika 88 SF, Eelektrik 84 PF, Eelektross 88 C [Galvantula 86 SG, Stunfisk 79 SF, Blitzle 60 SG, Joltik 58 PG, Tynamo 55 PG] 89+10=99 · 5 on-type
Gym 5 Clay (Ground): Drilbur 86 PG, Palpitoad 85 SG, ★Landorus 90 SF, Seismitoad 86 PF, Krookodile 89 C [Excadrill 86 SF, Golurk 85 C, Krokorok 76 SG, Sandile 57 SG, Golett 56 PF] 89+12=101 · 5 on-type
Gym 6 Skyla (Flying): Swoobat 86 PG, ★Tornadus 90 SG, Archeops 88 SF, Mandibuzz 87 PF, Gyarados 87 C [Sigilyph 85 SG, Swanna 80 SF, Archen 76 SG, Woobat 59 PG, Rufflet 58 SG] 90+13=103 · 5 on-type
Gym 7 Brycen (Ice): Cryogonal 90 PG, Vanillish 90 SG, Vanilluxe 92 SF, Beartic 85 C, ★Kyurem 93 C [Weavile 86 PG, Mamoswine 82 C, Glaceon 76 SG, Vanillite 56 SG, Cubchoo 55 SG] 90+16=106 · 5 on-type
Gym 8 Drayden (Dragon): Axew 88 SG, Kingdra 90 SG, ★Haxorus 93 SF, Garchomp 89 PF, Reshiram 94 C [Salamence 87 PF, Druddigon 82 C, Fraxure 70 PF, Zweilous 67 PF, Deino 54 SF] 91+16=107 · 5 on-type
Elite Champion Iris (Ghost/Fighting/Dark/Psychic/Dragon): Victini 86 PG, Keldeo 90 SG, ★Hydreigon 90 SF, Conkeldurr 86 PF, Zekrom 93 C [Mienshao 80 SF, Bisharp 78 PF, Chandelure 74 SF, Cofagrigus 74 C, Scrafty 73 PF] 91+15 (fielded as 96-98 cards, ovr 84) +10 lineup bonus=109 · 5 on-type

## Kalos
Gym 1 Viola (Bug): Accelgor 88 PG, ★Vivillon 85 SG, Scizor 86 SF, Pinsir 83 PF, Crustle 85 C [Volcarona 84 SF, Yanmega 79 SF, Masquerain 72 SG, Spewpa 62 SF, Scatterbug 62 SG] 87+10=97 · 5 on-type
Gym 2 Grant (Rock): Carbink 84 PG, Aerodactyl 81 SG, Diancie 84 SF, Amaura 83 PF, ★Tyrantrum 87 C [Tyranitar 89 C, Aurorus 83 C, Barbaracle 82 C, Tyrunt 68 SF, Binacle 66 PG] 86+11=97 · 5 on-type
Gym 3 Korrina (Fighting): Hawlucha 87 SG, ★Lucario 87 SG, Mienshao 80 SF, Machamp 91 PF, Pangoro 86 C [Heracross 90 PF, Infernape 87 SG, Sawk 76 PF, Throh 75 PF, Pancham 69 SG] 86+12=98 · 5 on-type
Gym 4 Ramos (Grass): Whimsicott 85 PG, Skiddo 87 SG, Gourgeist 88 SF, Gogoat 90 PF, ★Chesnaught 91 C [Trevenant 87 PF, Quilladin 78 SF, Chespin 66 SG, Phantump 66 SG, Pumpkaboo 66 SG] 90+10=100 · 5 on-type
Gym 5 Clemont (Electric): ★Heliolisk 92 PG, Galvantula 86 SG, Luxray 89 SF, Magnezone 91 PF, Eelektross 88 C [Electivire 91 PF, Emolga 86 PG, Ampharos 83 PF, Dedenne 81 PG, Helioptile 70 PG] 91+11=102 · 5 on-type
Gym 6 Valerie (Fairy): Florges 91 PG, Swirlix 87 SG, ★Sylveon 92 SF, Aromatisse 89 PF, Xerneas 92 C [Slurpuff 88 SF, Klefki 86 PG, Floette 76 PG, Spritzee 74 SF, Flabébé 66 PG] 92+12=104 · 5 on-type
Gym 7 Olympia (Psychic): ★Meowstic 92 PG, Hoopa 93 SG, Gallade 82 SF, Malamar 91 PF, Metagross 90 C [Espeon 92 SG, Alakazam 88 PG, Sigilyph 85 SG, Espurr 74 PG, Inkay 70 SG] 92+15=107 · 5 on-type
Gym 8 Wulfric (Ice): Cryogonal 90 PG, Vanillish 90 SG, Vanilluxe 92 SF, Bergmite 89 PF, ★Avalugg 95 C [Lapras 88 C, Weavile 86 PG, Mamoswine 82 C, Abomasnow 76 C, Glaceon 76 SG] 93+15=108 · 5 on-type
Elite Champion Diantha (Fire/Water/Steel/Dragon/Fairy): ★Gardevoir 89 PG, Greninja 93 SG, Clawitzer 90 SF, Aegislash 91 PF, Zygarde 93 C [Delphox 92 SG, Volcanion 91 C, Goodra 91 C, Noivern 90 SG, Pyroar 89 SG] 93+15 (fielded as 96-98 cards, ovr 85) +10 lineup bonus=110 · 5 on-type

## Alola
Gym 1 Ilima (Normal): Cinccino 81 PG, Porygon-Z 82 SG, Gumshoos 81 SF, Braviary 88 PF, ★Silvally 92 C 98 · 5 on-type
Gym 2 Lana (Water): Starmie 92 PG, ★Primarina 86 SG, Tapu Fini 83 SF, Poliwrath 81 PF, Golisopod 89 C 98 · 5 on-type
Gym 3 Kiawe (Fire): Ninetales 85 PG, Blacephalon 94 SG, Arcanine 92 SF, Darmanitan 80 PF, ★Turtonator 86 C 99 · 5 on-type
Gym 4 Mallow (Grass): Roserade 80 PG, Decidueye 86 SG, Dartrix 87 SF, ★Tapu Bulu 94 PF, Dhelmise 95 C 101 · 5 on-type
Gym 5 Sophocles (Electric): Jolteon 87 PG, Zeraora 90 SG, ★Tapu Koko 90 SF, Electivire 91 PF, Eelektross 88 C 103 · 5 on-type
Gym 6 Acerola (Ghost): ★Mimikyu 92 PG, Haunter 82 SG, Gourgeist 88 SF, Aegislash 91 PF, Lunala 95 C 105 · 5 on-type
Gym 7 Nanu (Dark): Zoroark 87 PG, Greninja 93 SG, Hydreigon 90 SF, Bisharp 78 PF, ★Guzzlord 95 C 108 · 5 on-type
Gym 8 Hapu (Ground): Dugtrio 76 PG, Marowak 89 SG, Excadrill 86 SF, Mudbray 98 PF, ★Mudsdale 99 C 109 · 5 on-type
Elite Champion Kukui (Fighting/Rock/Flying/Steel/Fire): Mawile 88 PG, Lycanroc 99 SG, Archeops 88 SF, Machamp 91 PF, ★Incineroar 99 C 111 · 5 on-type
