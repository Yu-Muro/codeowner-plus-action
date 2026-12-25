# Codeowner Plus

[日本語](../JA/README.md) | [Español](../ES/README.md) | [简体中文](../CN/README.md) | [한국어](../KO/README.md) | [Deutsch](../DE/README.md)

Una GitHub Action que conserva las revisiones de los propietarios del código y añade revisores sin duplicados. Por defecto, el objetivo es un propietario del código y dos revisores adicionales, excluyendo al autor del PR.

Está escrita en TypeScript e incluye JavaScript compilado. No es necesario hacer checkout ni instalar dependencias en el flujo que la utiliza.

> Versión aún no publicada. Sustituye `example-org` y `<full-commit-sha>` por el propietario del repositorio y el SHA completo de un commit verificado. Todavía no se han publicado etiquetas de versión.

## Ejemplo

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

Con `pull_request_target`, no hagas checkout ni ejecutes código del PR. La Action solo utiliza los datos del evento y la API de GitHub. Define los candidatos y la configuración en un workflow de confianza; no los obtengas del texto del PR ni de otras entradas externas.

## Propietarios del código

Especifica al menos una de estas opciones. Si se indican ambas, se combinan los candidatos.

- `code-owner-reviewers`: nombres de usuario de los propietarios del código.
- `code-owner-team`: equipo con formato `example-org/example-team`; sus miembros se consultan mediante la API.

La Action no interpreta los patrones de CODEOWNERS ni determina la propiedad de cada archivo modificado. Debes mantener los candidatos alineados con los propietarios de los archivos afectados. Si utilizas un equipo, se recomienda declarar ese mismo equipo en CODEOWNERS.

Consultar el equipo requiere permiso de lectura de los miembros de la organización. No se presupone que el `GITHUB_TOKEN` habitual sea suficiente. Si es necesario, proporciona en `token` un token de GitHub App con escritura en Pull requests del repositorio y lectura de Members de la organización. Una lista de usuarios no requiere consultar el equipo. La consulta de colaboradores utiliza el permiso de lectura de Metadata del repositorio para tokens de GitHub App y tokens de acceso detallados. Los resultados se almacenan por usuario durante cada ejecución.

## Modos de selección

### native (predeterminado)

Espera hasta que un propietario configurado tenga una solicitud de revisión o una revisión enviada válida. Si solo ha enviado una revisión `COMMENTED` de confianza y ya no tiene una solicitud pendiente, primero espera la asignación nativa hasta que transcurra `wait-seconds` y solo entonces vuelve a solicitarle revisión como alternativa. Después elige al azar los revisores adicionales que falten sin duplicar los existentes. Una solicitud a un usuario ajeno al grupo de propietarios no cuenta como asignación de propietario.

El caso previsto es un equipo en CODEOWNERS cuya asignación automática de GitHub esté configurada para un miembro. Esa configuración también afecta a otros repositorios que compartan el equipo. La Action no cambia la configuración del equipo ni los requisitos de aprobación de las ramas.

Si no se asignan suficientes propietarios aptos, por ejemplo porque todos están Busy, la ejecución falla al agotarse la espera sin añadir solicitudes.

### direct

Con `mode: direct`, selecciona del grupo configurado los propietarios que falten y después los revisores adicionales, sin esperar la asignación de GitHub.

No elimina solicitudes existentes ni reduce a una sola persona las solicitudes que GitHub haya enviado a varios usuarios de CODEOWNERS. GitHub sigue determinando si se cumple el requisito de aprobación de propietarios. Este modo no comprueba el estado Busy ni si los candidatos han contribuido commits al PR.

## Reejecuciones y revisiones existentes

- No elimina ni sustituye solicitudes de revisión existentes.
- Las revisiones con relación `OWNER`, `MEMBER` o `COLLABORATOR` son de confianza. Para otras relaciones se consulta si el usuario es colaborador del repositorio: HTTP 204 incluye la revisión, HTTP 404 la excluye y otros errores detienen la ejecución antes de enviar solicitudes. Esto permite reconocer membresías privadas sin confiar en todos los colaboradores externos de código. `APPROVED` y `CHANGES_REQUESTED` cuentan para el mínimo de propietarios y el total; `COMMENTED` solo para el total. En ambos modos se puede volver a solicitar revisión a un propietario que solo haya comentado. No cuentan `DISMISSED`, `PENDING` ni las revisiones de bots.
- Excluye al autor del PR y a los revisores existentes; elimina duplicados sin distinguir mayúsculas de minúsculas.
- Los recuentos representan un mínimo de propietarios y un objetivo total. Por defecto, son tres personas con al menos un propietario. El grupo adicional puede incluir a otros propietarios.
- Las asignaciones manuales cuentan para el total. Si ya se supera el objetivo, se conservan.
- No registra eliminaciones manuales: una persona eliminada puede volver a seleccionarse al reejecutar.
- Serializa las ejecuciones con `concurrency`, como en el ejemplo. Esto no evita por completo cambios simultáneos de otras Actions o de personas.
- Omite los PR en borrador o cerrados según el estado actual obtenido de la API.

## Entradas

Los nombres de usuario se separan con comas, espacios o saltos de línea. El prefijo `@` es opcional.

| Entrada                     | Valor predeterminado | Descripción                                                       |
| --------------------------- | -------------------- | ----------------------------------------------------------------- |
| `token`                     | `github.token`       | Token de acceso a la API                                          |
| `code-owner-reviewers`      | Ninguno              | Propietarios; se requiere una lista o un equipo                   |
| `code-owner-team`           | Ninguno              | Equipo de la misma organización que el repositorio                |
| `reviewers`                 | Ninguno              | Candidatos adicionales; opcional si el recuento adicional es cero |
| `code-owner-count`          | `1`                  | Mínimo de propietarios                                            |
| `additional-reviewer-count` | `2`                  | Número de plazas adicionales                                      |
| `mode`                      | `native`             | `native` o `direct`                                               |
| `wait-seconds`              | `60`                 | Espera en native, entre 0 y 300 segundos                          |
| `dry-run`                   | `false`              | Si es `true`, muestra el plan sin enviar solicitudes              |

El objetivo total no debe superar 15 personas. La falta de candidatos, los errores de API y el tiempo de espera agotado hacen fallar la ejecución. La falta de candidatos se detecta antes de enviar solicitudes.

## Salidas

| Salida                 | Descripción                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------ |
| `code-owner-reviewers` | Array JSON de todos los propietarios reconocidos o recién seleccionados, incluidos los que superan el mínimo |
| `additional-reviewers` | Array JSON de revisores adicionales seleccionados en esta ejecución                                          |
| `requested-reviewers`  | Array JSON de nuevas solicitudes; con dry-run, las previstas                                                 |
| `status`               | `requested`, `planned`, `unchanged` o `skipped`                                                              |

Las salidas contienen nombres de usuario. Los registros normales de la Action solo muestran el estado y los recuentos, sin tokens ni cuerpos de respuestas de la API.

## Desarrollo

Requiere Node.js 24 o posterior y la versión de pnpm indicada en `packageManager` de `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm run lint:ci
pnpm run check
pnpm test
pnpm run build
```

Biome se utiliza como formatter y linter. `pnpm run format` aplica el formato; `pnpm run lint:fix` aplica el formato y las correcciones disponibles.

`src/` y los tests están escritos en TypeScript. `dist/` contiene el JavaScript distribuido: vuelve a compilarlo y guárdalo junto al código fuente al realizar cambios. No hay dependencias de paquetes externos en tiempo de ejecución. CI comprueba formato, lint, tipos, tests, compilación y diferencias del JavaScript distribuido.

Los tests simulan la API y no envían solicitudes reales. Antes del primer lanzamiento, verifica en un repositorio de prueba la asignación native, los permisos de GitHub App y los PR de forks y bots.

## Licencia

MIT. Consulta [LICENSE](../../LICENSE).
