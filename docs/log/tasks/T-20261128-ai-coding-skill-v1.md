# T-20261128-ai-coding-skill-v1：建立现行 Jenny AI 编码语法卡/Skill 并开展干净沙箱盲测迭代

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户直接交办（确认 A1–A4），计划见 [`docs/plan/archive/2026-11-28_ai_coding_skill_and_trial_plan.md`](../../plan/archive/2026-11-28_ai_coding_skill_and_trial_plan.md)
- **分支和起点：** `ai-skill-v1`，`318dcbd3d`

## 做了什么
1. 全面核查现行真值源（`next/00`、`next/01`、`surface/02`、`surface/03`、`core/02`、`library/builtin/*.jni`、`library/std/**/*.jni`），建立“一核两态” AI 编码指引：
   - 渐进披露 Skill 包：[`.agents/skills/jenny-coding/SKILL.md`](../../../.agents/skills/jenny-coding/SKILL.md)、[`references/memory_domains.md`](../../../.agents/skills/jenny-coding/references/memory_domains.md)、[`references/builtins_and_stdlib.md`](../../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)；
   - 重写单文件极简语法卡：[`benchmarks/eval/jenny_syntax_card.md`](../../../benchmarks/eval/jenny_syntax_card.md)（取代过时的 `v2.0` 旧卡）。
2. 构建仓库外临时干净沙箱 + 零历史独立子 Agent 盲测机制（首稿 `seq=1` 自动快照与遥测），完成两轮共 **12 道** 实战题盲测与迭代（`v1.0 -> v1.2`）：
   - 第 1 轮（`v1.0`，8 题：`A1`–`A3` 剥离 `jenny_test` 盲写 + `B1`–`B5` 从零写 `.jni+.jn`）：静态 `Pass@1 = 6/8`（`75.0%`），`Heal@2 = 8/8`（`100%`），A 组隐藏 `jenny_test` 盲测 `3/3` 全过；定位并修复构造表达式尾逗号 `E0105`、`pub fn (mut self)` 直改字段必写 `ensures` `E0108`、`var buf = new stack` 原位可写规则、C15 弱柄 `!= null` 语义等摩擦点；
   - 第 2 轮（升级后，4 道全新高难留出题 `R1`–`R4`）：首稿静态检查 `Pass@1 = 4/4`（`100.0%` 零错误、零警告）。
3. 落盘实测报告：[`docs/tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md`](../../tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md)，并清理全部系统临时沙箱目录。
4. 按用户要求将内部手册 [`docs/design/memory/memory_domains_best_practices.md`](../../design/memory/memory_domains_best_practices.md) 全卷对齐现行语法规范（移除 `BumpArena<'a>` 品牌、`match =>`、隐式脱壳、`guard val`、裸块 `{ ... }` 与非规范 `shared(readonly)`，全部同步场景示例经 `jenny.ts run` 实测 `1/1 pass`）。

## 提交
- `4a5b4f96`：`[agy-code] docs(plan): AI编码Skill与干净沙箱盲测计划——确立一核两态指引与两轮12题盲测方案`
- `b40a494d`：`[agy-code] refactor(bench): 建立jenny-coding Skill与现行语法卡——首轮8题Pass@1 6/8提升至次轮留出4题4/4零诊断`

- `1545418e`：`[agy-code] docs(spec): 对齐内存域最佳实践指南与现行语法规范——移除Arena品牌与旧语法并实测全量同步示例`

## 验证
- 文档完整示例自检：`node compiler/src/jenny.ts run doc_probe.jn --fn run_all` → `1/1 pass`（退出码 `0`）；
- A 组官方隐藏 `jenny_test` 盲测复验：`A1` `2/2 pass`、`A2` `1/1 pass`、`A3` `2/2 pass`（退出码均为 `0`）；
- 第 1 轮 8 题干净沙箱遥测：静态 `check` `Pass@1` `6/8`，`Heal@2` `8/8`，禁用语法幻觉 `0/8`；
- 第 2 轮 4 题留出沙箱遥测：静态 `check` `Pass@1` `4/4`（4 题 `seq=1` 均为 `0` 错误、`0` 警告），最终 `jenny run` `R1` `1/1`、`R2` `2/2`、`R3` `7/7`、`R4` `8/8` 全通；
- 提交前预检：`node tools/preflight.ts --task T-20261128-ai-coding-skill-v1 --base develop --skip-impact --skip-census` → 退出码 `0`。

## 没做 / 交接
- 未修改 `benchmarks/eval/llm_eval_harness.py` 及 `benchmarks/stage1_flow`～`stage4_native` 历史 `v2.0` 基准（按计划不在本单范围，建议作为下一步支线单独立项）；
- 下一步：请用户审阅 `ai-skill-v1` 分支产物（或交独立验收线复核后合入 `develop`），并决定下方 4 条顺带发现的编译器/`jrt` 既有缺陷是否领号登记至 `docs/ledger/compiler.md`。

## 需留意事项（告知）
干净沙箱实战试用中顺带照出 **4 条编译器 / `jrt` 既有缺陷**（详见自检报告 §6，本单未改编译器或台账）：
1. 用户泛型结构体的零参关联函数（如 `val t: KvTable<String, i64> = KvTable.new()`）在 `.jn` 内触发检查器 `TyCoverageError` 崩溃，在 `jenny_test` 内触发 `jrt` `unrunnable: 泛型关联函数 KvTable.new 缺检查器实例化注解`（关联 `D41`）；
2. `arena str` 经 `.get()?` 或 `@safe` `*lbl` 借出的 `str` 与字符串字面量做 `==` 比较时，静态 `check` 零错，但 `jrt` 报 `illtyped: jrt：跨族比较 guard == str`（B2a 收紧 `eq` 后未解开 `ArenaStr` 的 `KR` 守卫）；
3. `var sub: Vec<arena DocNode> = Vec.new()` 静态 `check` 零诊断，`jrt` 报 `unrunnable: 泛型构造注解实参无法发射字典`；
4. `jenny_test` 单行断言 `=> err(ArenaError.Invalid)` 作用于返回 `! (SexprError | ArenaError)` 错误联合的函数时报 `蓝图断言不成立`（同调用在 `test` 块内 `assert(... is err(ArenaError.Invalid))` 正常通过）。

## 流程摩擦
无
