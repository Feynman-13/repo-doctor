# RepoDoctor

> **一条命令，给任意仓库做一次体检。**

[English](README.md) · [在线体检](https://feynman-13.github.io/repo-doctor/online.html)

[![release](https://img.shields.io/badge/release-v1.7.0-blue)](https://github.com/Feynman-13/repo-doctor/releases/latest)
[![Node](https://img.shields.io/badge/node-%3E%3D18-green)](https://nodejs.org/)
[![license](https://img.shields.io/badge/license-MIT-yellow)](LICENSE)
[![CI](https://img.shields.io/badge/CI-workflow-blue)](https://github.com/Feynman-13/repo-doctor/actions/workflows/ci.yml)

RepoDoctor 会给任意 Git 仓库生成一份诚实的健康报告：**7 个类别、36 项加权检查**，汇总为一个 **0–100 分** 和一个 **A–F 等级**。每一条警告和失败都会告诉你该补哪个文件、该跑哪条命令，让你修真正要紧的东西，而不是靠猜。

它零运行时依赖，可以在任意本地克隆上完全离线运行，也可以直接按名字检查任意公开 GitHub 仓库。

**感知项目生态。** v1.2.0 增加了针对 Python、Go、Rust 和 Java 项目的 8 项检查。只有当仓库里存在对应语言的源码时才会启用；否则会被跳过，绝不会因为项目不用某种语言而扣分。

![RepoDoctor 首页](docs/assets/landing-preview.png)

![生成的健康报告](docs/assets/report-preview.png)

![浏览器检查公开仓库](docs/assets/online-preview.png)

## 一条命令完成初始化

用一条命令为任意仓库生成 CI 和 README 徽章：

```sh
npx repodoctor@latest init
```

它会创建 `.github/workflows/repodoctor.yml`；如果 README 里还没有 RepoDoctor 徽章，会在第一个标题后插入一个徽章和一行 `Checkup:` 命令（`npx repodoctor@latest .`）。它只会在当前目录写入，从不改动 git 历史。已有文件会被跳过，除非你传 `--force` 覆盖工作流；已有徽章区块永远不会被重复添加。

生成的工作流会在 `main` / `master` 的 push 和 pull request 时运行，使用 `actions/checkout@v4` 检出，用 `actions/setup-node@v4` 安装 Node.js 22，运行体检并输出 HTML/JSON/Markdown（带 `--no-color`），再用 `actions/upload-artifact@v4` 上传产物。只有在 `docs/baseline.json` 尚不存在时，才会加入基线对比步骤。节选：

```yaml
on:
  push:
    branches: [main, master]
  pull_request:
    branches: [main, master]
jobs:
  checkup:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - run: npx repodoctor@latest . -o docs/repodoctor-report.html -j docs/repodoctor-report.json -m docs/repodoctor-report.md --no-color
      - run: npx repodoctor@latest . --baseline docs/baseline.json --no-color  # only when no baseline exists
      - uses: actions/upload-artifact@v4
        with:
          name: repodoctor-report
          path: docs/repodoctor-report.*
```

`init` 会打印它创建了什么、跳过了什么； unexpected 参数会以退出码 `2` 结束。

## 快速开始

不适用于某个仓库的检查会报告为 `skip`，并从评分中排除。

```sh
npx github:Feynman-13/repo-doctor . -o report.html
```

无需克隆即可检查公开仓库，并输出 Markdown：

```sh
npx github:Feynman-13/repo-doctor facebook/react --markdown report.md
```

只预览它会生成的修复内容，不写入任何文件：

```sh
npx github:Feynman-13/repo-doctor . --fix-dry-run
```

或者克隆仓库后直接用 Node.js 18+ 运行——没有任何需要安装的依赖：

```sh
git clone https://github.com/Feynman-13/repo-doctor.git
cd repo-doctor
node bin/repodoctor.js . -o report.html
```

## 配置检查

RepoDoctor 会读取目标目录中的 `.repodoctor.json`；如果没有该文件，则读取 `package.json` 里的 `repodoctor` 字段：

```json
{
  "failUnder": 80,
  "ignore": ["bus_factor"],
  "weights": { "license": 12 }
}
```

同样的设置也可以放在 `package.json` 中：

```json
{
  "name": "my-repo",
  "repodoctor": {
    "failUnder": 80,
    "ignore": ["bus_factor"],
    "weights": { "license": 12 }
  }
}
```

也可以传 `--config <file>` 显式指定文件：

```sh
npx repodoctor@latest . --config path/to/custom.json
```

所有键都是可选的。`failUnder` / `fail-under` 和 `failDelta` / `fail-delta` 是数字，用于设置默认的 `--fail-under` 和 `--fail-delta` 阈值；`ignore` 是检查 id 数组（被忽略的 id 会报告为 `skip`，而不是从报告中移除）；`weights` 把检查 id 映射到正数权重。CLI 参数优先于配置文件。配置只作用于本地工作区体检——GitHub API 模式不受影响。

## 输出示例

下面的区块仅作示意——你的数字会反映你自己的仓库。

```text
$ repodoctor . -o report.html

  RepoDoctor  ·  repo-doctor  ·  local
  ─────────────────────────────────────────
  SCORE  91 / 100              GRADE  A
  ─────────────────────────────────────────
  docs          ████████░░   95%
  automation    ███████░░░   89%
  testing       ██████░░░░   86%
  dependencies  ████████░░  100%
  security      ████████░░  100%
  activity      ██████░░░░   85%
  hygiene       █████░░░░░   71%
  ─────────────────────────────────────────
  Top fixes
   1  code_of_conduct   add CODE_OF_CONDUCT.md
   2  ci_matrix         add a matrix strategy to CI
   3  docs_dir          add a docs/ folder
  ─────────────────────────────────────────
  HTML report written to report.html
```

## 对比两次运行

RepoDoctor 可以对比两次运行，让你精确看到一次改动到底帮了忙还是帮了倒忙。对比的是报告，**不是新增检查**——所以你的 36 项评分保持不变。

先在 `main` 上保存基线：

```sh
git checkout main
repodoctor . -j baseline.json --quiet
```

然后在你的分支上和它对比：

```sh
git checkout my-feature-branch
repodoctor . --baseline baseline.json --diff-markdown diff.md --print-diff
```

`--baseline <file.json>` 加载已保存的报告，`--diff-markdown <file>` 写入 Markdown 对比，`--diff-json <file>` 写入机器可读的对比，`--print-diff` 把终端对比打印到 stdout（配合 `--quiet` 时只打印对比结果）。正增量表示健康度提升，负增量表示退步。

生成的 `diff.md` 像这样（**仅作示例**，已省略——你的数字会不同）：

```markdown
# RepoDoctor diff

Score improved by 15 points (D → B): fixed 3 checks, broke 0.

**Before → After: 71/100 (D) → 86/100 (B) · +15 points (D → B (+2 grades))**

## Categories

| Category | Before | After | Δ |
| --- | ---: | ---: | ---: |
| docs | 60 | 90 | +30 |
| automation | 74 | 88 | +14 |

## Fixed

- [x] License file — docs (w8)
- [x] Changelog — docs (w4)

## Regressed

- No newly broken checks.

## Changed

| Check | From | To | Before detail | After detail |
| --- | --- | --- | --- | --- |
| — | — | — | No other status changes. | |

---

Generated by [RepoDoctor](https://github.com/Feynman-13/repo-doctor) · base 2026-12-10T09:00:00Z → head 2026-12-12T09:00:00Z.
```

`--fail-delta N` 会把对比变成 CI 门禁：当分数提升不足 `N` 分时（即 `delta < N`），命令退出码为 `1`。用 `--fail-delta 5` 要求至少提升 5 分，用 `--fail-delta 0` 让任何退步都失败。否则退出码为 `0`；致命错误退出 `2`。

在 GitHub Action 中，可以把基线作为输入传入，并读取 `delta`、`fixed`、`broken` 输出：

```yaml
      - name: Run RepoDoctor with a baseline
        id: doctor
        uses: Feynman-13/repo-doctor@v1
        with:
          path: .
          baseline: baseline.json
          fail-delta: 0
      - name: Report the delta
        run: echo "Delta ${{ steps.doctor.outputs.delta }} · fixed ${{ steps.doctor.outputs.fixed }} · broken ${{ steps.doctor.outputs.broken }}"
```

机器可读的对比结果（`--diff-json`）结构如下：

```js
{
  base:    { score, grade, generatedAt },
  head:    { score, grade, generatedAt },
  delta,
  gradeDelta,      // 例如 "D → B (+2 grades)"
  categories: [{ name, baseScore, headScore, delta }],
  fixed:   [{ id, title, category, weight }],
  broken:  [{ id, title, category, weight }],
  changed: [{ id, title, category, from, to, baseDetail, headDetail }],
  unchanged,       // 状态未变化的检查数量
  summary          // 例如 "Score improved by 12 points (D → B): fixed 3 checks, broke 5."
}
```

## 输出格式

| 格式 | 参数 | 你会得到什么 |
| --- | --- | --- |
| 终端 | （默认） | 紧凑的框状摘要，含类别进度条和优先修复项 |
| HTML | `-o report.html` | 单个自包含文件：仪表盘、进度条、检查标签，可打印 |
| Markdown | `-m report.md` | 可直接贴进 README 的分数表和修复清单 |
| JSON | `-j data.json` | 供 CI 和仪表盘使用的完整机器可读报告 |
| SVG 徽章 | `-b badge.svg` | 扁平的 `RepoDoctor: A (91/100)` 徽章，按等级着色 |

额外控制：

- `--fail-under N` — 分数低于 `N` 时退出 `1`（可用作 CI 门禁）。否则退出 `0`；致命错误退出 `2`。
- `--category docs,testing` — 只运行指定类别。
- `--token T` — 用于私有仓库或更高 API 速率限制的 GitHub token。
- `--fix <dir>` / `--fix-dry-run` — 根据模板生成缺失文件，或只预览不写入（单独使用 `--fix-dry-run` 时预览当前检查目录）。
- `--baseline <file.json>` / `--diff-markdown <file>` / `--diff-json <file>` / `--print-diff` / `--fail-delta N` — 把本次运行和已保存的基线对比；见 [对比两次运行](#对比两次运行)。
- `--sarif <path>` — 为 GitHub 代码扫描写入 SARIF 2.1.0 报告，包含所有检查（fail=error，warn=warning，pass/skip/info=none）；默认不写入文件：

  ```sh
  npx repodoctor@latest . --sarif repodoctor.sarif
  ```

更喜欢浏览器？在线运行体检，无需安装：**<https://feynman-13.github.io/repo-doctor/online.html>**

## 检查清单

id 和权重在 v1 中保持稳定。`skip` 表示某个信号不适用（例如在 GitHub 之外检查分支保护），会从评分中排除。

| ID | 类别 | 检查内容 | 权重 |
| --- | --- | --- | --- |
| `readme` | docs | README 存在、长度 ≥400 字符，且含标题、安装和使用信号 | 10 |
| `license` | docs | 存在 `LICENSE*` 文件（缺失即失败） | 8 |
| `contributing` | docs | 存在 `CONTRIBUTING*` 文件 | 5 |
| `code_of_conduct` | docs | 存在 `CODE_OF_CONDUCT*` 文件 | 4 |
| `security_policy` | docs | 存在 `SECURITY*` 文件 | 4 |
| `changelog` | docs | 存在 `CHANGELOG*` 文件 | 4 |
| `docs_dir` | docs | 存在 `docs/` 或 `documentation/` 目录且至少有一个文件 | 3 |
| `badges` | docs | README 含徽章（`![` 或 shields.io） | 2 |
| `ci_workflow` | automation | 存在非空的 `.github/workflows/*` | 10 |
| `ci_matrix` | automation | 某个工作流使用了 `matrix:` 策略 | 4 |
| `branch_protection` | automation | 已启用分支保护（仅 GitHub；本地跳过） | 5 |
| `releases` | automation | 至少有一个 release 或 tag | 5 |
| `dependabot` | automation | 存在 `.github/dependabot.yml` | 3 |
| `test_dir` | testing | 存在 `test/`、`tests/` 或 `spec/` 目录 | 8 |
| `test_script` | testing | `package.json` 含 `test` 脚本 | 6 |
| `coverage_config` | testing | 存在 coverage/nyc/c8 或 jest/vitest 配置 | 3 |
| `test_ratio` | testing | 测试文件数 ÷ 源文件数 ≥ 0.1（未检测到源文件时跳过） | 4 |
| `lockfile` | dependencies | 存在可识别的锁文件（npm、yarn、pnpm、Gemfile、Cargo、poetry） | 6 |
| `dep_count` | dependencies | 依赖数 ≤ 20（≤50 警告，>50 失败） | 5 |
| `package_metadata` | dependencies | `name`、`version`、`description`、`repository` 均已设置 | 4 |
| `secret_scan` | security | 扫描收集到的文本中的常见密钥模式，并对命中内容打码 | 8 |
| `gitignore_env` | security | `.gitignore` 覆盖 `.env`、`node_modules` 和 `dist`/`build` | 4 |
| `activity` | activity | 最新提交在 90 天内（≤180 天警告） | 6 |
| `bus_factor` | activity | 不同作者数加上 `Co-authored-by` 尾注：≥3 通过，2 警告，1 失败 | 5 |
| `issue_health` | activity | 已关闭 ÷（已关闭 + 开启）issue ≥ 0.6（仅 GitHub） | 4 |
| `large_files` | hygiene | 无被跟踪文件 >1 MB（1–5 MB 警告，>5 MB 失败） | 3 |
| `todo_density` | hygiene | 每 1,000 行代码中的 TODO/FIXME < 1（<3 警告） | 2 |
| `editorconfig` | hygiene | 存在 `.editorconfig` 文件 | 2 |
| `python_manifest` | dependencies | 存在 Python 依赖清单 | 3 |
| `python_venv_ignored` | hygiene | Python 虚拟环境目录已被 git 忽略 | 2 |
| `go_module` | dependencies | 存在 Go 模块文件（`go.mod`） | 3 |
| `go_format_in_ci` | automation | CI 运行 Go 格式检查（`gofmt`） | 2 |
| `rust_manifest` | dependencies | 存在 Rust 清单（`Cargo.toml`） | 3 |
| `rust_format_in_ci` | automation | CI 运行 Rust 格式检查（`cargo fmt`） | 2 |
| `java_build_file` | dependencies | 存在 Java 构建文件（`pom.xml` 或 `build.gradle`） | 3 |
| `java_wrapper` | automation | 存在 Maven 或 Gradle wrapper | 2 |

## 评分规则

每项检查会解析为一个状态：

- `pass` = **1** 分
- `warn` = **0.6** 分
- `fail` = **0** 分
- `skip` / `info` = 完全从分母中排除

每项检查都有权重，因此分数是所有适用检查的加权平均，四舍五入到 0–100 的整数。不同类别的权重不同，所以文档和自动化比卫生项占比更高。

| 分数 | 等级 |
| --- | --- |
| ≥ 90 | A |
| ≥ 80 | B |
| ≥ 70 | C |
| ≥ 60 | D |
| < 60 | F |

建议会按加权影响列出影响最大的失败和警告（前 8 项），每项都配上具体修复方法。

## GitHub Action

```yaml
name: Repo health
on: [push, pull_request]

jobs:
  doctor:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Run RepoDoctor
        id: doctor
        uses: Feynman-13/repo-doctor@v1
        with:
          repo: ''                       # '' = 分析本地工作区
          path: .
          token: ${{ secrets.GITHUB_TOKEN }}
          html: repodoctor.html
          markdown: report.md
          badge: badge.svg
          fail-under: 70

      - name: Report score
        run: echo "Score ${{ steps.doctor.outputs.score }} — grade ${{ steps.doctor.outputs.grade }}"
```

Action 输入：`repo`、`path`、`token`、`html`、`markdown`、`badge`、`fail-under`、`fix`，以及用于对比两次运行的 `baseline`、`diff-markdown`、`diff-json`、`fail-delta`。
Action 输出：`score`、`grade`、`report`，提供基线时还有 `delta`、`fixed`、`broken`。完整的 Markdown 体检报告——以及配置后的基线对比——也会自动追加到工作流的 job summary，无需额外上传步骤。

要把 SARIF 结果上传到 GitHub 代码扫描，请在体检之后添加单独的上传步骤（例如 `github/codeql-action/upload-sarif`）；RepoDoctor 不会自动上传 SARIF。

## 我们刻意不做的事

- **不泄露密钥。** 密钥检查只在本地扫描收集到的文本，在报告中对命中内容打码，从不上传或传输发现的内容。
- **不伪造分数。** 数字来自真实的仓库信号。本文档中的示例均已标注，不代表对任何项目的声明。
- **本地模式不强制联网。** 把 RepoDoctor 指向 `.` 即可离线工作；只有当你要求检查 `owner/repo` 目标时才使用网络。
- **无依赖。** 它跑在原生的 Node.js 18+ 上，运行时无需安装任何 npm 包。

## 常见问题

**支持私有仓库吗？**
本地模式不需要 token——指向一份克隆即可。要按 `owner/repo` 检查私有仓库，传 `--token`，使用能读取该仓库的个人访问 token。在 Action 中，`secrets.GITHUB_TOKEN` 覆盖当前仓库。

**GitHub API 速率限制怎么办？**
未认证请求按 IP 限制（通常每小时 60 次）。提供 `--token` 可提高限额。如果 GitHub 返回 `403`，在线体检会给出明确提示。

**支持哪些语言？**
文档、自动化、卫生和安全检查与语言无关。语言字节统计和锁文件/依赖检查会通过扩展名和已知文件名识别常见生态（npm/yarn/pnpm、Ruby、Rust、Python）。

**为什么正好是 36 项检查？**
这是一个聚焦的集合，不是穷举：足够覆盖七个类别的真实信号，又能发现真正的缺口，不会把你淹没在噪音里。每项检查都对应一条可执行的修复，新增检查也无需改变评分模型。

## 参与贡献

欢迎贡献——见 [CONTRIBUTING.md](CONTRIBUTING.md)。请按 [SECURITY.md](SECURITY.md) 所述私下报告漏洞。

## 许可证

[MIT](LICENSE) © 2026 Feynman-13.
