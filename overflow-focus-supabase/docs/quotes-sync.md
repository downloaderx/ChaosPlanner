# Citáty a ich automatické striedanie

Pri prihlásenom účte sa citáty ukladajú do `quote_notes`. Interval, začiatok rotácie a posun na ručne vybraný citát sa ukladajú do `quote_rotation_settings`. Obe tabuľky majú RLS podľa vlastníka a anonymný prístup je odobratý.

PC a mobil používajú rovnaký zoradený zoznam a spoločný časový začiatok. Stav sa obnovuje každých 15 sekúnd, pri návrate na kartu a po obnovení pripojenia. Zmena intervalu, pridanie, odstránenie a ručné prepnutie sa tak prenesú na druhé zariadenie. Vyžaduje sa rovnaký prihlásený účet; hosťovský režim zostáva iba v danom prehliadači.

Tlačidlo **All quotes** otvorí všetky citáty v posúvateľnom zozname. Pri každom je úprava a zmazanie s potvrdením. Úprava nemení poradie, pôvodný dátum ani začiatok rotácie. Rozpísaný text zostáva zachovaný pri zatvorení zoznamu, neúspešnom uložení a zmene alebo zmazaní citátu na druhom zariadení. Aktualizácia a potvrdené zmazanie kontrolujú aj pôvodný text, aby stará otvorená verzia neprepísala novšiu zmenu. Konflikt vyžaduje zrušiť úpravu a otvoriť najnovší citát.

Odpočet je viditeľný ako **Next quote in MM:SS**. Automatická rotácia potrebuje aspoň dva citáty. Počíta sa z uplynutého času, nie z počtu vykonaných `setInterval` callbackov, preto po refreshi nezačína odznova a po návrate z uspatej karty sa opraví na aktuálny čas. Odpočítavanie je oddelené od časovača úlohy a zbytočne neprekresľuje celý planner.

Pri nedostupnej sieti zostanú zobrazené uložené citáty spolu so stavom synchronizácie. Neúspešné uloženie zachová rozpísaný text. Ak sa samotný citát uloží, ale zlyhá obnovenie rotácie, rozhranie rozlíši tento stav, aby používateľ citát omylom nevložil znovu.

Jednorazová migrácia `sync_quotes_and_rotation` preniesla staršie záznamy s prefixom `[[quote-note]]` z `items`, vrátane pôvodných identifikátorov. Staršie záznamy zostávajú zálohou a nepočítajú sa do dokončených úloh. Dátová časť tejto migrácie sa nesmie opakovať po mazaní citátov; SQL pre nový projekt je v `add-quote-notes.sql` a `schema-and-policies.sql` bez opakovaného importu.

Staré lokálne citáty s identifikátorom `quote-…` sa importujú pri prvom úspešnom pripojení. Serverové UUID zo starej cache sa opätovne nevkladajú, aby sa na druhom zariadení neobnovil zmazaný citát. Import používa uložené identifikátory a dokončí sa až po úspešnom potvrdení serverom.

Overenie zahŕňa dve oddelené simulované zariadenia nad aktuálnym Supabase klientom: zdieľané citáty, interval a rotáciu, časovú hranicu minúty, refresh, ručné prepnutie, pridanie a mazanie z oboch strán, offline cache, chyby uloženia, plné lokálne úložisko, oddelenie účtov a hosťa a načítanie nad limit jednej odpovede. Na živej databáze prebehli kontroly RLS s vložením a zmenou dočasných záznamov v transakcii ukončenej rollbackom.
