# Tabloom

Ro i dine faner. Tabloom er en Chrome-udvidelse, der samler dine faner i grupper, lærer hvordan du bruger dem, og foreslår hvad du er færdig med.

**Download:** [tabloom-app.pages.dev](https://tabloom-app.pages.dev) · [seneste version](https://github.com/jxfriis/tabloom/releases/latest/download/tabloom.zip)

## Installér
1. Download `tabloom.zip` og pak den ud.
2. Åbn `chrome://extensions` og slå **Udviklertilstand** til.
3. Klik **Indlæs upakket** og vælg den udpakkede mappe. Kræver Chrome 121+.

## Hvad den gør
- Grupperer efter platform (YouTube, GitHub, OneDrive …), faglige kilder og emner – med læsbare navne og ikoner.
- Foreslår grupper, du sandsynligvis vil lukke, med en lille lokal model, der lærer af Luk, Behold og Fortryd.
- Luk mange faner med klik og træk, med advarsel før et helt vindue lukkes og Fortryd i 8 sekunder.
- Viser et skøn over Chromes RAM-forbrug ud fra dine faner.

## Privatliv
Ingen server, konto eller sporing. Tabloom læser kun fanernes titler og adresser og gemmer alt lokalt i Chrome.

## Udvikling
- `extension/` – selve udvidelsen (Manifest V3, ingen build).
- `site/` – landingssiden (statisk, Cloudflare Pages).
- `tests/` – `npm test` (Node 20+).
