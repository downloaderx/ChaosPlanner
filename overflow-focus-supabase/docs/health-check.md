# Kontrola Chaos Planner – 30. 12. 2026

## Výsledok

V overených funkciách sa po opravách neprejavili blokujúce chyby. Produkčný build prechádza, npm audit hlási 0 zraniteľností a Supabase nemá otvorené výkonové ani zdravotné nálezy. Zostáva jedno bezpečnostné upozornenie: vypnutá ochrana pred uniknutými heslami.

Kontrola vychádza z verzie `af96df0` a obsahuje nižšie uvedené opravy. Zmeny aplikácie sa nasadzujú na existujúci Vercel projekt; opravy databázy sú aplikované priamo v Supabase a uložené aj v SQL súboroch repozitára.

## Ako je aplikácia zapojená

| Časť | Aktuálne zapojenie |
| --- | --- |
| Frontend | React, Vite; statická produkčná zostava na Verceli |
| Stránka | https://chaos-planner-ten.vercel.app |
| Nasadenie | GitHub `downloaderx/ChaosPlanner`, vetva `main` → Vercel `chaos-planner` |
| Databáza a Auth | Supabase projekt `Chaos planner`, referencia `ofqzsivkdwjzvwdyqzot` |
| Úlohy a citáty | `items`; starší náhradný formát citátov je oddelený prefixom `[[quote-note]]` |
| Profily projektov | `project_profiles`: popisy, kľúčové slová, motivácie, citáty a obrázky |
| Nastavenia a ciele | `user_settings`, `daily_goal_history`; cieľ platí od uloženého dňa do ďalšej zmeny |
| Audio | `user_audio_settings` a súkromný Storage bucket `focus-audio`, limit 50 MiB na súbor |
| Hosť | Úlohy a nastavenia v prehliadači; audio v IndexedDB; oddelené od účtu |
| Offline kópie | Cache profilov, histórie, denných počtov a audia; rozhranie rozlišuje lokálne a synchronizované údaje |

Živá stránka vracia HTTP 200, načíta produkčný JavaScript a jeho Supabase URL aj verejný publishable kľúč zodpovedajú lokálnej konfigurácii. Verejný Auth endpoint odpovedá HTTP 200. Obsah kľúčov sa pri kontrole nevypisoval.

## Nájdené a opravené

1. **Citáty v počtoch dokončených úloh.** V živých dátach sú tri staršie citátové záznamy v tabuľke `items`. Funkcia grafu a kalendára ich pred opravou mohla započítať ako úlohy. Funkcia `goal_day_counts` ich teraz vylučuje. Overenie v živej databáze potvrdilo: vložený testovací citát nezvýši počet, skutočná dokončená úloha ho zvýši. Testovacie zápisy boli vrátené cez rollback.
2. **Stav hosťa pri prihlásení v inej karte.** Planner je teraz pripojený k identite používateľa. Pri prechode z hosťa na účet sa znovu inicializuje; rozpracovaný text, vyhľadávanie a vybraná úloha hosťa sa neprenesú do účtu. Hosťovské dáta sa nemažú. Návrat cez logo v rámci toho istého účtu naďalej zachováva rozpracovaný stav.
3. **Načítanie viac ako 1 000 úloh.** Úlohy sa načítavajú po stránkach, so stabilným poradím a filtrom vlastníka. Overených je 1 001 úloh vrátane nájdenia poslednej úlohy, aj pri serverovom limite 500 riadkov na odpoveď.
4. **Prístup k internej databázovej funkcii.** Odobraté nadbytočné oprávnenia na `rls_auto_enable()` pre verejné a klientské roly. Automatický RLS event trigger zostáva zapnutý; definícia funkcie sa nemenila.
5. **Pravidlá prístupu k úlohám.** Štyri RLS pravidlá používajú jednorazovo vyhodnotený identifikátor účtu, sú obmedzené na prihlásených a aktualizácia výslovne kontroluje vlastníctvo aj po zmene. Klientske roly nemajú nadbytočné oprávnenie TRUNCATE.
6. **Poškodená lokálna história.** Neplatné riadky a časové pásmo už nespôsobia pád grafu a kalendára. Ak je pamäť hosťa plná, aplikácia výslovne oznámi, že sa históriu nepodarilo uložiť.
7. **Security workflow.** Zostáva jedna konfigurácia. Použité Actions sú pripnuté na overené nemenné commity, checkout neuchováva prihlasovacie údaje a zápisové oprávnenie je obmedzené na bezpečnostnú úlohu. Workflow s API kľúčom sa nespúšťa pre nedôveryhodné fork PR.

## Overenie

Prešlo 14 automatizovaných skupín funkčných kontrol:

- globálne vyhľadávanie Live/Later, diakritika, rozsah naprieč projektmi, skrytie pôvodných zoznamov a akcie vo výsledkoch;
- priame dokončenie, Undo, konflikt s vybranou úlohou, návrat z Done a archívu po uplynutí Undo;
- kôš, obnovenie, potvrdenie trvalého vymazania, zrušenie a zachovanie ostatných úloh;
- logo → home → planner so zachovaním rozpracovaného stavu;
- profily projektov, obrázky, úpravy, uloženie, zrušenie, oddelenie projektov;
- nahrávanie vlastného audia, kontrola formátu a veľkosti, prehrávanie tichého testovacieho súboru, pauza, hlasitosť, zmena súboru a návrat k pôvodnej hudbe;
- synchronizácia profilov a audia, konflikty, offline cache, opätovné pripojenie a oddelenie účtov;
- historické ciele, kalendár, detail dňa, mesiac/rok, priestupný február, rozlíšenie neznámych a budúcich dní;
- rovnaké dátumy a ciele na PC a mobile s odlišným časovým pásmom, neúspešné uloženie, prechod cez polnoc;
- nové prípady: prihlásenie medzi kartami, načítanie nad limit a obnova poškodeného lokálneho záznamu.

Použité mobilné šírky sú 320 a 390 px, desktop 1440 px. V oknách sa kontrolovalo prekrytie hlavičky, Escape, zatvorenie mimo okna a udržanie klávesnicového fokusu.

Samostatne prešli živé SQL kontroly vlastníctva: čítanie, vloženie a zmena vlastnej úlohy, odmietnutie prepísania vlastníka a neviditeľnosť údajov pre iný účet. Všetky testovacie zápisy boli vrátené. Všetkých päť verejných tabuliek má RLS a anonymné požiadavky cez REST vracajú 401. Audio bucket je súkromný, pravidlo kontroluje priečinok účtu a pri kontrole nemal nenaviazané objekty.

`npm audit`: 0 zraniteľností. Produkčný build: úspešný; zostáva iba informatívne upozornenie Vite na hlavný JS balík približne 500 kB pred gzip (približne 140 kB po gzip).

Vercel pri dotaze na posledných 20 minút nevrátil error/fatal runtime záznamy. Pri statickej React aplikácii to nie je náhrada monitorovania chýb priamo v prehliadači.

## Otvorené body a hranice kontroly

- **Ochrana pred uniknutými heslami je vypnutá.** Supabase ju poskytuje na Pro pláne a vyšších. Pripojenie tu neposkytuje nástroj na zmenu Auth konfigurácie; plán ani platené služby sa nemenili. [Dokumentácia](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) · [Nastavenia daného projektu](https://supabase.com/dashboard/project/ofqzsivkdwjzvwdyqzot/auth/providers?provider=Email).
- Testy bežia v Chromium v mobilných rozmeroch; nejde o fyzický iPhone ani úplný test Safari.
- Prihlásené scenáre medzi zariadeniami používajú izolované simulované API. Živá databáza, pravidlá prístupu, dostupnosť Auth a napojenie produkcie sa kontrolovali samostatne. Reálne prihlasovanie, odoslanie resetu hesla a doručenie e-mailu sa nespúšťali.
- Skontrolovaná bola konfigurácia bezpečnostného workflow, nie aktuálny priebeh PR review ani existencia jeho tajného API kľúča. Automatizované prehliadačové testy zatiaľ nie sú povinnou súčasťou CI.
- Kontrola názvov sledovaných súborov a histórie nenašla verzované `.env` ani súkromné kľúče. Nie je to úplný historický sken všetkých možných tajomstiev.
- Staršie denné ciele pred prvým zaznamenaním zostávajú úmyselne neznáme. Nejde o chybu synchronizácie.

Táto kontrola opisuje vykonané overenia a ich obmedzenia; nie je zárukou absencie všetkých budúcich chýb.
