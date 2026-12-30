# Hudba po obnovení stránky

Po obnovení stránky aplikácia načíta stav časovača, zapnutie hudby, vybraný súbor a uloženú pozíciu. Ak bol časovač spustený a stále existuje aktívna úloha, pokúsi sa prehrávanie obnoviť. Pozastavený časovač ani vypnutá hudba sa samy nezapnú.

## Chrome na PC

Chrome môže po obnovení dokumentu odmietnuť zvuk chybou `NotAllowedError`, aj keď hudba pred refreshom hrala. Samotné uloženie prehrávaného stavu v aplikácii nevytvára povolenie prehliadača.

Pre automatické prehrávanie treba pre konkrétnu stránku otvoriť nastavenia cez ikonu vedľa adresy, nastaviť **Zvuk / Sound → Povoliť / Allow** a stránku obnoviť. Rovnaké nastavenie je dostupné v nastaveniach Chrome v časti Súkromie a zabezpečenie → Nastavenia webu → Zvuk. Povolenie platí pre konkrétnu adresu; lokálna aplikácia a produkčná doména sú odlišné weby.

Ak prehliadač prehrávanie odmietne, časovač pokračuje a zobrazí sa tlačidlo **Resume music**. Jedno kliknutie obnoví hudbu z uložženého miesta. Chyba súboru alebo siete má samostatnú správu.

Pozri [pravidlá autoplay v Chrome](https://developer.chrome.com/blog/autoplay) a [nastavenia zvuku v Chrome](https://support.google.com/chrome/answer/9692215).

## Opravy prehrávača

- Audio sa nepripája do pozastaveného `AudioContext`, ktorý by umlčal inak prehrateľný element. Web Audio sa pripojí až po spustení kontextu.
- `audio.play()` sa pri používateľskom kliknutí volá priamo v udalosti, bez predchádzajúceho čakania na pomocný zvukový kontext.
- Obnovenie cez kliknutie nekoliduje s tlačidlami Pause a vypnutím hudby.
- Chýbajúca hlasitosť používa predvolených 55 %. Výslovne uložených 0 % sa zachová.

## Overenie bez vytvorenia používateľského gesta

Bežné Playwright `evaluate` a niektoré jeho kontroly posielajú do Chrome `userGesture: true`. Pri teste automatického prehrávania tým môžu samy povoliť zvuk a skryť problém. Preto sa po refreshi stav kontroluje cez CDP `Runtime.evaluate` s výslovným `userGesture: false`, bez kliknutia a bez vypnutia autoplay ochrany.

Overené scenáre zahŕňajú skutočné odmietnutie štandardným Chromom, obnovenie jedným kliknutím, pomalé načítanie prihlásenej úlohy, vlastné audio, pozíciu skladby a zachovanie vypnutia/pozastavenia. Samostatný izolovaný profil Chrome s povolením Sound = Allow overuje automatické prehrávanie po refreshi aj vtedy, keď pomocný Web Audio kontext zostane pozastavený. Testovací zvuk je tichý PCM WAV; testy nemenia skutočný profil Chrome ani používateľské údaje.
