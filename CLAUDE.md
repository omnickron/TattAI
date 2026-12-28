# Projekt: Lead- und Beratungstermin-App für das Tattoo-Studio

## Ziel

Web-App, die Kunden über Meta-Werbung (Lead-Formulare) gewinnt, automatisch per WhatsApp anschreibt, über einen Chatbot Beratungstermine bucht, diese fair auf die Tätowierer verteilt, in den Google-Kalender einträgt und am Ende auswertbar macht, wie viel Umsatz aus den Leads entsteht.

Sprache der Oberfläche und aller Texte für Nutzer: Deutsch. Code, Variablen und Kommentare: Englisch.

## Kontext und Rahmen

- Nutzung nur intern, 3 bis 7 Tätowierer, 1 Admin (der Studio-Inhaber).
- Erwartet werden ca. 100 bis 150 Leads pro Woche.
- Es gibt keine Empfangskraft: Jeder Tätowierer führt seine Beratungen selbst durch und bucht sie für sich.
- Kapazität ist vorerst kein Thema der App. Die von den Tätowierern freigegebenen Zeiten werden einfach gefüllt.
- Der WhatsApp-Chatbot wird direkt in NEEDL gebaut (Entscheidung vom 05.11.2026, vorher außerhalb geplant): Claude (Anthropic API) als Gehirn im Hintergrunddienst, Gedächtnis und Regeln aus NEEDL, kein Make. Ziel: Tattoo-Idee klären und Beratungstermin buchen. Anrede „du“. Übergabe an Menschen mit Meldung in der App und per Push-Benachrichtigung. Die Bot-Schnittstelle (API) bleibt für andere Anbindungen bestehen. Der Bot nennt NIE Preise, Schätzungen oder Preisrahmen (Preis klärt die Beratung). Kein aktiver KI-Hinweis; nur auf Nachfrage: „Manche Nachrichten werden durch eine KI automatisiert.“ Er gibt sich nie als Mensch aus. Der Bot bietet früh einen Termin an (spätestens bei der 2.–3. Kundennachricht, genau zwei Zeiten), bevorzugt Zeiten direkt vor oder nach einem bestehenden Termin der Person, die ihn fair bekäme (Entscheidung vom 07.12.2026), und fragt einmal nach, wenn der Kunde im Chat 8 Stunden nicht antwortet (nur im 24-Stunden-Fenster, nicht nachts, nicht nach Absage oder Buchung; dabei keine neuen Zeiten, Entscheidung vom 15.12.2026). Sprachnachrichten von Kunden übergibt er still an das Team (Entscheidungen vom 02.12.2026); der Studio-Admin kann im Bot-Wissen stattdessen „um Text bitten“ einstellen (Entscheidung vom 04.12.2026). Der Bot ist nur für Anfragen aus einer Kampagne aktiv, und nur bis zur ersten Terminbuchung (den laufenden Durchgang mit Bestätigung schließt er noch ab); ohne Kampagne, nach einer Buchung und bei Antworten auf Broadcasts oder Automationen antwortet er nie, auch nicht von Hand eingeschaltet (Entscheidung vom 19.12.2026). Ausnahme nach der Buchung: Will der Kunde den Beratungstermin absagen oder verschieben, sagt der Bot ihn ab und bietet zwei neue Zeiten vor Ort an; sagt der Kunde, dass er sich meldet, sagt er nur ab (ohne zu drängen), der zuständige Tätowierer bekommt eine Push-Nachricht. Alles andere nach der Buchung beantwortet er nicht, und hat ein Mensch den Chat übernommen, gar nichts mehr (Entscheidung vom 27.12.2026). Pro Kampagne lässt sich der Bot ganz ausschalten; dann wird jede Kundenantwort sofort an das Team übergeben (Entscheidung vom 21.12.2026). Dasselbe gilt für den studioweiten Hauptschalter (Entscheidung vom 22.12.2026). Telefonische Beratungen so selten wie möglich: Der Bot bietet immer Termine vor Ort an und erwähnt Telefon nie von sich aus; nur wenn der Kunde sagt, dass er nicht ins Studio kommen kann (z. B. zu weit weg), bietet er die telefonische Beratung an (Entscheidung vom 27.12.2026). (Transparenzpflicht nach EU-KI-Verordnung Art. 50 vor Livegang rechtlich prüfen lassen.)

## Entscheidungen (verbindlich)

- Web-App, mobil nutzbar als installierbare Web-App (PWA), keine native App. Jeder Nutzer wählt in den Einstellungen, ob die App mit der Übersicht oder dem Kalender startet (Entscheidung vom 25.12.2026). NEEDL ist das Buchungssystem, verbundene Kalender unterstützen nur: Der NEEDL-Kalender zeigt laut Verfügbarkeiten, wer wann im Studio ist; jeder Tätowierer wählt, ob nur NEEDL-Termine in seinen Kalender gehen oder seine Kalendertermine auch in NEEDL erscheinen (für ihn und den Admin mit Titel, für andere als „Belegt“). Blockieren tun sie Beratungen in beiden Fällen (Entscheidung vom 26.12.2026).
- Zwei Rollen: Admin und Tätowierer.
- Login mit Google-Konto (Google Workspace des Studios, App als "intern" betreiben, damit keine Google-Verifizierung nötig ist).
- Lead-Quelle: Meta Instant-Formular (Lead Ads). Felder: Name, Telefonnummer, optional E-Mail. Kein Click-to-WhatsApp.
- Das Tattoo-Anliegen wird nicht im Formular, sondern vom Chatbot im WhatsApp-Chat geklärt.
- Keine Altersabfrage in der App oder im Chat (wird persönlich geklärt).
- Öffentliches Tätowierer-Profil (Entscheidungen vom 26.12.2026): Jeder Tätowierer pflegt unter „Mein Profil“ eine öffentliche Seite unter `<App-Adresse>/@name` (Name, Kurztext, Stile, Galerie, Instagram, Farbe, Hell/Dunkel, Schrift, Studio optional). „Termin anfragen“ legt Kontakt und Anfrage in der festen Kampagne „Profil“ an (Bot dort aus, später einschaltbar), fest beim jeweiligen Tätowierer; mit WhatsApp-Einwilligung im Formular geht die Erstnachricht per Vorlage raus.
- Einverständniserklärung online (Entscheidungen vom 26.12.2026): Der Admin baut das Formular unter Einstellungen → Einverständniserklärung aus Bausteinen (Textabsatz, Eingabefeld, Datum, Ja/Nein-Frage, Unterschrift); das Geburtsdatum darf hier abgefragt werden. Pro Tattoo-Termin gibt es einen geheimen Link; am Kontakt schickt „Einverständniserklärung senden“ ihn per WhatsApp (im 24-Stunden-Fenster als freier Text aus den Einstellungen, sonst mit der genehmigten Vorlage „Einverständniserklärung“). Ergebnis mit Unterschrift wird am Termin gespeichert und ist druckbar.
- Kalender: Google Kalender oder TeamUp, pro Tätowierer wählbar. Bei TeamUp teilt sich das Studio einen Kalender; jeder Tätowierer hat dort seinen eigenen Unterkalender (in NEEDL wählbar), und das eingebaute Feld (im Studio „Künstler“ genannt) hält fest, wem ein Termin gehört. NEEDL braucht dafür nur einen Freigabe-Link mit „Modify“, keine Admin-Rechte (Entscheidung vom 06.11.2026). Ganztägige TeamUp-Einträge bedeuten „ist im Studio“ und blockieren keine Beratungen; Abwesenheiten werden in NEEDL eingetragen (Entscheidung vom 20.11.2026). Login bleibt Google.
- Tattoo-Umsatz wird manuell in der App erfasst. Es gibt keine Kassensoftware.
- Die App ist die Quelle der Wahrheit für Leads und Termine, Google Kalender wird synchronisiert.

## Rollen und Rechte

**Admin**
- Sieht alle Leads, Termine, Tätowierer und Auswertungen.
- Legt Tätowierer an, deaktiviert sie, setzt Soll-Anteile (Fairness).
- Kann Termine umverteilen und Leads manuell bearbeiten.

**Betreiber** (Anbieter von NEEDL, Entscheidung vom 05.11.2026)
- Vorerst keine eigene Rolle, sondern ein Admin mit der E-Mail aus `OPERATOR_EMAIL` (Server-Umgebung).
- Eigener Menüpunkt „Betreiber“: Bot-Betrieb (Kosten, Kostenlimits, Antwort-Grenzen, Fehler, Pause), Rechnungsdaten (Provision, Steuer, Absender), Rechnungen erstellen und verwalten.
- Der Studio-Admin pflegt das Bot-Wissen, sieht den Bot-Status ohne Kosten, schaltet den Bot über die WhatsApp-Einstellungen bzw. pro Chat und sieht seine Rechnungen.

**Tätowierer**
- Pflegt eigene Verfügbarkeiten für Beratungen (wiederkehrend und Ausnahmen wie Urlaub).
- Stellt die Beratungsdauer und optional einen Puffer zwischen Terminen selbst ein.
- Verbindet den eigenen Google-Kalender.
- Sieht nur die eigenen Beratungen und die zugehörigen Leads.
- Trägt nach der Beratung das Ergebnis ein und ob ein Tattoo-Termin daraus wurde (inkl. Betrag und Datum).

## Kernfunktionen

### 1. Lead-Eingang (Meta)
- Webhook für `leadgen`-Events (Signatur prüfen), danach Lead-Details per Graph API abrufen.
- Idempotent: Jeder Lead (Meta-Lead-ID) wird nur einmal angelegt.
- Telefonnummer ins internationale Format (E.164) normalisieren, ungültige Nummern markieren.
- Kampagne, Anzeigengruppe und Anzeige am Lead mitspeichern (für spätere Auswertung der Kosten pro Lead).

### 2. Automatische WhatsApp-Erstansprache
- WhatsApp Cloud API (eigener WhatsApp-Business-Account nur für dieses Projekt). Eigene Nummer nur für NEEDL, getrennt von der Hauptnummer des Studios; Coexistence mit der WhatsApp-Business-App prüfen wir erst, wenn NEEDL Tech-Anbieter ist (Entscheidung vom 08.11.2026).
- Erstkontakt nur mit vorab von Meta genehmigten Templates. Freie Nachrichten nur im 24-Stunden-Fenster nach Antwort des Kunden.
- Ablauf nach dem Lead-Formular (Entscheidung vom 11.11.2026): 1. Erstkontakt per Template sofort (optional mit Ruhezeit, z. B. 21–8 Uhr). 2. Beliebig viele weitere Erstnachrichten per Template, jeweils zur nächsten Sendezeit – immer, auch wenn der Kunde schon geantwortet hat. Der Bot übernimmt erst, wenn die letzte Erstnachricht verschickt ist. 3. Ohne Antwort folgt das Nachfassen, gerechnet ab der letzten Erstnachricht.
- Das Formular muss eine Einwilligung für den WhatsApp-Kontakt enthalten, die am Lead gespeichert wird (Zeitstempel und Wortlaut).
- Nach Ablauf des 24-Stunden-Fensters schreibt das Team einen Kunden aus dem Chat mit einer genehmigten Nachfass-Vorlage wieder an; eine eigene Kategorie „Wieder anschreiben“ gibt es nicht (Entscheidung vom 06.12.2026).
- Erinnerungen vor dem Termin (z. B. 24 h und 2 h vorher) per Template.
- Eingehende und ausgehende Nachrichten werden pro Lead gespeichert.

### 3. Chatbot-Schnittstelle (Bot selbst ist außerhalb des Projekts)
Der spätere Bot spricht mit der App über eine geschützte API (API-Key):
- Verfügbare Beratungszeiträume abfragen.
- Einen Termin für einen Lead buchen. Das Backend entscheidet fair, welcher Tätowierer den Termin bekommt.
- Eine strukturierte Zusammenfassung der Tattoo-Idee am Lead speichern: Motiv, Körperstelle, Größe, Stil, Farbe oder schwarz-grau, Cover-up ja/nein, Referenzbilder, Zeitrahmen, Sonstiges.
- Termin umbuchen oder absagen.
Die Zusammenfassung erscheint am Lead in der App UND im Beschreibungsfeld des Kalendereintrags.

### 4. Verfügbarkeit und Buchung
- Verfügbare Zeiten aus den Verfügbarkeitsregeln des Tätowierers MINUS belegte Zeiten im Google Kalender (Free/Busy über alle Kalender der Person).
- Beratungstermine und Tattoo-Termine werden in einen eigenen Kalender "Studio-Termine" des Tätowierers geschrieben (wird beim Verbinden automatisch angelegt).
- Buchung transaktional und gegen Doppelbuchung gesichert (Lock oder Transaktion), erst DB, dann Kalender-Event, bei Fehler sauber zurückrollen.

### 5. Faire Verteilung mit einstellbaren Anteilen
- Admin-Ansicht: automatisch erzeugte Liste aller aktiven Tätowierer, daneben jeweils ein Soll-Anteil in Prozent. Die Summe wird automatisch auf 100 % normiert. Tätowierer, die seltener da sind, bekommen einen kleineren Anteil.
- Auswertungszeitraum einstellbar (Standard: rollierend 4 Wochen).
- Algorithmus pro neuem Termin: Unter allen Tätowierern, die zum gewünschten Zeitpunkt frei sind, gewinnt die Person mit dem größten Rückstand (Soll-Anteil mal Gesamtzahl der Termine im Zeitraum minus eigene bisherige Termine). Bei Gleichstand: Zufall oder die Person mit dem ältesten letzten Termin.
- Die Logik liegt in einem eigenen, gut getesteten Modul (Unit-Tests mit mehreren Szenarien).
- Später (nicht jetzt): Gewichtung nach Stil und Spezialisierung.

### 6. Kundenübersicht und Kalender in der App
- Leadliste mit Status, Filter und Suche.
- Eigener Kalender in der App (Tag, Woche), zeigt Beratungstermine, Admin sieht alle, Tätowierer die eigenen.
- Lead-Detailseite: Kontaktdaten, Chatverlauf, Tattoo-Zusammenfassung, Termine, Notizen.

### 7. Umsatz-Tracking
- Nach der Beratung trägt der Tätowierer ein: Beratung stattgefunden / No-Show / abgesagt, und ob ein Tattoo-Termin daraus wurde.
- Hat ein Tätowierer eine offene Beratung, die mindestens 7 Tage zurückliegt, oder 5 offene Beratungen, erscheint beim Öffnen der App ein Hinweis mit Knopf zu seinen offenen Beratungen (Entscheidung vom 26.12.2026).
- Follow-up (Kunde überlegt noch): Am gewählten Tag Erinnerung; abgeschlossen wird es nur mit einem Ergebnis – Kunde erreicht ja/nein, dann Tattoo-Termin (wie bei der Beratung), kein Tattoo oder nochmal nachfassen mit neuem Tag. Jedes Follow-up wird am Kunden gespeichert (Entscheidung vom 16.11.2026).
- Für Tattoo-Termine: Datum, geplanter Preis und Anzahlung (manuell). Nach dem Termin: erschienen ja/nein und Endpreis. Umsatz = Endpreis; nach einem No-Show zählt die Anzahlung als Umsatz, auch für die Provision; bei einer Absage wählt der Tätowierer, ob die Anzahlung einbehalten wird (dann zählt sie ebenso). Preise gelten immer pro Sitzung. Eine Monatsrechnung lässt sich erst erstellen, wenn bei allen Tattoo-Terminen des Monats Erscheinen und Endpreis eingetragen sind (Entscheidungen vom 08.11.2026).
- Auswertung für den Admin: Leads, gebuchte Beratungen, stattgefundene Beratungen, Tattoo-Abschlüsse, Umsatz, je Zeitraum, Kampagne und Tätowierer.
- Später: Werbekosten aus Meta importieren (Kosten pro Lead, ROI) und Abschlüsse an Meta zurückmelden (Conversions API).

### 8. Kampagnen, Kundenkarte, Nachrichten, Bestellliste (Umbau, Entscheidungen vom 18.12.2026)
- Erst lokal auf dem Arbeitszweig bauen und testen; nichts nach `main` oder auf den Server, bis der Studio-Inhaber es freigibt.
- **Menü:** Hauptmenü links (Übersicht, Kalender, Beratungen, Chats, Kontakte, Kampagnen, Nachrichten, Bestellliste, Auswertung, Team, Content, Einstellungen, Betreiber). Kampagnen sind ein Unterpunkt mit eigener Seite je Kampagne; deren Untermenü steht links direkt neben dem Hauptmenü (Übersicht, Leads, Anrufliste, Nachrichten, Bot, Fairness, Einstellungen). Leads und Anrufliste gibt es nur je Kampagne (nur für den Admin); unter „Kontakte“ stehen Personen mit gebuchter Beratung oder gebuchtem Tattoo-Termin und alle von Hand angelegten, mit dem Umschalter „Auch Leads“ alle (Entscheidung vom 22.12.2026). Die Kundenseite hat ein eigenes Untermenü: Übersicht (Kundenkarte, Termine, Kontaktdaten, Notizen), Kontakt (Chat, Tattoo-Idee, Fotos), Bearbeiten (Entscheidungen vom 21.12.2026).
- **Kampagnen:** Mehrere Kampagnen laufen gleichzeitig über eine WhatsApp-Nummer. Ein Lead gehört über sein Meta-Lead-Formular zu genau einer Kampagne. Pro Kampagne: Erstnachrichten, Sprachnachricht nach Antwort, Nachfassen, Erinnerungen vor und Nachrichten nach der Beratung, Bot-Zusatzwissen, Fairness-Anteile (es zählen nur Termine dieser Kampagne), Auswertung. Neue Kampagne als Kopie einer bestehenden anlegen. Studio-weit nur die Studio-Informationen.
- Alle bisherigen Daten gehören zur Kampagne „Gewinnspiel“. Manuell angelegte Kontakte gehören zu „Ohne Kampagne“; dort gibt es keine Fairness.
- **Kontakt und Anfrage:** Eine Person ist ein Kontakt; jede Formular-Anfrage ist eine Anfrage in ihrer Kampagne. Kundenkarte: Interesse an weiteren Tattoos, Stil (von Hand, mit Vorschlag aus der Tattoo-Idee), alle Termine, Umsatz gesamt, Lieblings-Tätowierer, Gruppen, Herkunft, Fotos, Instagram.
- **Nachrichten (außerhalb der Kampagnen):** Gruppen (von Hand und automatisch über Filter), Broadcasts nur an Kunden (die Einwilligung holt das Studio vor Ort ein), Automationen wie „30 Tage nach dem Tattoo: wie ist es abgeheilt?“.
- **Sonderfälle (Entscheidungen vom 19.12.2026):** Fragt ein Kontakt mit mindestens einem Termin über eine Kampagne erneut an, gibt es keine Erstnachrichten und keinen Bot; der zuständige Tätowierer (sonst der Admin) wird benachrichtigt und klärt es selbst. Wer nur angefragt hatte (auch nach Abmeldung), wird nach einem neuen Formular wieder angeschrieben; offene Erstnachrichten der älteren Anfrage entfallen. Broadcasts und Automationen zählen nicht ins Tageslimit.
- **Bestellliste:** Häufige Artikel zum Antippen und freie Einträge; alle dürfen anlegen, jeder löscht nur die eigenen, nur der Admin hakt ab. Später: Benachrichtigung an den Inhaber, automatische Bestellungen.

## Lead-Status (Vorschlag)
`neu` → `kontaktiert` → `im_chat` → `termin_gebucht` → `beratung_erfolgt` → `tattoo_gebucht` | `kein_tattoo` | `no_show` | `abgesagt` | `keine_antwort` | `ungueltig`

## Datenmodell (Grobentwurf)
User (Rolle), TattooerProfile (Google-Verbindung, Beratungsdauer, Puffer), AvailabilityRule und AvailabilityException, Lead (Quelle, Kampagne, Einwilligung, Status, Tattoo-Zusammenfassung), Message, Consultation (Lead, Tätowierer, Start, Ende, Kalender-Event-ID, Ergebnis), TattooBooking (Consultation, Datum, Betrag), FairnessConfig (Zeitraum) und FairnessShare (Tätowierer, Anteil).

## Technische Leitplanken
- Vorschlag: TypeScript durchgängig, Next.js (App Router) mit PostgreSQL und Prisma, Hintergrundjobs für Erinnerungen und Retries. Alternativen sind in Ordnung, wenn sie begründet werden.
- Hosting in der EU (DSGVO).
- Secrets: Grundlagen (Datenbank, Anmelde-Geheimnis, Verschlüsselungs-Schlüssel, Google-Login, Anthropic, Push) nur in Umgebungsvariablen. Zugänge von TeamUp, WhatsApp und Meta pflegt der Betreiber in der App (Betreiber → Zugänge): verschlüsselt gespeichert (AES-256-GCM), nie wieder angezeigt, Änderungen protokolliert, .env als Rückfall (Entscheidung vom 07.11.2026). Google-Refresh-Tokens verschlüsselt speichern.
- Alle Webhooks: Signatur prüfen, idempotent verarbeiten, Fehler protokollieren, Retries.
- Zeitzone: Europe/Berlin, in der Datenbank UTC speichern. Sommer-/Winterzeit in Tests abdecken.
- Tests für Fairness-Logik, Slot-Berechnung und Webhook-Idempotenz sind Pflicht.

## Datenschutz (DSGVO)
- Einwilligung für WhatsApp-Kontakt speichern. Löschkonzept: Leads ohne Beratung/Termin werden 10 Monate nach der letzten Aktivität automatisch gelöscht (Entscheidung vom 07.11.2026); einzelne Leads löscht der Admin von Hand.
- Beratungsformen: vor Ort und telefonisch, in den Einstellungen pflegbar; Beratung kostenlos (Entscheidung vom 06.11.2026).
- Auftragsverarbeitungsverträge mit Google (Workspace), Meta und dem Hosting-Anbieter.
- Kalendereinträge enthalten Kundendaten: Zugriff nur für den zuständigen Tätowierer und den Admin. Im NEEDL-Kalender sehen Tätowierer auch die Termine der anderen, damit die Plätze im Studio nicht überbucht werden – aber nur Art, Zeit und Person, ohne Kundendaten (Entscheidung vom 12.11.2026).
- Referenzbilder von Kunden sicher speichern (privater Speicher, keine öffentlichen Links).

## Phasen

1. **Fundament:** Projekt-Setup, Datenbank, Login (Admin/Tätowierer), Tätowierer-Verwaltung, Lead-Eingang per Meta-Webhook, Leadliste.
2. **Termine:** Verfügbarkeiten, Beratungsdauer, Google-Kalender-Anbindung (Free/Busy und Event schreiben), Fairness-Verteilung mit Admin-Einstellung, App-Kalender.
3. **WhatsApp und Bot-Schnittstelle:** Templates, Erstansprache, Erinnerungen, Chatverlauf, API für den späteren Chatbot (Slots, Buchen, Zusammenfassung speichern).
4. **Auswertung:** Beratungsergebnis, Tattoo-Abschluss und Umsatz, Dashboard für den Admin.

Nach jeder Phase lauffähigen Stand liefern, bevor die nächste beginnt.

## Spätere Ideen (nicht jetzt umsetzen)
- Echte dritte Rolle „Betreiber“ über mehrere Studios hinweg (erst bei Umbau auf mehrere Studios pro Installation).
- Ad-Budget bei Meta automatisch drosseln, wenn alle Slots belegt sind.
- Verteilung nach Stil und Spezialisierung.
- Meta-Kosten importieren (ROI) und Conversions API.
- Warteliste, wenn keine Slots frei sind.

## Offene Punkte
- **Cashback-Programm mit Wallet-Karte (To-do vom 28.12.2026, größerer Umbau):** Das Studio schickt dem Kunden einen Link (z. B. per WhatsApp), über den er sich für das Programm registriert; danach erscheint in seiner Apple bzw. Google Wallet eine Cashback-Karte. Aussehen pflegt das Studio selbst: Farbe, Logo, Studioname. Das Studio stellt ein, wie viel Prozent Cashback registrierte Kunden auf ihre Tattoo-Umsätze bekommen; das Guthaben wird am Kunden gespeichert, sammelt sich über seine Termine an und lässt sich bei einem späteren Tattoo einlösen. Drei Stufen (Bronze, Silber, Gold) mit steigendem Prozentsatz für treuere Kunden. Vor dem Bau klären: Stufen-Kriterien (Umsatz oder Anzahl Termine), Einlösen (ganz oder teilweise, Verfall), Wallet-Zugänge (Apple-Entwicklerkonto für Pass-Zertifikat, Google Wallet API) und steuerliche Behandlung.
- NEEDL als Meta-Tech-Anbieter: Website, Unternehmensverifizierung und „Mit Facebook verbinden“ (WhatsApp) sind erledigt (Stand 28.12.2026). Offen: App-Prüfung für whatsapp_business_messaging und whatsapp_business_management (zwei Videos aus der Instanz me.needl-booker.de mit der Meta-Testnummer, danach „App-Review starten“), anschließend Embedded Signup für Leads. Bis dahin: Leads über Partner-Freigabe der Studio-Seite, WhatsApp über das Portfolio des Studios.
- Texte der WhatsApp-Templates und Einwilligungstext im Formular.

## Arbeitsweise für Claude Code
- Vor größeren Schritten kurz den Plan nennen und auf Rückfragen hinweisen, statt bei Unklarheit zu raten.
- Kleine, überprüfbare Schritte, regelmäßig committen.
- Entscheidungen aus diesem Dokument nicht ohne Rücksprache ändern.
