# Codeowner Plus

[日本語](../JA/README.md) | [Español](../ES/README.md) | [简体中文](../CN/README.md) | [한국어](../KO/README.md) | [Deutsch](../DE/README.md)

コードオーナーのレビューを維持しながら、重複しない追加レビュー担当者を選ぶGitHub Actionです。標準設定ではコードオーナー1人と追加2人を対象とし、PR作成者を除外します。

TypeScriptで実装し、ビルド済みJavaScriptを同梱します。利用側でのチェックアウトや依存パッケージのインストールは不要です。

> 現在はリリース前です。以下の `example-org` と `<full-commit-sha>` を、利用するリポジトリの所有者と検証済みコミットのSHAに置き換えてください。バージョンタグはまだ公開していません。

## 使用例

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

`pull_request_target` を使う場合、PRのコードをチェックアウトしたり実行したりしないでください。このActionはイベント情報とGitHub APIのみを使います。候補者や設定にはPR本文などの外部入力を渡さず、信頼できるワークフローで定義してください。

## コードオーナーの指定

次のいずれかを指定します。両方を指定すると候補を統合します。

- `code-owner-reviewers`：コードオーナー候補のユーザー名。
- `code-owner-team`：`example-org/example-team` 形式のチーム。APIでメンバーを取得します。

このActionはCODEOWNERSのパターンを解析せず、変更ファイルごとの所有者判定も行いません。指定した候補が対象ファイルのコードオーナーに一致するよう、利用側で管理してください。チームの候補を使う場合は、そのチーム自体をCODEOWNERSに指定する構成を推奨します。

チームの取得には組織メンバーの読み取り権限が必要です。通常の `GITHUB_TOKEN` だけでチーム取得ができることは前提としていません。必要に応じて、対象リポジトリのPull requestsへの書き込み権限と、組織のMembersへの読み取り権限を持つGitHub Appのトークン等を `token` に渡してください。ユーザー名のリストを指定する方式ではチーム取得を行いません。レビュー担当者のコラボレーター確認には、GitHub Appや詳細なアクセス許可のトークンでリポジトリのMetadata読み取り権限を使います。確認結果は実行中、ユーザーごとにキャッシュします。

## 選出方法

### native（標準）

設定したコードオーナーへの依頼か、有効な提出済みレビューを確認するまで待ちます。関係者と確認できたオーナーが `COMMENTED` だけを提出して依頼が残っていない場合は、まず `wait-seconds` まで自動割り当てを待ち、待機時間を使い切った場合だけ、そのオーナーに再依頼します。その後、既存担当者と重複しないよう、不足する追加担当者をランダムに選びます。候補にない担当者への依頼だけでは、コードオーナーの割り当てが済んだとは判定しません。

チームをCODEOWNERSに指定し、GitHubのチーム設定で自動割り当て人数を1人にする構成を想定しています。チーム設定は共有先の他のリポジトリにも影響します。このActionがチーム設定やブランチの承認要件を変更することはありません。

全員がBusyの場合など、適格な担当者が割り当てられなければ、待機時間を超えた時点で失敗します。その場合はレビュー依頼を追加しません。

### direct

`mode: direct` を指定すると、候補から不足するコードオーナーを選び、その後に追加担当者を選びます。GitHubによる割り当てを待ちません。

このモードも既存の依頼は削除しません。CODEOWNERSに複数の個人を記載してGitHubが全員に依頼している状態を、1人に絞る機能ではありません。実際のコードオーナー承認を満たすかはGitHubのルールによって判定されます。Busy状態やコミットへの参加状況は確認しません。

## 再実行と既存レビュー

- 既存のレビュー依頼を削除・置換しません。
- `OWNER`・`MEMBER`・`COLLABORATOR` のレビューは関係者のレビューとして扱います。それ以外はリポジトリのコラボレーターかAPIで確認し、HTTP 204なら数え、404なら除外します。それ以外のAPIエラーでは、依頼を送る前に実行を停止します。これにより、外部の貢献者を一律に信頼せず、非公開の組織メンバーも確認できます。`APPROVED`・`CHANGES_REQUESTED` はオーナー人数と合計人数に、`COMMENTED` は合計人数だけに含めます。コメントだけのオーナーには、どちらのモードでも再依頼する場合があります。`DISMISSED`・`PENDING`、Botのレビューは数えません。
- PR作成者と既存担当者を除外し、大文字・小文字を区別せず重複を排除します。
- 人数は、コードオーナーの最低人数と、合計人数の目標です。標準では少なくともコードオーナー1人を含む合計3人です。追加候補にほかのコードオーナーを含めることもできます。
- 手動追加の担当者も合計人数に含めます。既存人数が目標を超えていれば、そのまま維持します。
- 手動削除された人を記録する機能はありません。再実行で再び候補になることがあります。
- 並行する実行は、使用例の `concurrency` で直列化してください。ほかのActionや手動操作との同時変更を完全に防ぐものではありません。
- Draftまたはクローズ済みのPRは、APIから取得した最新状態でスキップします。

## 入力

ユーザー名はカンマ、空白、改行で区切れます。先頭の `@` は省略できます。

| 入力                        | 標準値         | 内容                                           |
| --------------------------- | -------------- | ---------------------------------------------- |
| `token`                     | `github.token` | APIアクセス用トークン                          |
| `code-owner-reviewers`      | なし           | コードオーナー候補。チームかリストの指定が必須 |
| `code-owner-team`           | なし           | リポジトリと同じ組織のチーム                   |
| `reviewers`                 | なし           | 追加候補。追加人数が0の場合は省略可能          |
| `code-owner-count`          | `1`            | コードオーナーの最低人数                       |
| `additional-reviewer-count` | `2`            | コードオーナー枠に加える人数                   |
| `mode`                      | `native`       | `native` または `direct`                       |
| `wait-seconds`              | `60`           | nativeでの待機時間。0〜300秒                   |
| `dry-run`                   | `false`        | `true` なら選出結果だけ出力し、依頼しない      |

人数の合計は15人以下に設定します。候補不足、APIエラー、待機時間超過は失敗として扱います。候補不足はレビュー依頼の送信前に検出します。

## 出力

| 出力                   | 内容                                                                     |
| ---------------------- | ------------------------------------------------------------------------ |
| `code-owner-reviewers` | 認識済み・新規選出の全コードオーナーのJSON配列。最低人数を超える分も含む |
| `additional-reviewers` | 今回新たに追加枠に選んだユーザーのJSON配列                               |
| `requested-reviewers`  | 今回依頼したユーザーのJSON配列。dry-runでは依頼予定                      |
| `status`               | `requested`、`planned`、`unchanged`、`skipped`                           |

出力にはレビュー担当者のユーザー名を含みます。Action自身の通常ログには人数と状態のみを出力し、トークンやAPIレスポンス本文は出力しません。

## 開発

Node.js 24以降と、`package.json` の `packageManager` に指定したpnpmを使用します。

```sh
pnpm install --frozen-lockfile
pnpm run lint:ci
pnpm run check
pnpm test
pnpm run build
```

コードの整形と静的検査にはBiomeを使用します。`pnpm run format` で整形し、`pnpm run lint:fix` で整形と修正可能な指摘への対応を行います。

`src/` とテストはTypeScriptです。`dist/` は公開用JavaScriptのため、変更時にビルドしてソースと一緒に管理してください。実行時の外部パッケージ依存はありません。CIでは型検査・テスト・ビルドと、公開用JavaScriptとの差分を確認します。

テストはAPIをモックしており、実際のレビュー依頼は送信しません。初回リリース前に、検証用リポジトリでnativeの自動割り当て、GitHub Appの権限、fork・BotのPRを確認してください。

## ライセンス

MIT。詳細は [LICENSE](../../LICENSE) を参照してください。
