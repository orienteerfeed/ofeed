# OFEED: hromadný import konfigurace tratí a kategorií

Stav: implementace pro review; nenahrazuje produkční nasazení.

## Rozhraní a data

`POST /rest/v1/events/{eventId}/courses/import` přijímá jeden JSON od oprávněného
integračního klienta a funguje i pro závod bez startovky, výsledků a kategorií.
První zápis zamkne závod k jednomu zdroji definic (např. `source: "quickevent"`,
`source: "meos"`, nebo stávající IOF CourseData). Změna zdroje není součástí
API. Standardní import IOF startovek a výsledků zdroj tratí nezamyká.
Podporuje `maps`, `controls`, `courses` a `classes`. Nahrávání průchodů,
startovek, výsledků, plateb a změny již přijatých přihlášek nejsou jeho součástí.

- Mapy: stabilní externí ID, měřítko, rozměry či mapové hranice, jednotky,
  počátek a směr os, odkaz na už nahraný podklad. Georeference jen tam, kde se
  má převádět mezi GPS a závodní mapou; převod se neodhaduje.
- Kontroly: kód, typ, název či popis, volitelné GPS včetně výšky a samostatné
  mapové pozice `{ mapExternalId, x, y }` pro každou mapu. Příznak `radio`
  při vynechání nic nemění a nesmí přepsat ruční nastavení organizátora.
- Tratě: stabilní externí ID, název, mapa, volitelně rodina variant, délka
  a převýšení. U každého výskytu kontroly je pořadí, volitelně popisek a jeho
  poloha, délka úseku, body, volné pořadí nebo značený úsek. Jeden kód může
  být na stejné trati opakovaně.
- Kategorie: stabilní externí ID, název a `courseExternalIds` pro jednu nebo
  více variant. Volitelné `settings`: `resultListMode`, `startMode`,
  startovní okno, `fee`, `lateEntryFeeDisabled`, `maxNumberOfCompetitors`,
  věkové hranice, pohlaví a limity velikosti týmu. Použít stávající hodnoty
  režimů a ověřené validační podmínky, ne neomezené vlastní klíče.
  Skutečná varianta konkrétního závodníka nebo člena štafety je samostatný vztah.

Vynechané nastavení kategorie zachová současnou hodnotu; u nové kategorie
se použijí běžné výchozí hodnoty OFEEDu. `false` a `0` jsou explicitní
hodnoty, `null` je možné pouze u dokumentovaných polí, která lze vymazat.
Startovné je desetinná základní cena v měně závodu; pravidla DPH a příplatků
zůstanou v OFEEDu. Změny nastavení vyžadují odpovídající oprávnění. Přijaté
objednávky se nepřepočítávají a snížení kapacity pod aktivní obsazenost se odmítne.

## Synchronizace a integrita

Výchozí `merge` nemaže vynechané záznamy. `sync` je úplný seznam tratí
jedné integrace a archivuje jen její vynechané tratě, ne kategorie, mapy,
kontroly ani ruční tratě. Stále používaná vazba na vynechanou trať znamená
konflikt, dokud ji požadavek nepřeřadí nebo výslovně neodpojí. Obnovená trať
získá zpět stejné OFEED ID. Prázdný sync vyžaduje `allowEmpty`, zápis
vyžaduje aktuální revizi; `dryRun` vrátí plán změn bez zápisu.

Dávka se celá ověří a zapíše transakčně. Jedinečnost externích ID vynucuje
databáze podle závodu a integračního zdroje. Shodný import nevytváří
duplicity, nemění ID, časy ani nespouští akce znovu. Chybné odkazy a
neoprávněné změny mají konkrétní chybu. Chybějící souřadnice dávku samy
nezablokují, ale odpověď uvede body, které nelze vykreslit.

Startovka nebo výsledky IOF XML nahrané souběžně s importem tratí nesmí
skončit chybou unikátního klíče kategorie. Zápis kategorie používá stejný
transakční zámek závodu jako import tratí a načítá aktuální stav až pod zámkem.
Obě pořadí importu zachovají jediné ID kategorie i nastavení definované API.
Při konfliktu externího ID rozhoduje databázový unikátní klíč (včetně jeho
kolace); nalezený záznam se zpracuje přímo, bez rekurzivního opakování insertu.
Integrační test ověřuje souběžné požadavky nad MariaDB i variantu velikosti
písmen v IOF ID.

## Dopady a akceptace

Doplnit vztah kategorie na více tratí a zachovat existující přiřazení.
Navazující importy startovek a výsledků musí správně navázat existující
kategorie podle externího ID. Když se ID integrace liší od ID ve startovce,
použij výslovné `iofExternalId`. Shoda jména bez externí identity slouží jen
jako bezpečný fallback, konflikt identity se odmítne. Starý IOF import nesmí
vymazat tratě nové integrace. CRUD jednotlivých tratí používá totožná pravidla.

Ověřit přes REST: prázdný závod, dvě varianty kategorie, opakované a souběžné
požadavky, stejná kontrola na dvou mapách, poloha popisků a vykreslení na
podkladu, zachování ručního rádia, nastavení kategorie včetně 0/false/null a
vynechaných polí, zamítnutí neplatného limitu, neovlivnění přijatých přihlášek,
atomický rollback chybné dávky, archivaci pouze ve vlastním zdroji a souběh
s dosavadním IOF importem.

## Volání

- `GET /rest/v1/events/{eventId}/courses` vrátí aktivní tratě z API a aktuální
  `revision` (0 pro závod bez importu). Pro `sync` ji pošli do těla požadavku.
- `GET|PUT|DELETE /rest/v1/events/{eventId}/courses/{externalId}` spravuje
  jednotlivé tratě. PUT používá tělo `{source, course:{name, controls, ...}}`,
  DELETE vyžaduje `?source=...` a archivuje jen trať bez vazby na kategorii. Stejné externí ID ji obnoví
  se stejným interním ID. Název zůstává rezervovaný i v archivu; jiné externí
  ID ho nesmí převzít. Pole `counts.deleted` počítá nově archivované tratě.
- Mapový podklad musí být uložen samostatně nebo znám klientovi; import
  nepřijímá binární mapu a mapové transformace ukládá, ale sám je nedopočítává.
- Náhled vrací počty změn bez přidělených identifikátorů nové dávky.
- Úspěšné opakování merge je beze změny. Opakování syncu se zastaralou
  revizí bezpečně skončí konfliktem; načti novou revizi před opakováním.

## Polohy v dosavadním IOF CourseData

Stávající multipart upload `POST /rest/v1/upload/iof` ukládá i polohy
startu, kontrol a cíle z IOF XML v3: `Position lat/lng/alt` jako GPS
a `MapPosition x/y/unit` jako souřadnice na závodní mapě. K jedné kontrole
lze uložit více souřadnic spojených s jednoznačně identifikovanými mapami.
Nejednoznačné propojení na mapu se neodhaduje. Dříve nahraný soubor lze
poslat znovu, aby se souřadnice doplnily; další identický upload se přeskočí.
Vlastnictví zdroje, změny kategorií i tratí se zapisují společně;
chybný import nezanechá částečný zápis ani zámek zdroje.
Alternativní kódy kontrol se při novém nahrání zachovají podle kódu kontroly,
ostatní [ruční úpravy tratí](course-management.md) soubor přepíše.
Ostatní podmínky a chování dosavadního IOF uploadu zůstávají beze změny.
