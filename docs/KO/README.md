# Codeowner Plus

[日本語](../JA/README.md) | [Español](../ES/README.md) | [简体中文](../CN/README.md) | [한국어](../KO/README.md) | [Deutsch](../DE/README.md)

코드 소유자의 리뷰를 유지하면서 중복 없이 추가 리뷰어를 선택하는 GitHub Action입니다. 기본 목표는 코드 소유자 1명과 추가 리뷰어 2명이며, PR 작성자는 제외합니다.

TypeScript로 구현했으며 빌드된 JavaScript를 포함합니다. 사용하는 워크플로에서 체크아웃하거나 의존성을 설치할 필요가 없습니다.

> 아직 릴리스되지 않았습니다. `example-org`와 `<full-commit-sha>`를 사용할 저장소의 소유자와 검증된 커밋의 전체 SHA로 바꿔 주세요. 버전 태그는 아직 공개하지 않았습니다.

## 사용 예시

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

`pull_request_target`을 사용할 때 PR 코드를 체크아웃하거나 실행하지 마세요. 이 Action은 이벤트 정보와 GitHub API만 사용합니다. 후보와 설정은 신뢰할 수 있는 워크플로에서 정의하고, PR 본문 등 외부 입력을 사용하지 마세요.

## 코드 소유자 지정

다음 중 하나 이상을 지정합니다. 둘 다 지정하면 후보를 합칩니다.

- `code-owner-reviewers`: 코드 소유자 후보의 사용자 이름.
- `code-owner-team`: `example-org/example-team` 형식의 팀. API로 구성원을 조회합니다.

이 Action은 CODEOWNERS 패턴을 해석하거나 변경된 파일별 소유자를 판별하지 않습니다. 대상 파일의 코드 소유자와 후보가 일치하도록 사용자가 관리해야 합니다. 팀을 사용하는 경우 해당 팀 자체를 CODEOWNERS에 지정하는 구성을 권장합니다.

팀 조회에는 조직 구성원 읽기 권한이 필요합니다. 일반적인 `GITHUB_TOKEN`만으로 조회할 수 있다고 가정하지 않습니다. 필요하면 저장소의 Pull requests 쓰기 권한과 조직의 Members 읽기 권한을 가진 GitHub App 토큰 등을 `token`에 전달하세요. 사용자 이름 목록을 지정하면 팀을 조회하지 않습니다. GitHub App 및 세분화된 토큰으로 저장소 협업자를 조회하려면 저장소 Metadata 읽기 권한을 사용합니다. 조회 결과는 실행 중 사용자별로 캐시합니다.

## 선택 방식

### native (기본값)

설정한 코드 소유자에게 리뷰가 요청되었거나 유효한 리뷰가 제출될 때까지 기다립니다. 신뢰할 수 있는 소유자가 `COMMENTED` 리뷰만 제출했고 요청이 남아 있지 않으면, 먼저 `wait-seconds`까지 자동 할당을 기다린 뒤, 대기 시간이 끝난 경우에만 대안으로 해당 소유자에게 다시 요청합니다. 이후 기존 리뷰어와 중복되지 않도록 부족한 추가 리뷰어를 무작위로 선택합니다. 소유자 후보가 아닌 사용자에게 보낸 요청만으로는 소유자 할당이 끝났다고 판단하지 않습니다.

CODEOWNERS에 팀을 지정하고 GitHub 팀의 자동 할당 인원을 1명으로 설정하는 구성을 전제로 합니다. 팀 설정은 같은 팀을 사용하는 다른 저장소에도 영향을 줍니다. 이 Action은 팀 설정이나 브랜치의 승인 요건을 변경하지 않습니다.

모두 Busy 상태인 경우처럼 적격한 리뷰어가 충분히 할당되지 않으면 대기 시간 초과로 실패하며, 리뷰 요청을 추가하지 않습니다.

### direct

`mode: direct`를 설정하면 후보에서 부족한 코드 소유자를 먼저 선택한 뒤 추가 리뷰어를 선택합니다. GitHub의 자동 할당을 기다리지 않습니다.

이 모드도 기존 요청을 삭제하지 않습니다. GitHub가 CODEOWNERS의 여러 사용자에게 보낸 요청을 1명으로 줄이는 기능이 아닙니다. 코드 소유자 승인 요건의 충족 여부는 GitHub 규칙이 판단합니다. Busy 상태나 후보의 PR 커밋 참여 여부는 확인하지 않습니다.

## 재실행 및 기존 리뷰

- 기존 리뷰 요청을 삭제하거나 교체하지 않습니다.
- 관계가 `OWNER`, `MEMBER`, `COLLABORATOR`인 리뷰는 신뢰합니다. 그 밖의 관계는 API로 저장소 협업자인지 확인합니다. HTTP 204이면 포함하고, 404이면 제외하며, 다른 오류가 발생하면 요청을 보내기 전에 실행을 중단합니다. 이를 통해 모든 외부 기여자를 신뢰하지 않으면서 비공개 조직 구성원도 확인합니다. `APPROVED`와 `CHANGES_REQUESTED`는 소유자 인원과 전체 인원에, `COMMENTED`는 전체 인원에만 포함합니다. 두 모드 모두 댓글만 남긴 소유자에게 다시 요청할 수 있습니다. `DISMISSED`, `PENDING` 및 봇의 리뷰는 계산하지 않습니다.
- PR 작성자와 기존 리뷰어를 제외하고 대소문자를 구분하지 않고 중복을 제거합니다.
- 인원은 코드 소유자의 최소 인원과 전체 목표 인원을 뜻합니다. 기본값은 코드 소유자 1명 이상을 포함한 총 3명입니다. 추가 후보에 다른 코드 소유자를 포함해도 됩니다.
- 수동으로 추가한 리뷰어도 전체 인원에 포함합니다. 기존 인원이 목표를 초과하면 그대로 유지합니다.
- 수동으로 제거한 리뷰어를 기록하지 않습니다. 재실행 시 다시 선택될 수 있습니다.
- 예시의 `concurrency`로 실행을 직렬화하세요. 다른 Action이나 수동 작업의 동시 변경을 완전히 방지하지는 않습니다.
- API에서 조회한 최신 상태에 따라 초안 또는 닫힌 PR을 건너뜁니다.

## 입력

사용자 이름은 쉼표, 공백 또는 줄바꿈으로 구분합니다. 앞의 `@`는 생략할 수 있습니다.

| 입력                        | 기본값         | 설명                                         |
| --------------------------- | -------------- | -------------------------------------------- |
| `token`                     | `github.token` | API 접근 토큰                                |
| `code-owner-reviewers`      | 없음           | 코드 소유자 후보. 목록 또는 팀을 지정해야 함 |
| `code-owner-team`           | 없음           | 저장소와 같은 조직의 팀                      |
| `reviewers`                 | 없음           | 추가 후보. 추가 인원이 0명이면 생략 가능     |
| `code-owner-count`          | `1`            | 코드 소유자 최소 인원                        |
| `additional-reviewer-count` | `2`            | 코드 소유자 인원에 더할 인원                 |
| `mode`                      | `native`       | `native` 또는 `direct`                       |
| `wait-seconds`              | `60`           | native 대기 시간. 0~300초                    |
| `dry-run`                   | `false`        | `true`이면 요청 없이 선택 계획만 출력        |

목표 인원의 합계는 15명 이하여야 합니다. 후보 부족, API 오류, 대기 시간 초과는 실패로 처리합니다. 후보 부족은 리뷰 요청을 보내기 전에 확인합니다.

## 출력

| 출력                   | 설명                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------ |
| `code-owner-reviewers` | 최소 인원을 초과한 경우를 포함해 인식되거나 새로 선택된 모든 코드 소유자의 JSON 배열 |
| `additional-reviewers` | 이번 실행에서 새로 선택한 추가 리뷰어의 JSON 배열                                    |
| `requested-reviewers`  | 이번 실행에서 새로 요청한 사용자의 JSON 배열. dry-run이면 요청 예정 사용자           |
| `status`               | `requested`, `planned`, `unchanged`, `skipped`                                       |

출력에는 리뷰어의 사용자 이름이 포함됩니다. Action의 일반 로그에는 인원과 상태만 기록하며 토큰이나 API 응답 본문은 출력하지 않습니다.

## 개발

Node.js 24 이상과 `package.json`의 `packageManager`에 지정된 pnpm 버전을 사용합니다.

```sh
pnpm install --frozen-lockfile
pnpm run lint:ci
pnpm run check
pnpm test
pnpm run build
```

포맷터와 린터로 Biome을 사용합니다. `pnpm run format`으로 포맷을 적용하고, `pnpm run lint:fix`로 포맷과 적용 가능한 수정을 수행합니다.

`src/`와 테스트는 TypeScript로 작성합니다. `dist/`는 배포용 JavaScript이므로 변경할 때 다시 빌드하여 소스와 함께 관리하세요. 런타임 외부 패키지 의존성은 없습니다. CI는 포맷, lint, 타입, 테스트, 빌드 및 배포용 JavaScript의 차이를 확인합니다.

테스트는 API를 모킹하며 실제 리뷰 요청을 보내지 않습니다. 첫 릴리스 전에 테스트 저장소에서 native 자동 할당, GitHub App 권한, fork 및 봇의 PR을 확인하세요.

## 라이선스

MIT. 자세한 내용은 [LICENSE](../../LICENSE)를 참고하세요.
