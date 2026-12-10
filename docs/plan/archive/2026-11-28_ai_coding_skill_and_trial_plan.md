# Jenny AI 编码语法卡与 Skill 建立及干净沙箱盲测计划（Step 1）

- **状态**：📦 **已归档（2026-12-11 用户确认归档；本先导短计划交付的 `jenny-coding` Skill 与语法卡已合入主线，并经 G4a 刷新与 `Std-Found-5` 独立验收刷新收口，原自检报告见 [`2026-11-28_ai_coding_skill_cleanroom_selfcheck.md`](../../tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md)）**
- **任务 ID**：`T-20261128-ai-coding-skill-v1`
- **执行方与位置**：`agy-code`，独立工作树（分支 `ai-skill-v1`，起点 `develop` @ `318dcbd3d`），不触碰主工作区
- **上级依据**：[`ROADMAP.md`](../../../ROADMAP.md) · [`AGENTS.md`](../../../AGENTS.md) · [`implementation_sop.md`](../../rules/implementation_sop.md) §3 短计划

---

## 1. 目标与不做

### 1.1 目标
1. **建立现行规范“一核两态” AI 编码指引**：
   - **多文件渐进披露 Skill 包**：[`.agents/skills/jenny-coding/SKILL.md`](../../../.agents/skills/jenny-coding/SKILL.md)（核心铁律、Rust/TS 幻觉禁忌对照、双平面契约与自检流程）+ [`references/memory_domains.md`](../../../.agents/skills/jenny-coding/references/memory_domains.md)（现行同步存储域选型与用法，剔除一切旧版 `*T`/`^T`/`=>`/Arena 品牌）+ [`references/builtins_and_stdlib.md`](../../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)（基于 `library/builtin/*.jni` 与 `library/std/**/*.jni` 的精确 API 清单，防止模型臆造标准库）；
   - **单文件极简语法卡**：重写 [`benchmarks/eval/jenny_syntax_card.md`](../../../benchmarks/eval/jenny_syntax_card.md)，替换过时的 `v2.0` 语法卡。
2. **示例自证门禁**：Skill 与语法卡中所有完整示例片段先经现行编译器 `node compiler/src/jenny.ts check` / `run` 校验零错误。
3. **仓库外干净沙箱 + 零历史独立子 Agent 两轮盲测与迭代**：
   - 在系统临时目录建立物理隔离沙箱（无 `AGENTS.md`、无规范卷、无参考 `.jn`、剥离隐藏 `jenny_test`），仅提供 `jenny-coding` Skill 与受控检查包装器（自动拦截并存档每个题目的**第 1 稿源码与首轮报错码**，允许子 Agent 调用 `check` / `--ai-json` 自愈，交卷后由外层统一用隐藏 `jenny_test` 执行 `jenny.ts run` 盲测验收）；
   - **题集设计（共 8 道初测 + 留出复测）**：
     - **A 组（`.jni` 蓝图盲写 `.jn`，3 题，取自现行全通的 `seed_10` 并剥离 `jenny_test`）**：`A1`（`B02_http_parser` 视图与契约）、`A2`（`B05_order_pipeline` 三层错误截断）、`A3`（`B08_storage_decorator` 状态不变量与 `old()`）；
     - **B 组（自然语言需求从零写 `.jni` + `.jn`，5 题，覆盖 `S1`/`S2` 核心与新域）**：`B1`（递归 `enum` + `heap T` + 显式 `*` 解引用 + `match`）、`B2`（泛型 + Trait + 元组 `(K, V)` `.p0`/`.p1` + `Vec`）、`B3`（`handle(own) T` + `handle T` 双向链表 LRU 缓存）、`B4`（无品牌 `BumpArena` + `arena T` / `arena []T` / `arena str` 表达式求值）、`B5`（栈闭包显式捕获 `fn[...]` + 管道 `|>` + `new stack`）；
   - **迭代闭环**：记录 `v1.0` 首轮 `Pass@1`、首稿报错热力图与自愈轮数 $\rightarrow$ 归纳摩擦根因并升级指引至 `v1.1` $\rightarrow$ 在首轮暴露摩擦的题型与全新留出题上用新子 Agent 复测对比，落盘实测报告至 `docs/tests/`。

### 1.2 明确不做
- 不修改编译器源码（`compiler/`）、运行时（`jrt`）与现行规范卷（`docs/design/specs/`）；若试用中撞出编译器/`jrt` 自身既有缺陷，如实记录于试用报告供后续排单；
- 不在本单迁移 `benchmarks/stage1_flow`～`stage4_native` 的历史基准文件（另立基准迁移单）。

---

## 2. 交付清单与验收标准

| 交付物 | 路径 | 验收条件 |
| :--- | :--- | :--- |
| AI 编码主 Skill | `.agents/skills/jenny-coding/SKILL.md` | 符合渐进披露规范，核心语法与禁忌表 100% 对齐现行 `next/00,01,08,09,10` 及 `core`/`surface` |
| 存储域参考手册 | `.agents/skills/jenny-coding/references/memory_domains.md` | 覆盖栈/视图/`new stack`/`heap`/`SlotBuf`/无品牌 `arena`/`handle(own)`+`borrow`/`gc`，零旧版品牌或 `=>` 残留 |
| 内建与标准库速查 | `.agents/skills/jenny-coding/references/builtins_and_stdlib.md` | 与 `library/builtin/*.jni`、`library/std/**/*.jni` 完全一致，标注当前未开放项 |
| 单文件语法卡 | `benchmarks/eval/jenny_syntax_card.md` | 精炼单页速查，供无工具 API 评测与快速提示注入 |
| 试用与摩擦实测报告 | `docs/tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md` | 含 `v1.0` vs `v1.1` 真实提交态/沙箱实测 `Pass@1`、`Heal@k`、首稿诊断码分布与改进对照 |
| 任务日志 | `docs/log/tasks/T-20261128-ai-coding-skill-v1.md` | 完整记录过程、实测数据、发现的编译器问题与下一步建议 |

---

## 3. 验证命令与停止条件

- **文档示例自检**：抽取 Skill 与语法卡示例至临时目录，逐个执行 `node compiler/src/jenny.ts run <file>`，要求 100% 通过；
- **门禁自检**：`node tools/preflight.ts --task T-20261128-ai-coding-skill-v1 --base develop --skip-impact --skip-census`（纯新增 Skill、语法卡与文档报告，不触碰编译器代码）；
- **停止条件**：若试用中发现规范条文自相矛盾，停下登记并请用户裁定，不自行臆造语言规则。
