# Hoții de Fân

Joc de urmărire în aer liber, cu GPS, în browser. Merge pe Android și iPhone, pentru 2 până la 12 jucători. Nu are nevoie de `npm install`.

## Varianta 1: de pe calculatorul tău (cea mai rapidă)

Calculatorul rămâne pornit acasă, conectat la internet, cât timp jucați. Telefoanele folosesc date mobile.

1. Instalează [Node.js](https://nodejs.org) (versiunea LTS, minimum 18).
2. Instalează `cloudflared`, programul care dă o adresă HTTPS temporară:
   - Windows: `winget install --id Cloudflare.cloudflared`
   - Mac: `brew install cloudflared`
3. Dezarhivează jocul, deschide un terminal în folderul `hotii-de-fan` și scrie:
   ```
   node server.js
   ```
4. Deschide **al doilea** terminal și scrie:
   ```
   cloudflared tunnel --url http://localhost:3000
   ```
5. În al doilea terminal apare o adresă de forma `https://ceva-ceva.trycloudflare.com`. Deschide-o pe telefon și fă un joc nou.
6. La final, oprește ambele terminale cu `Ctrl+C`. Adresa dispare. Data viitoare primești alta.

Dezactivează intrarea calculatorului în sleep până terminați. Dacă oprești `server.js`, jocul în curs se pierde.

## Varianta 2: pe Render (adresă permanentă, fără calculator pornit)

1. Pune conținutul folderului `hotii-de-fan` într-un depozit GitHub.
2. Pe [render.com](https://render.com) alege **New > Web Service** și leagă depozitul.
3. Setări: runtime **Node**, build command `echo ok`, start command `node server.js`, plan **Free**.
4. Deschide adresa `https://….onrender.com` primită.

Planul gratuit adoarme după 15 minute fără trafic, iar prima deschidere durează cam un minut. În timpul jocului telefoanele îl țin treaz.

## Înainte de joc

- **Baterie:** plecați cu telefoanele încărcate. GPS-ul și ecranul aprins consumă mult.
- **Ecran:** ține pagina deschisă și ecranul aprins. Pagina cere singură asta. Dacă telefonul refuză, mărește timpul până la blocare și oprește modul de economisire.
- **iPhone:** deschide linkul în Safari, nu în browserul din Instagram sau Messenger. Setări > Confidențialitate și securitate > Servicii de localizare > Safari: „Cât folosesc aplicația” și „Locație precisă” pornită.
- **Android:** deschide linkul în Chrome și alege locația precisă când ești întrebat.
- **Vibrație:** pe iPhone browserul nu vibrează. Pornește sunetul din joc dacă vrei avertizări.
- **Probă:** încercați întâi în doi, cu ture de 3 minute.

## Gazda

Creează jocul **când ești deja în parc**, pentru că terenul se pune în jurul tău. Clăile sunt puse la întâmplare, fără să țină cont de drumuri sau apă, deci verifică fiecare claie și trage-o într-un loc sigur. Mânerul ✥ mută tot câmpul.

Pentru 6 jucători: rază 200 m, 6 clăi, ture de 5 minute, pene la 1 minut. Ies 6 ture, aproximativ 35 de minute, și fiecare e paznic o dată.

## Reguli pe scurt

| | |
|---|---|
| Strâns | la cel mult 20 m de claia ta (plus eroarea GPS), ține apăsat 5 s |
| Depozitat | la cuib: 1 pai = 1 punct, 2 = 3, 3 = 6 |
| Prins | cioara confirmă, pierde paiele, se întoarce la cuib; paznicul ia 3 puncte |
| Pene | paznicul vede unde **erau** ciorile; cercul se micșorează cu cât duc mai multe paie |
| Ceață | penele din acel moment nu apar |
| Rafală | nimeni nu poate strânge |
| Lună plină | puncte duble la cuib, iar ciorile văd unde era paznicul |
| Afară din câmp | după 20 s vântul îți ia câte un pai |

## Date

Pozițiile pleacă de pe telefon doar în timpul jocului, stau numai în memoria serverului și se șterg la final. Nu se scrie nimic pe disc. Cine are codul poate intra cât timp jocul e în pregătire, așa că trimite-l doar prietenilor. Fundalul hărții se încarcă de la OpenStreetMap.

Fișierele Leaflet din `public/` au licența BSD-2-Clause (vezi `leaflet-LICENSE.txt`).
