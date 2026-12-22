# Codeowner Plus

[日本語](../JA/README.md) | [Español](../ES/README.md) | [简体中文](../CN/README.md) | [한국어](../KO/README.md) | [Deutsch](../DE/README.md)

此 GitHub Action 在保留代码所有者评审的同时，选择不重复的额外评审者。默认目标为 1 名代码所有者和 2 名额外评审者，并排除 PR 作者。

使用 TypeScript 实现，并附带编译后的 JavaScript。使用方无需检出代码或安装依赖。

> 当前尚未发布。请将 `example-org` 和 `<full-commit-sha>` 替换为仓库所有者及已验证提交的完整 SHA。目前尚无版本标签。

## 使用示例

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

使用 `pull_request_target` 时，不要检出或执行 PR 中的代码。本 Action 仅使用事件数据和 GitHub API。请在可信的工作流中定义候选人及配置，不要使用 PR 正文等外部输入。

## 指定代码所有者

至少指定以下一项。同时指定时，将合并候选人。

- `code-owner-reviewers`：代码所有者候选人的用户名。
- `code-owner-team`：格式为 `example-org/example-team` 的团队，通过 API 获取成员。

本 Action 不解析 CODEOWNERS 模式，也不判断每个已更改文件的所有者。使用方必须确保候选人与相关文件的代码所有者一致。使用团队时，建议在 CODEOWNERS 中指定该团队本身。

获取团队成员需要组织成员读取权限，不能假定普通 `GITHUB_TOKEN` 具有此权限。必要时，可通过 `token` 提供具有仓库 Pull requests 写入权限及组织 Members 读取权限的 GitHub App 令牌。使用用户名列表时不会查询团队成员。GitHub App 和细粒度令牌查询仓库协作者时使用仓库 Metadata 读取权限。每次运行期间按用户缓存查询结果。

## 选择模式

### native（默认）

等待配置的代码所有者收到评审请求或提交有效评审。如果已确认可信的所有者只提交了 `COMMENTED` 评审，且不再有待处理的请求，则先等待原生分配，直到 `wait-seconds` 耗尽后，才作为后备方式再次向该所有者请求评审。然后随机补充额外评审者，避免与现有评审者重复。向所有者候选人列表以外的用户发出的请求不算完成所有者分配。

预期配置是在 CODEOWNERS 中指定团队，并将 GitHub 团队自动分配人数设为 1。该团队设置也影响共享此团队的其他仓库。本 Action 不修改团队设置或分支的批准要求。

若未分配足够的合适评审者，例如所有人均为 Busy 状态，则等待超时后失败，不会新增评审请求。

### direct

设置 `mode: direct` 后，直接从候选人中补充代码所有者，再选择额外评审者，不等待 GitHub 自动分配。

此模式也不删除现有请求，不能把 GitHub 已向 CODEOWNERS 中多名用户发出的请求缩减为 1 人。是否满足代码所有者批准要求，仍由 GitHub 规则决定。此模式不检查 Busy 状态或候选人是否向 PR 提交过 commit。

## 重新运行与现有评审

- 不删除或替换已有评审请求。
- 信任关系为 `OWNER`、`MEMBER` 或 `COLLABORATOR` 的评审。其他关系通过 API 检查用户是否为仓库协作者：HTTP 204 时计入，HTTP 404 时排除，其他错误会在发送请求前停止运行。这样可以识别私有组织成员身份，同时不会一律信任外部贡献者。`APPROVED` 和 `CHANGES_REQUESTED` 同时计入所有者人数与总人数；`COMMENTED` 仅计入总人数。两种模式下都可能再次向只留下评论的所有者请求评审。`DISMISSED`、`PENDING` 和机器人的评审不计入。
- 排除 PR 作者和已有评审者，忽略用户名大小写并去重。
- 人数表示代码所有者最低人数和总人数目标。默认至少包含 1 名代码所有者，总计 3 人。额外候选人中也可包含其他代码所有者。
- 手动添加的评审者也计入总人数。已有评审者超过目标时，保持不变。
- 不记录手动移除的评审者，重新运行时可能再次选中这些用户。
- 请按示例使用 `concurrency` 串行运行。这不能完全防止其他 Action 或手动操作造成的并发更改。
- 根据 API 获取的最新状态跳过草稿或已关闭的 PR。

## 输入

用户名可用逗号、空白或换行分隔，开头的 `@` 可省略。

| 输入                        | 默认值         | 说明                                 |
| --------------------------- | -------------- | ------------------------------------ |
| `token`                     | `github.token` | API 访问令牌                         |
| `code-owner-reviewers`      | 无             | 代码所有者候选人；必须指定列表或团队 |
| `code-owner-team`           | 无             | 与仓库属于同一组织的团队             |
| `reviewers`                 | 无             | 额外候选人；额外人数为 0 时可省略    |
| `code-owner-count`          | `1`            | 代码所有者最低人数                   |
| `additional-reviewer-count` | `2`            | 在代码所有者名额之外增加的人数       |
| `mode`                      | `native`       | `native` 或 `direct`                 |
| `wait-seconds`              | `60`           | native 等待时间，0 至 300 秒         |
| `dry-run`                   | `false`        | 设为 `true` 时仅输出计划，不发送请求 |

总人数目标不能超过 15 人。候选人不足、API 错误或等待超时均导致失败。候选人不足会在发送评审请求前检测出来。

## 输出

| 输出                   | 说明                                                               |
| ---------------------- | ------------------------------------------------------------------ |
| `code-owner-reviewers` | 所有已识别或新选中的代码所有者 JSON 数组，包括超出最低人数的所有者 |
| `additional-reviewers` | 本次新选中的额外评审者 JSON 数组                                   |
| `requested-reviewers`  | 本次新增请求的用户 JSON 数组；dry-run 时为计划请求的用户           |
| `status`               | `requested`、`planned`、`unchanged` 或 `skipped`                   |

输出包含评审者用户名。Action 的普通日志仅记录人数和状态，不输出令牌或 API 响应正文。

## 开发

使用 Node.js 24 或更新版本，以及 `package.json` 的 `packageManager` 中指定的 pnpm 版本。

```sh
pnpm install --frozen-lockfile
pnpm run lint:ci
pnpm run check
pnpm test
pnpm run build
```

使用 Biome 进行格式化和 lint。`pnpm run format` 格式化代码，`pnpm run lint:fix` 进行格式化并应用可用修复。

`src/` 和测试使用 TypeScript。`dist/` 是发布用 JavaScript，修改后请重新编译并与源码一起管理。运行时不依赖外部软件包。CI 检查格式、lint、类型、测试、构建及发布用 JavaScript 的差异。

测试模拟 API，不发送真实评审请求。首次发布前，请在测试仓库中验证 native 自动分配、GitHub App 权限及来自 fork 和机器人的 PR。

## 许可证

MIT。详见 [LICENSE](../../LICENSE)。
