# T-20261125-s2-3-2a-arena-jrt-runtime · 决策单 Q2：健全性红线 · 已定位主控 fuzz 种子 20280023 的 1 例类型健全性缺陷为 origin/develop 基线既有的静态检

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261125-s2-3-2-arena-jrt
- 任务：T-20261125-s2-3-2a-arena-jrt-runtime · 已定位主控 fuzz 种子 20280023 的 1 例类型健全性缺陷为 origin/develop 基线既有的静态检
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261125-s2-3-2a-arena-jrt-runtime @ 5e918faa

## 2. 完整背景与具体现象

主控新种子 20280023 在本单待验提交 4a2f061a 上触发 1 例类型健全性缺陷（内存 0 / 类型 1）：对既有语料 E0515/E0515-P24.jn 做“值位替换为异类字面量”变异，将 impl<T: A | B> Store for W<T> 的 fn key(self) -> T 体改为 return null 后，静态检查器零诊断通过，jrt 运行 good() 报 illtyped（未定义的方法 null.score）。经导出副本实测对照，该缺陷在对照基准 origin/develop（c64d0033）上 100% 同样存在，与本单 S2.3-2a（Arena jrt 运行期语义）完全无关，属基线既有的静态类型检查器缺陷（拟登记台账 D260，Major，类型健全）。按本单规则禁止擅自扩大范围修改 verify/decl_check/ 的类型检查规则，特停单请示处置口径。

## 3. 实测证据与影响面

1) 基准复现：在 origin/develop（c64d0033）导出副本上对最小化复现程序（impl<T: A | B> Store for W<T> 中 fn key(self) -> T { return null }）实跑 jenny check 返回 0 诊断（退出码 0），实跑 jenny run --fn good 报 illtyped（jrt：未定义的方法 null.score，退出码 1），与当前分支完全一致。2) 精确根因：compiler/src/verify/decl_check/literals.ts 中 literalCompatCo 对非 null 字面量在 :175–:181 按 D86（2026-11-16 裁定 ①，next/01 §2.4、core/01 §1.1）与 D189 逐候选类型调用 literalCompatCo(dc, c, fam)；但 fam === "null" 分支（:141–:155）在 :154 提前以 yes(!knownName(dc, n0) && litOpenName(dc, n0)) 返回，未进入逐候选循环，且 litOpenName（:129）对 typeParamSets.has(n) 仍残留 D86 之前的无条件放行逻辑（注释 :64 写“维持现状”），导致 null 被无条件放行进任意类型集约束形参（即使候选 A、B 均不可空）。3) 隔离副本试修实测：在临时副本中为 literals.ts:154 的 fam === "null" 分支补上与 :175–:181 相同的逐候选校验后，spec_corpus --strict 仍为 2013/2013 全通过，fuzz --n 3000 --seed 20280023 从 0/1 降至 0/0（接受 395，干净 300，未验证 95，健全性缺陷 0 内存 / 0 类型，R5b 0）。4) 当前台账最大缺陷号为 D259，若登记则顺延为 D260。

## 4. 备选方案详细对比

- **（推荐）授权本单顺手登记并修复 D260（literals.ts null 类型集逐候选校验），补正反例语料并重验种子 20280023 归零**（选项 A）：优点：改动极小且根因完全清晰（沿用已拍板的 D86 / D137 ② / D189 同一逐候选规则，仅约 6 行代码），临时副本实测既有 2013 条语料零回归、种子 20280023 直接转 0/0，本单可一次闭环过验收；缺点：略微超出 S2.3-2a 纯 Arena jrt 运行期范围，会触及 verify/decl_check/literals.ts（静态检查对既有语料 impact_scan 仍预计零漂移）。
- **不扩大本单范围：将 D260 登记为基线既有缺陷另开修复单，本单按 Arena jrt 范围直接进入独立验收**（选项 B）：优点：严格保持 S2.3-2a 职责纯粹、不触及静态类型检查器；缺点：种子 20280023 在 D260 另单合入前仍会命中该基线缺陷，需在验收记录中豁免该已知基线项。
- **暂挂本单，先在 develop 另开小单修完 D260 合入后再变基复验本单**（选项 C）：优点：职责纯粹且验收时主控 fuzz 零豁免；缺点：多一轮建单、合入与变基往返，拉长 S2.3-2 批次周期。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261125-s2-3-2a-arena-jrt-runtime --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：继续
- 拍板人：human，2026-11-25 20:24:28 +09:00
