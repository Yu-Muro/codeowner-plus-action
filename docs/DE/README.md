# Codeowner Plus

[日本語](../JA/README.md) | [Español](../ES/README.md) | [简体中文](../CN/README.md) | [한국어](../KO/README.md) | [Deutsch](../DE/README.md)

Eine GitHub Action, die Reviews von Codeverantwortlichen beibehält und zusätzliche Reviewer ohne Duplikate auswählt. Das Standardziel ist eine codeverantwortliche Person plus zwei weitere Reviewer. Der PR-Autor wird ausgeschlossen.

Die Action ist in TypeScript geschrieben und enthält kompiliertes JavaScript. Der aufrufende Workflow benötigt weder einen Checkout noch die Installation von Abhängigkeiten.

> Noch nicht veröffentlicht. Ersetze `example-org` und `<full-commit-sha>` durch den Repository-Eigentümer und den vollständigen SHA eines geprüften Commits. Es wurden noch keine Versions-Tags veröffentlicht.

## Beispiel

```yaml
name: Assign reviewers
on:
  pull_request_target:
    types: [opened, ready_for_review]

permissions: {}

concurrency:
  group: codeowner-plus-${{ github.event.pull_request.number }}
  cancel-in-progress: false

jobs:
  assign:
    if: ${{ !github.event.pull_request.draft }}
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: write
    steps:
      - uses: example-org/codeowner-plus-action@<full-commit-sha>
        id: reviewers
        with:
          code-owner-reviewers: example-owner-a, example-owner-b
          reviewers: example-reviewer-a, example-reviewer-b, example-owner-a
          additional-reviewer-count: "2"
```

Bei `pull_request_target` darf kein Code aus dem PR ausgecheckt oder ausgeführt werden. Diese Action verwendet ausschließlich Ereignisdaten und die GitHub-API. Definiere Kandidaten und Einstellungen in einem vertrauenswürdigen Workflow, nicht über den PR-Text oder andere externe Eingaben.

## Codeverantwortliche angeben

Gib mindestens eine der folgenden Optionen an. Werden beide angegeben, werden die Kandidaten zusammengeführt.

- `code-owner-reviewers`: Benutzernamen der codeverantwortlichen Kandidaten.
- `code-owner-team`: Team im Format `example-org/example-team`; seine Mitglieder werden über die API abgefragt.

Die Action wertet keine CODEOWNERS-Muster aus und bestimmt nicht die Zuständigkeit für einzelne geänderte Dateien. Du musst sicherstellen, dass die Kandidaten den Codeverantwortlichen der betroffenen Dateien entsprechen. Bei einem Team empfiehlt es sich, dieses Team selbst in CODEOWNERS einzutragen.

Die Teamabfrage benötigt Leserechte für Organisationsmitglieder. Es wird nicht vorausgesetzt, dass der übliche `GITHUB_TOKEN` dafür ausreicht. Übergib bei Bedarf über `token` etwa ein GitHub-App-Token mit Schreibrechten für Pull requests im Repository und Leserechten für Members in der Organisation. Bei einer Benutzernamenliste erfolgt keine Teamabfrage. Für die Kollaboratorenabfrage verwenden GitHub-App-Tokens und detaillierte Zugriffstokens die Repository-Berechtigung Metadata (Lesen). Ergebnisse werden während eines Laufs pro Benutzer zwischengespeichert.

## Auswahlmodi

### native (Standard)

Wartet, bis eine konfigurierte codeverantwortliche Person eine Review-Anfrage oder ein gültiges abgegebenes Review hat. Liegt nur ein vertrauenswürdiges `COMMENTED`-Review ohne ausstehende Anfrage vor, wartet die Action zunächst bis zum Ablauf von `wait-seconds` auf die native Zuweisung und fragt diese Person erst danach als Rückfalloption erneut an. Anschließend werden fehlende zusätzliche Reviewer ohne Duplikate zufällig ausgewählt. Eine Anfrage an eine Person außerhalb des konfigurierten Kreises zählt nicht als Zuweisung eines Codeverantwortlichen.

Vorgesehen ist ein Team in CODEOWNERS, dessen automatische GitHub-Zuweisung auf eine Person eingestellt ist. Diese Teameinstellung wirkt sich auch auf andere Repositories aus, die dasselbe Team nutzen. Die Action ändert weder Teameinstellungen noch Genehmigungsanforderungen für Branches.

Werden nicht genügend geeignete Personen zugewiesen, etwa weil alle den Status Busy haben, schlägt der Lauf nach Ablauf der Wartezeit fehl, ohne Anfragen hinzuzufügen.

### direct

Mit `mode: direct` werden zuerst fehlende Codeverantwortliche aus dem Kandidatenkreis ausgewählt und danach zusätzliche Reviewer. Die Action wartet nicht auf GitHubs automatische Zuweisung.

Auch dieser Modus löscht keine bestehenden Anfragen. Er reduziert nicht die Anfragen, die GitHub bereits an mehrere Personen aus CODEOWNERS gesendet hat, auf eine Person. Ob die Genehmigungsanforderung für Codeverantwortliche erfüllt ist, entscheiden weiterhin GitHubs Regeln. Busy-Status und Commit-Beiträge zum PR werden nicht geprüft.

## Erneute Ausführung und bestehende Reviews

- Bestehende Review-Anfragen werden weder gelöscht noch ersetzt.
- Reviews mit der Zuordnung `OWNER`, `MEMBER` oder `COLLABORATOR` gelten als vertrauenswürdig. Bei anderen Zuordnungen prüft die API, ob die Person Repository-Kollaborator ist: HTTP 204 zählt das Review, HTTP 404 schließt es aus; andere Fehler stoppen den Lauf vor dem Senden von Anfragen. So werden private Organisationsmitgliedschaften erkannt, ohne allen externen Beitragenden zu vertrauen. `APPROVED` und `CHANGES_REQUESTED` zählen für die Mindestanzahl an Codeverantwortlichen und die Gesamtzahl; `COMMENTED` nur für die Gesamtzahl. In beiden Modi können Personen, die nur kommentiert haben, erneut angefragt werden. `DISMISSED`, `PENDING` und Bot-Reviews zählen nicht.
- Der PR-Autor und vorhandene Reviewer werden ausgeschlossen. Duplikate werden ohne Beachtung der Groß- und Kleinschreibung entfernt.
- Die Zahlen bestimmen eine Mindestanzahl an Codeverantwortlichen und eine Zielgesamtzahl. Standardmäßig sind es drei Personen, darunter mindestens eine codeverantwortliche Person. Weitere Codeverantwortliche dürfen im zusätzlichen Kandidatenkreis enthalten sein.
- Manuell hinzugefügte Reviewer zählen zur Gesamtzahl. Liegt die vorhandene Anzahl über dem Ziel, bleibt sie erhalten.
- Manuelle Entfernungen werden nicht gespeichert. Eine entfernte Person kann bei erneuter Ausführung wieder ausgewählt werden.
- Serialisiere Läufe mit `concurrency` wie im Beispiel. Gleichzeitige Änderungen durch andere Actions oder Personen werden dadurch nicht vollständig verhindert.
- Entwürfe und geschlossene PRs werden anhand des aktuellen API-Status übersprungen.

## Eingaben

Benutzernamen können durch Kommas, Leerraum oder Zeilenumbrüche getrennt werden. Ein führendes `@` ist optional.

| Eingabe                     | Standard       | Beschreibung                                                     |
| --------------------------- | -------------- | ---------------------------------------------------------------- |
| `token`                     | `github.token` | Token für API-Zugriff                                            |
| `code-owner-reviewers`      | Keiner         | Codeverantwortliche; Liste oder Team erforderlich                |
| `code-owner-team`           | Keiner         | Team aus derselben Organisation wie das Repository               |
| `reviewers`                 | Keiner         | Zusätzliche Kandidaten; bei null zusätzlichen Reviewern optional |
| `code-owner-count`          | `1`            | Mindestanzahl an Codeverantwortlichen                            |
| `additional-reviewer-count` | `2`            | Anzahl zusätzlicher Plätze                                       |
| `mode`                      | `native`       | `native` oder `direct`                                           |
| `wait-seconds`              | `60`           | Wartezeit für native, 0 bis 300 Sekunden                         |
| `dry-run`                   | `false`        | Bei `true` nur den Plan ausgeben, ohne Anfragen zu senden        |

Die Zielgesamtzahl darf 15 Personen nicht überschreiten. Fehlende Kandidaten, API-Fehler und Zeitüberschreitungen führen zum Fehlschlag. Fehlende Kandidaten werden vor dem Senden von Anfragen erkannt.

## Ausgaben

| Ausgabe                | Beschreibung                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------- |
| `code-owner-reviewers` | JSON-Array aller erkannten oder neu ausgewählten Codeverantwortlichen, auch über die Mindestanzahl hinaus |
| `additional-reviewers` | JSON-Array der in diesem Lauf neu ausgewählten zusätzlichen Reviewer                                      |
| `requested-reviewers`  | JSON-Array neuer Review-Anfragen; bei dry-run die geplanten Anfragen                                      |
| `status`               | `requested`, `planned`, `unchanged` oder `skipped`                                                        |

Ausgaben enthalten Benutzernamen. Die normalen Logs der Action enthalten nur Status und Anzahl, keine Tokens oder API-Antworttexte.

## Entwicklung

Erforderlich sind Node.js 24 oder neuer und die in `packageManager` in `package.json` angegebene pnpm-Version.

```sh
pnpm install --frozen-lockfile
pnpm run lint:ci
pnpm run check
pnpm test
pnpm run build
```

Biome wird als Formatter und Linter verwendet. `pnpm run format` formatiert den Code; `pnpm run lint:fix` formatiert und wendet verfügbare Korrekturen an.

`src/` und die Tests sind in TypeScript geschrieben. `dist/` enthält das ausgelieferte JavaScript: Bei Änderungen neu kompilieren und zusammen mit dem Quellcode verwalten. Zur Laufzeit gibt es keine externen Paketabhängigkeiten. CI prüft Formatierung, Lint, Typen, Tests, Build und Abweichungen im ausgelieferten JavaScript.

Die Tests simulieren die API und senden keine echten Review-Anfragen. Prüfe vor der ersten Veröffentlichung in einem Test-Repository die native Zuweisung, GitHub-App-Berechtigungen sowie PRs von Forks und Bots.

## Lizenz

MIT. Siehe [LICENSE](../../LICENSE).
