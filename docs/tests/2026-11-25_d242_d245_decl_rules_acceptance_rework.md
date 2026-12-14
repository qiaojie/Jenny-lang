# T-20261125-d242-d245-decl-rules 复核验收报告（返工轮）

- **结论：** 退回返工（局部漏路径，根因清晰，属本单 Q5 连带修复范围）
- **验收方：** `claude-acceptance`，2026-11-26
- **验收对象：** `orch/T-20261125-d242-d245-decl-rules` @ `2cc95923`（相对 merge-base `dd856477`，改动 112 个文件）
- **对照基线：** merge-base `dd856477` 只读导出副本
- **交接单：** [`T-20261125-d242-d245-decl-rules.md`](../handoff/T-20261125-d242-d245-decl-rules.md)；任务日志：[`T-20261125-d242-d245-decl-rules.md`](../log/tasks/T-20261125-d242-d245-decl-rules.md)
- **留出探针：** [`2026-11-25_d242_d245_rework_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-25_d242_d245_rework_probes/README.md)

## 1. 主控实测事实（照录，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full` | 通过 41 / 41（E16 规范语料 2161 条，run 2132 / 2132；E23 / E24 健全性缺陷 0 / 0；E34 capability 跳过 0；E36 冲突 0；E37 15 / 15；E40 绕过 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `51 / 21 / 6 / 301 / 106 / 38 / 9`，与起点相同 |
| `impact_scan` | 可比文件 4876 个；预测清单之外的变化 0 处 |
| 新种子 fuzz | 种子 `258726003`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |

## 2. 实施方自报数字核对

| 自报 | 核对 | 结果 |
| :-- | :-- | :-- |
| 新增语料 51 条（A 27、B 3、C 9、D 12） | 对基线 `compiler/tests/spec_corpus/` 逐个清点新增文件 / 目录：E0345 26 + E0216 1 = 27；E0713 3；E0106 5 + E0211 3 + E0339 1 = 9；E0704 12 | ✅ 属实 |
| regress 41 / 41、`--catalog` 一致、`patch_census` 7 项 +0 | 与主控事实一致 | ✅ 属实 |
| 种子 `258726002` 返工后 0 / 0 | 主控本轮换新种子 `258726003` 实测 0 / 0；`fuzz.ts:875` 改动与 D271 卡片描述一致 | ✅ 采信（未重跑旧种子） |
| 撤回变异 M1–M6 全部变红 | 本轮独立做 5 刀（见 §4），全部变红 | ✅ |
| 台账只追加 | 对基线 `docs/ledger/compiler.md` 做 diff：D242、D245 只改总览短状态并在轨迹末尾追加；D269–D271 为新增行与卡片；编号说明 `D268 → D271` | ✅ 只追加 |

## 3. 修法性质逐项核对

| 子项 | 改动 | 性质 | 判断 |
| :-- | :-- | :-- | :-- |
| A（D242） | `patterns.ts` `checkPatternShape` 在 `PatternVariant` 分支统一核对类型头（按 `patHeadName` / `nomName` 声明身份比较、别名展开、显式泛型实参 `typeSame`）；删去 `synth.ts` `bindPattern` 的 D64 ① 平行特判；`PatternErr` 按 `ErrorSingle` / `ErrorAny` / `ErrorUnion` 下钻；`dyn_downcast.ts` 用 `declSegs < path.length` 排除限定变体 | 根本 | ✅ 规则收敛到唯一定义处，净减少一处平行校验 |
| B（D245 ② B2） | `decl_rules.ts` `E0713` 只对 `ThreadLocal<T>`；`FIX[E0713]` 文案同步 | 根本 | ✅ |
| C（D245 ② B3） | `context.ts` 新增 `isValueIdent` / `typeHostNameOf`，6 处宿主解析入口统一排除值标识（含 `statics`） | 根本 | ✅ |
| C 连带（Q5） | `lookupLocalOrStatic` 供 `lvalueType` / `AssignStmt`；`BcModule.statics` + `ownership_checker.ts` `checkAssign` / `ownPlace` 命中静态报 `E0106` / `E0211` | 根本（方向对） | ❌ **按裸名查静态，模块限定写法漏路径，见 §6 F1** |
| D（D245 ③ B4） | `decl_rules.ts` 全局 `shared` 静态经 `predicates.ts` `sendType` 唯一入口判 `Send` | 根本 | ✅ 未另写平行判定 |
| D271 | `fuzz.ts:875` 种子过滤按去后缀主干数 > 1 | 根本（工具） | ✅ Q2 授权范围内 |
| `borrow_cfg` 限定变体下钻 | `build.ts` `PatternVariant` 按 `declSegs` 区分模块限定结构体与限定变体，`BindSel` 带 `owner`；`types.ts` `selType` 在宿主类型推不出时按 `owner` 回退 | 根本 | ✅ 未见按语法形状特判 |

## 4. 撤回变异（临时副本 `/tmp/acc_mut`，测完已删）

| 刀 | 撤回内容 | `spec_corpus --only` 变红 |
| :-- | :-- | :-- |
| MA | `patterns.ts` 类型头不相容判断 `scrut !== patOwner` 置假 | E0345-N323～N328、N330、N331 等多条“缺 E0345” |
| MB | `decl_rules.ts` 恢复 `hasTls \|\| isThreadLocal` 套 `E0713` | E0713-P2“多 E0713” |
| MC | `context.ts` `isValueIdent` 去掉 `statics` | E0106-N51、P14、P15，E0211-N66，E0339-N177（多 E0348 / 缺 E0339） |
| MD | `decl_rules.ts` `sendType(...) === "no"` 置假 | E0704-N2～N11 “缺 E0704” |
| MQ5 | `ownership_checker.ts` `ownPlace` 静态分支置假 | E0211-N64、N65、N66“缺 E0211” |

五刀全部变红，现有语料对每项修复都有锁定。撤回后副本与导出副本 `compiler/src` 逐字节一致（`diff -r` 无输出）。

## 5. 留出探针（五维）

完整表见[探针 README](../design/archive/v0.2-acceptance-probes/2026-11-25_d242_d245_rework_probes/README.md)。

- **A（D242）**：本地（`impl` 内 `self` 同型 / 异型、泛型 `impl`、别名实参、别名被测值、嵌套变体载荷、元组载荷、`str`、`gc`、类型形参字段、`catch` 后 `AnyError`、`dyn` 向下转型正例）、成员导入 + 模块限定 + 跨包同名（枚举变体正反）、配对 `.jni`（枚举 / 结构正反）共 15 个探针，**全部符合期望**，近邻正例零误拒。
- **B（D245 ② B2）**：`@tls static` 持含 `BumpArena` 结构零诊断（基线 `E0713`）。✅
- **D（D245 ③ B4）**：别名、枚举载荷、`Vec<handle S>` 反例均报 `E0704`；`Vec<String>`、`i64` 载荷枚举、别名 Send 结构、`rwlock` 平凡结构正例零误拒。✅
- **C（D245 ② B3 + Q5 连带）**：本地与成员导入维度全部符合（复合赋值、全局 `static` 赋值、`mut` 实参、成员导入 `own` / 赋值 / `drop` / `own self`）。**模块限定维度漏报**，见 §6 F1。

## 6. 发现

### F1（本单范围内，健全性计 1）：模块限定访问静态绑定时 Q5 连带修复失效

- **现象（head 与 base 同为 0 诊断）：**
  - `eat(own pkga.T_DOC)`（跨包模块限定 `own`，应 `E0211`）：0（探针 `c6`）；
  - `pkga.T_DOC.n = 2`（应 `E0106`）：0（`c7`）；
  - `pkga.T_DOC.take()`（`own self`，应 `E0211`）：0（`c10`）；
  - `pkga.T_DOC.inc()`（`mut self`，应 `E0106`）：0；同文件 `bump(mut pkga.T_DOC)` 正确报 `E0106`（`c13`）；
  - 同包兄弟模块 `ext.T_DOC.n = 2`、`ext.G = new shared(mutex) 2`、`own ext.T_DOC`、`ext.T_DOC.take()` 四格全漏，只剩一条无关的 `E0312`（`c12`）。
  - 对照：成员导入写法 `import pkga.{T_DOC}` 后 `own T_DOC` / `T_DOC = ..` / `drop T_DOC` / `T_DOC.take()` 均已正确报码（`c5`、`c8`、`c9`）。
- **规范：** core/02 §3.1 第 9 条（`static` 与 `@tls static` 绑定只读，不可重赋值，也不可 `mut` 借用，报 `E0106`）、第 4 条与 §3.4 第 3 条（非拥有绑定不可 `own` / `drop`，报 `E0211`）。条文不区分访问写法。
- **根因：** 模块限定路径的根名是模块名。`ownership_checker.ts` `checkAssign` 用 `this.model.statics?.has(st.base)`、`ownPlace` 用 `this.model.statics?.has(path.name)`，`decl_check` 用 `lookupLocalOrStatic(dc, t.base, env)`，三处拿到的都是 `pkga` / `ext`，查不到静态，按 `lookup === null` 静默放行；`mut self` 调用路径同样没有把限定根解析到静态声明。`BcModule.statics` 也只收裸名，不带模块身份。
- **为何属本单：** Q5 由用户拍板纳入本单；设计卡 §6.5 承诺 B / C 覆盖“本地、成员导入、模块限定、跨包同名”，FC-7 写明“禁止在 `lookup === null` 时静默放行”。本单新增语料只有模块限定**读**的正例（`E0106-P15` 的 `pkga.T_DOC.get()`），没有模块限定写 / 消费的反例。
- **健全性：** `own pkga.T_DOC` 把只读静态槽的值移出，之后静态仍按原值使用、域拆除时还会再析构一次（双重析构 / 移后使用风险），属内存健全性缺口；按本单范围内新发现计入 `soundness_defects = 1`（同一根因）。基线同样漏报，不是本单引入。

## 7. 返工要求

1. 把静态根识别从“按裸名查集合”改为“按声明身份解析”：`pkga.T_DOC` / `ext.T_DOC` 这类模块限定路径（经 resolver 的 `declRefs` / `declKey`，与成员导入同一张表）要在 `checkAssign`、`ownPlace`（含 `drop`、`own self` 接收者）、`mut self` 方法接收者与 `decl_check` `lvalueType` / `AssignStmt` 中识别为静态根。不要再按语法形状另加一张平行表。
2. 补反例语料（一分支一文件，`vnext: true`，`exec: skip` 理由同 D269）：跨包模块限定 `own` / 字段赋值 / 整体赋值 / `own self` / `mut self`；同包兄弟模块限定的同样几格（可参照探针 `c6`、`c7`、`c10`、`c12`、`c13`）。补一条模块限定只读访问 + 同名局部的近邻正例，确认零误拒。
3. 撤回变异：撤回新加的限定根识别后，新反例须变红。
4. 门禁照旧：regress 全绿、`--catalog` 一致、`impact_scan` 零预测外变化、新种子 fuzz 0 / 0；任务日志补“返工轮 2”一节并标修法性质。

## 8. 台账与提案

- 结论为退回返工，`D242`、`D245`、`D271` **不追加“已验收”**。
- 本单未落地提案，无提案状态要收尾。
- F1 属本单范围，退回实施线修复，**不新登记台账**。
- 按用户 Q1 备注“是否可以让验收线开个小单把规范回填？”，已开立规范回填小单交接单 [`T-20261126-pattern-head-spec-backfill.md`](../handoff/T-20261126-pattern-head-spec-backfill.md)（B 级规范缺陷，Q1–Q5 已拍板口径写成条文，依赖本单合入后开工；执行方与排期待用户指派）。

## 需留意事项（告知）

1. 新开立规范回填小单 `T-20261126-pattern-head-spec-backfill`（应用户 Q1 备注），本单合入后开工，执行方待用户指派。
2. F1 模块限定静态写 / 消费漏报基线同样存在，但属本单 Q5 范围，退回实施线修复，未另登台账。
3. `D269`（`jrt` 无 `StaticDecl`）、`D270`（`@tls static` 漏查 `TreeOnly` `E0335`）仍开放，本单新增的 `static` 正例语料按 `D269` 标 `exec: skip`，执行层覆盖面为 0。
4. `checkPatternShape` 对被测类型推不出或未知名（`<opaque>`、`<ext_opaque>`、未登记名）不做类型头核对，按 surface/02 §7 外部放行口径失败开放；本轮留出探针未见因此漏报。

## 流程摩擦

- 无。
