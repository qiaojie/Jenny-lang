# 任务日志：T-20261201-s2-6-3-gen-integration（`S2.6-3` `gen.ts` / `run.ts` 全量接入共用降级层、`GC_AUDIT_*` 差分分类与审计默认翻转为 `"normal"`）

- **任务 ID：** `T-20261201-s2-6-3-gen-integration`
- **批次：** `B-20261201-s2-6-3-gen-integration`
- **交接单：** [`docs/handoff/T-20261201-s2-6-3-gen-integration.md`](../../handoff/T-20261201-s2-6-3-gen-integration.md)
- **结构设计卡：** [`docs/plan/archive/s2_6_lower_layer_design.md`](../../plan/archive/s2_6_lower_layer_design.md) v3（§3.5、§4.1、§4.2 C、§4.3、§4.5、§4.6、§5.2、§6、§7.1～§7.3 及勘误）
- **工作分支：** `orch/T-20261201-s2-6-3-gen-integration`（起点 `307371b6`，对照基准 `develop` = `origin/develop` = `ef362225`，已含 `S2.6-2a` `c3e9ae54` 与 `S2.6-2b` `0d23b7bf`）
- **执行方：** `agy-code`
- **状态：** 🔎 自检通过，待独立验收

---

## 1. G0 基线与计划

- **基准环境**：`develop` = `ef362225`，起点 `HEAD` = `307371b6`，工作区干净。
- **起点基线全量回归实测**（`cd compiler && node tools/regress.ts && node tools/regress.ts --catalog`）：
  - **44 / 44 项通过**，总墙钟 **338.2s**，`--catalog` 出处 309 个 ID / 清单 309 个 ID 一致；
  - `E18`（`jrt_tests.ts`）：1.9s（121 passed）；
  - `E20`（`exec_tests.ts`）：30.5s（129 passed）；
  - `E23`（`ref_exec.ts`）：21.2s（接受且干净 544；接受但未验证 225；健全性缺陷 0（内存）/ 0（类型）；已知缺口 0；拒绝且违例 282；拒绝且 illtyped 327；疑似误拒 186；内存规则拒绝但未验证 103；非内存规则拒绝 1054）；
  - `E24`（`fuzz.ts`）：14.0s（接受 116 [干净 85，未验证 31，健全性缺陷 0/0]；拒绝 564 [违例 66，illtyped 179，内存规则拒绝且无违例 61，内存规则拒绝但未验证 37，非内存规则 221]；疑似误拒率 52.1% [61 / 117]）；
  - `E43`（`lower_import_guard`）：0.9s（24 文件，0 违规，自检 29/29）；
  - `E44`（`gc_lower_tests`）：0.7s（26 通过，0 失败）。

- **影响面预测（不改任何静态检查器诊断规则；静态诊断零变化；运行时默认审计切 `"normal"` 且非 `UniqueMove` 守卫收窄不改变任何现有可观察结果）**：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 2. 做了什么（实施记录）

1. **共用降级层接入与 `T18` 退役（`compiler/src/backend/js/gen.ts`）**：
   - `JsGen.generate()` 对含 `gc` 语法节点的闭世界输入调用 `buildLowerGcInput` + `lowerModuleGc`（严格无 `gc` 的闭世界程序跳过降级，保证零额外 `defineGcType`/影子帧与零可观察变化）；在 `install(rt, J)` 顶部按 `typeTable` 顺序发射 `rt.defineGcType(idx, desc)`；对含强 `gc` 记录载荷枚举补齐 `rt.defineEnum(..., recordFields)`（U9）；导出 `GenResult.gcGuardAuditReport`。
   - 全部函数 / 方法 / 闭包 / `test` / `assert` 与 trait 默认方法（经 `defaultMethodPlans` / `defaultMethodClosurePlans` 按 `impl` 隔离）接入影子帧与复合根发射，缺失计划即抛 `FC-7` 内部断言；覆盖 `W2-4` 借用形参、`mut` 形参写穿刷新、`nullifyPoints`、`returnTransitRoot` 双轨保活（`pushReturnTransit` + `__ret_slot`/复合根）、6 类无名临时、`KA` 守卫槽与 `dictCode` 泛型 `J.withGcDesc`。
   - 分配点按计划注入 `allocTypeIdx` / `closureEnvTypeIdx` / `handlePayloadTypeIdx` 及泛型 `typeDicts`，`new gc` / `new gc fn` 经 `rt.gcAllocFromLoc` / `rt.gcFnFromLoc` 走机制 3。
   - 所有 `KA`/`KB` 守卫与写检查点改读 `this.gcLower.guardSites`（默认方法按 `ownerImpl` 查 `byDefaultMethod`），**彻底删除 11 个旧 `// TEMP(T18)` 方法及全部 `// TEMP(T18)` 注释**（`git grep 'TEMP(T18)' compiler/` **0 命中**；11 个旧方法名在 `gen.ts` **0 命中**）。
2. **共用降级层接入修正（`compiler/src/backend/lower/{gc_guards,gc_roots,gc_typeinfo,index}.ts`）**：
   - `gc_guards.ts`：统一 U3 `site` 口径与 `gen.ts` 现行 `file:line:col` 对齐，移除 `// TEMP(T18)` 头注释；补齐 `forGcIterByStmt` / `matchGcAnchorByExpr` / `narrowNegated` / `.iterate()`/`.enumerate()` 解包与函数值被调者守卫。
   - `gc_roots.ts`：补齐简写 `FieldInit`、装箱闭包捕获、`AssignStmt` `rhsTmp`、`while && is`、`forGcIter` 与 `forOwn` 容器/模式临时根。
   - `gc_typeinfo.ts`：修正两处接入期实测缺陷（见“修法性质汇总”与“需留意事项”）：① 栈复合宿主（`StructDecl`/`EnumDecl`/`TypeTuple`/`TypeArray`/`TypeResult`/结构内建）透传 `allowStackView`（栈上仅含非拥有视图时退回 `0` 不留空表项，堆/白盒容器仍按 `allowStackView: false` 失败关闭）；② 修正 `SlotPut<T>` 描述符仅 `Full` 变体携带元素描述符（`Placed` 为 `isize`）。
   - `index.ts`：`buildLowerGcInput` 默认从输入 `ImplDecl` 的 `AssocTypeBinding` 构建 `defaultResolveAssoc`（供未显式传 `resolveAssoc` 的调用方解析具体关联类型投影，保持零 `verify/` 依赖，满足 `E43`）。
3. **运行时默认翻转与接入修正（`compiler/runtime/{gc_rt,gc_audit,jrt}.ts`）**：
   - `gc_rt.ts:350`：将 `gcAuditMode` 默认值由 `"off"` 翻转为 `"normal"`；`jrt.ts` 同步选项注释；`T17` 原样保留。
   - `jrt.ts` / `gc_rt.ts` / `gc_audit.ts`：补齐 `dropValue("hfn")` `finally` 原位摘除 `env` 绑定根、`lwrite(path=[])` / `swapWriteLoc(path=[])` 写穿同步宿主直绑影子槽（不碰被调 `mut` 形参槽）、`storage("hfn")` 对含拥有 `env` 的装箱闭包返回 `"unique"`（保证 `gcFnFromLoc` 正确移出临时槽），以及泛型 `typeDicts` 在 `HfnV.dicts` / `GcObj.typeDicts` / `Box.typeDicts` / `HandleEntry.typeDicts` 的传播（`E18` #122/#123 锁死）。
4. **`D330` 根治与 CLI（`compiler/src/backend/js/run.ts`、`compiler/src/jenny.ts`）**：
   - `run.ts`：新增 `J` 运行期辅助（含 `J.cellGcVal` / `J.unwrapRetGcDirect` 对畸形变异体报 `TypeConfusion`）、`Loaded.gcGuardAuditReport` / `gcLower`；通过 `driverTypeIdx` / `driverHoldTmp` / `driverTakeTmp` 根治 `D330`（覆盖 `Vec` / `struct` / `enum` / 数组 / 切片 / 元组 / `gc` / `handle` 与多 `own` 实参，构造完成后原子移交，不按站点名特判绕过）。
   - `jenny.ts`：`run` 子命令新增 `--gc-audit=<off|normal|stress>`（兼容空格写法，非法值退出 1）、`--gc-guard-audit`（确定性表格 + `--json` 严格 JSON）、`--golden-events[=<out.ndjson>]`（写文件或纯 NDJSON 标准输出）；三开关默认关闭、零输出变化。
5. **`GC_AUDIT_*` 差分与模糊分类（`compiler/src/backend/js/corpus.ts`、`compiler/tools/{ref_exec,fuzz}.ts`）**：
   - `corpus.ts` 导出 `isGcAuditViolation`、`hasGcAuditViolation`、`gcAuditViolationTags`、`parseGcAuditCliArg` 及纯函数分流器 `classifyRefExecUnit`、`classifyNegOutcomes`、`classifyFuzzEval`；`isBad` 排除 `isGcAuditViolation`。
   - `ref_exec.ts`（含 `--neg` / `--neg-arena`）与 `fuzz.ts` 接入 `--gc-audit=<mode>` 透传，任何 `GC_AUDIT_*` 无论检查器结论是接受、拒绝还是 `knownGap` 均抢先分流进独立 `auditDefects` 并强制退出码 `1`，绝不进入 `rejectedBad` / `knownGap` / `CAPTURE_TAGS` / `ARENA_CAPTURE_TAGS` / `captured`。
6. **测试、黄金事件流合同夹具与 `patch_census.py`（U7）**：
   - 新增 3 份黄金事件流夹具 `compiler/tests/golden_events/gc/{01_lifecycle_shadow_weak,02_composite_drop_hook,03_guard_ka_kb}.{jn,ndjson}`，合计覆盖全部 11 类现行事件。
   - `E20`（`exec_tests.ts`）新增 13 组测试（129 → 142）：S11 默认 `"normal"` 锁、`D330` 5 形态 `stress` 回归、20 格压力矩阵（含 6 类无名临时、4 个钩子安全点正例与 `m02_w24_direct` S1 锁）、黄金事件流逐字校验、U5 守卫报告 vs 生成代码 1:1 差分、U8 全语料 `typeTable` 校验、S9 纯函数分流锁、S10 默认方法闭包多 `impl` + `FC-7` 断言、T17 强环保留 + U10 残留守卫探针、CLI 开关单测。
   - `E18`（121 → 123）与 `E44`（26 → 27）补齐新锁；`docs/tests/patch_census.py` 加入 `backend/lower/` 四文件（U7）。

---

## 3. U1～U11 衔接项处理表

| 编号 | 衔接项 | 处理结果 |
| :-: | :--- | :--- |
| **U1** | 根治 `D330`（自动驱动构参在建容器/多实参保根） | 已落地于 `run.ts`（`driverTypeIdx`/`driverHoldTmp`/`driverTakeTmp`/`driveEx`）；`E20` #131 覆盖 `r01_driver_vec_gc` + `struct`/`enum`/元组/多 `own` 实参 5 格 `stress` 回归并通过 S8 撤回变异；台账 `D330` 更新为“待独立验收”。 |
| **U2** | Trait 默认方法体按 `ownerImpl` 查 `defaultMethod*` | 已落地于 `gen.ts`（`defaultMethodPlans`/`defaultMethodClosurePlans`/`defaultMethodClosureEnvTypeIdx` + `guardSites.byDefaultMethod`）；`E20` #140（S10）端到端验证双 `impl` 默认方法闭包 + `FC-7` 缺失断言。 |
| **U3** | 守卫报告 `site` 与 `gen.ts` 运行期一致 | 已统一 `lower/gc_guards.ts` 报告 `site` 为 `file:line:col`（零改变现有违例文案与位置）；`E44` #27 与 `E20` #137（U5）双锁。 |
| **U4** | 静态排除的 `isUniqueAt` 守卫清点与零差异证明 | 全量扫描 `spec_corpus` 42 个含 `gc` 被接受单元，仅 1 处排除：`E0215/E0215-P2.jn:11:3`（`for x in d.items`，`d.items: Vec<i64>` 属复制型 `TrivialCopy` 遍历，按 `next/03 §8.4` 无需循环级读守卫；原 `gen.ts` 保守误发，`lower/gc_guards.ts` 精准排除）；`E23` `--gc-audit=off` vs 默认逐单元零差异且该用例结果完全不变。 |
| **U5** | 成对默认方法条目：报告 = 生成代码调用点 1:1 | `E20` #137 扫描 `spec_corpus` 全量含 `gc` 接受单元与多 `impl` 默认方法夹具，断言 `gcGuardAuditReport.entries` 与生成 JS 中 6 类守卫调用点多重集逐条相等。 |
| **U6** | `lowerModuleGc` 前确保全局名字表已安装 | `gen.ts:507`/`525` 安装完 `installNameTable(genFiles, genKeys)` 后再于 `:557` 调用 `buildLowerGcInput` + `lowerModuleGc`。 |
| **U7** | `docs/tests/patch_census.py` 加入 `backend/lower/` 四文件 | 已加入 `gc_typeinfo.ts`、`gc_roots.ts`、`gc_guards.ts`、`index.ts`；增减见 §7。 |
| **U8** | `typeTable` 与运行时 `defineGcType` 全语料契约对照 | `E20` #138 遍历全部 `spec_corpus` 含 `gc` 接受单元，断言全部非零描述符通过 `rt.defineGcType` 严格校验且长度一致。 |
| **U9** | 含强 `gc` 记录载荷枚举填 `defineEnum.recordFields` | 已落地于 `gen.ts`（收集 `enumRecordGcNames` 并在 `emitEnum` 传 `recordFields`）；`E20` #133 `m10_enum_record.jn` 在 `stress` 下验证通过。 |
| **U10** | 域结束残留守卫断言验证 | `E20` #141 构造人为未退出守卫探针，断言 `runOne` 判 `fail` 并含“未释放 gc 隐式守卫”。 |
| **U11** | 退役 `T18`（删除 `gen.ts` 11 个旧方法及全部 `// TEMP(T18)` 注释） | 已彻底删除 `gen.ts` 11 个旧 `T18` 方法及全部 `// TEMP(T18)` 注释（`git grep 'TEMP(T18)' compiler/` 0 命中）；`docs/ledger/compiler.md` 与 `MEMORY.md` §1 同步标为已退役（待独立验收）。 |
| **测试夹具适配** | `jrt_tests.ts` 原 17 处无影子帧原始 API 测试适配默认 `"normal"` | 因默认 `gcAuditMode` 翻转为 `"normal"`，原 17 处直接调 `rt.gcAlloc`（未建影子帧）的早期单元测试显式传 `gcAuditMode: "off"`，#119 锁默认 `"normal"`，`E18` 124/124 通过。 |

---

## 4. 防线清单回填（设计卡 §6 `FC-1`～`FC-17`）

| 编号 | 防线领域 | 落地位置（`文件:行号`） | 出处 / 状态 |
| :-: | :--- | :--- | :--- |
| **`FC-1`** | `E43` 导入方向守卫 | `compiler/tools/lower_import_guard.ts:290-350` | `S2.6-1` 落地；本单 `E43` 24 文件 0 违规（29/29） |
| **`FC-2`** | `gc_typeinfo` 单一谓词 | `compiler/src/backend/lower/gc_typeinfo.ts:213-229`, `:334-342`, `:422-426` | `S2.6-2a` 落地；`gen.ts` 零第二份 `hasGc` |
| **`FC-3`** | `gc_typeinfo` 未知/未归一投影 | `compiler/src/backend/lower/gc_typeinfo.ts:345-362`, `:398-408`, `:490-496`, `:637-644` | `S2.6-2a` 落地；本单 `lower/index.ts:368-399` 补默认 `resolveAssoc` |
| **`FC-4`** | `gc_typeinfo` 范围外宿主 | `compiler/src/backend/lower/gc_typeinfo.ts:394-396`, `:725-742`; `compiler/src/backend/lower/gc_roots.ts:352-360` | `S2.6-2a` 落地；`gen.ts:563-576` 转入 `GenResult.unsupported` |
| **`FC-5`** | `gc_typeinfo` 白盒容器完备 | `compiler/src/backend/lower/gc_typeinfo.ts:138-161`, `:512-527`; `compiler/runtime/gc_rt.ts:1735-1793` | `S2.6-2a` / `S2.6-2b` 落地 |
| **`FC-6`** | `gc_typeinfo` 擦除与泛型字典 | `compiler/runtime/gc_rt.ts:1830-1900`; `compiler/src/backend/js/gen.ts:4382-4430`, `:5510-5530`; `compiler/src/backend/js/run.ts:154-156`, `:420-436` | `S2.6-2b` 落地运行期断言；本单补齐 `gen.ts`/`jrt.ts` `typeDicts` 传递与 `E18` #123 锁 |
| **`FC-7`** | `gc_roots` 蓝图测试/闭包全覆盖 | `compiler/src/backend/lower/gc_roots.ts:1058-1155`; `compiler/src/backend/js/gen.ts:957-973` | 本单落地 `lookupFnPlan` 缺失即抛 `FC-7` 内部错误；`E20` #140（S10）锁死 |
| **`FC-8`** | `gc_roots` 借用形参与 `mut` 同步 | `compiler/src/backend/js/gen.ts:2109-2114`, `:6230-6252`; `compiler/runtime/jrt.ts:1615-1628`; `compiler/runtime/gc_audit.ts:555-565` | 本单落地借用形参入槽与跨帧 `mut` 刷新；`E20` #132（S1）与 `E18` #122 锁死 |
| **`FC-9`** | `gc_roots` 死槽与返回中值 | `compiler/src/backend/js/gen.ts:1060-1067`, `:2460-2502`, `:4033-4037`, `:4445-4452` | 本单落地死槽置空与返回中值双轨保活；`E20` #135（S3/S4）锁死 |
| **`FC-10`** | `gc_roots` 先析构后摘根 | `compiler/runtime/jrt.ts:1630-1655`; `compiler/src/backend/js/gen.ts:1078-1094`, `:2493-2502` | `S2.6-2b` 重构原位摘根；本单补 `dropValue("hfn")` 摘根与 `finally` `gcShadowPop`；`E20` #135（S6）与 `E18` #122 锁死 |
| **`FC-11`** | `gc_rt` `MarkStack` 迭代深度 | `compiler/runtime/gc_rt.ts:1340-1368`, `:1500-2075`; `compiler/src/backend/js/run.ts:78-85`, `:152-157` | `S2.6-2b` 落地迭代追踪与 `gcShadowSet` 类型断言；本单 `run.ts` 对畸形变异体转 `TypeConfusion` |
| **`FC-12`** | `gc_rt` 第 5 类句柄表 `Deferred` | `compiler/runtime/gc_rt.ts:2015-2026`; `compiler/runtime/gc_audit.ts:570-580`, `:640-660`; `compiler/src/backend/js/gen.ts:4409-4413` | `S2.6-2b` 落地句柄表扫描；本单 `gen.ts`/`run.ts` 注入 `payloadGcTypeIdx` + `typeDicts`；`E20` #134（S5）锁死 |
| **`FC-13`** | `gc_audit` 独立真值完备（`G1`） | `compiler/runtime/gc_audit.ts:75-185` | `S2.6-2b` 落地 |
| **`FC-14`** | `gc_audit` `JRT-INV-1` 静止安全点与守恒 | `compiler/runtime/gc_audit.ts:240-255`, `:320-370`; `compiler/runtime/jrt.ts:1710-1775` | `S2.6-2b` 落地；本单 `gc_rt.ts:350` 翻转默认 `"normal"` |
| **`FC-15`** | `gc_audit` 过标记/死槽与差分分类拦截 | `compiler/runtime/gc_audit.ts:517-755`; `compiler/src/backend/js/corpus.ts:179-375`; `compiler/tools/ref_exec.ts:144-275`; `compiler/tools/fuzz.ts:1185-1525` | 本单落地 `isGcAuditViolation` 与 `auditDefects` 硬失败分流；`E20` #139（S9）锁死 |
| **`FC-16`** | `golden_stream` 无地址与模式守卫 | `compiler/runtime/golden_stream.ts:183-510`; `compiler/src/jenny.ts:390-415`; `compiler/tests/golden_events/gc/*.ndjson` | `S2.6-2b` 落地校验器；本单落地 `--golden-events`、3 份合同夹具与 `E20` #136/#142、`E37` 15/15 |
| **`FC-17`** | `gc_audit` 真值失配 vs 降级缺陷诊断隔离 | `compiler/runtime/gc_audit.ts:340-375`, `:498-500` | `S2.6-2b` 落地；本单 S8 撤回变异实测命中 `GC_AUDIT_TRUTH_INCONSISTENT` |

---

## 5. G4 提交态实测验证

### 5.1 回归与静态门禁（干净导出树 `5f58a0d9` + 补 `9ec8f7ed` 验证）

| 检查项 | 实测结果 |
| :--- | :--- |
| `cd compiler && node tools/regress.ts` | **44 / 44 通过**（总计 **344.3s**） |
| `cd compiler && node tools/regress.ts --catalog` | **309 / 309 一致** |
| `cd compiler && npx tsc -p .` | **0 错误** |
| `npm --prefix tools run typecheck` | **0 错误** |
| 四项 `*-check`（grammar/diag/attr/builtin） | **全部零漂移**（144 码 / 11 属性 / 56 类 352 方法） |
| `E18`（`jrt_tests.ts`） | **123 passed**（2.0s） |
| `E20`（`exec_tests.ts`） | **142 passed**（35.4s；新增 20 格压力矩阵单独耗时 **0.32s**） |
| `E37`（模块级状态守卫） | **15 / 15 一致**（零新增模块级可变状态） |
| `E43`（导入方向守卫） | **24 文件，0 违规**（白名单 2 项命中 2 处，自检 29/29） |
| `E44`（`gc_lower_tests.ts`） | **27 通过，0 失败**（0.7s） |
| `impact_scan.ts`（`307371b6` vs `HEAD`） | **6804 / 6804 相同**；新增拒绝 0、新增接受 0、其他诊断变化 0（仅新增 3 份黄金事件流 `.jn`） |
| `zero_diff.ts --base 307371b6 --cur HEAD` | 工具基准侧 `fuzz` 子进程以退出码 1 中断（`ENOENT fuzz_3404003.jsonl`，工具年久失修，按交接单 §5.1 未修改 `zero_diff.ts`）；已由 `impact_scan` 0 差异 + `E23` `--gc-audit=off` vs 默认逐单元 `diff -u` **0 差异**完整替代覆盖 |

### 5.2 审计实测（`ref_exec` 与批次新种子 `fuzz`）

- `node tools/ref_exec.ts`（默认 `"normal"`）：`接受且干净 544；接受但未验证 225；健全性缺陷 0（内存）/ 0（类型）；审计缺陷 0；已知缺口 0；拒绝且违例 282；拒绝且 illtyped 327；疑似误拒 186；内存规则拒绝但未验证 103；非内存规则拒绝 1054`（与起点 `307371b6` 逐位一致）。
- `node tools/ref_exec.ts --gc-audit=stress`：同上，**审计缺陷 0**，健全性缺陷 0/0。
- `node tools/ref_exec.ts --neg`：360 单元，**GC 审计缺陷 0**，独立捕获 119，退出码 0；`--neg-arena`：退出码 0。
- `node tools/fuzz.ts --n 1000 --seed 1 --show 0`（`E24` 默认 `"normal"`）：`接受 116（干净 85，未验证 31，健全性缺陷 0/0）；拒绝 564（违例 66，illtyped 179，内存规则拒绝且无违例 61，内存规则拒绝但未验证 37，非内存规则 221）；疑似误拒率 52.1%（61 / 117）；审计缺陷 0`（与起点 `307371b6` 逐位一致）。
- 批次新种子 `696003000`（已登记至 `docs/orchestrator/batches/B-20261201-s2-6-3-gen-integration/fuzz_seeds.json`，`phase: "IMPLEMENTING"`，未触全局 `docs/tests/fuzz_seeds.json`）：
  - `node tools/fuzz.ts --n 3000 --seed 696003000 --show 0`（默认 `"normal"`）：2000 变异体、194,089 步，接受 329（干净 244，未验证 85，**健全性缺陷 0/0**），拒绝 1671（违例 208，illtyped 536），**审计缺陷 0**，R5b 违例 0；
  - `node tools/fuzz.ts --n 3000 --seed 696003000 --show 0 --gc-audit=stress`：同上，**健全性缺陷 0/0、审计缺陷 0**。

### 5.3 同机耗时对比（实测）

| 指标 | 起点基线 `307371b6` | 本单提交态（默认 `"normal"`） | 增减 / 目标对照 |
| :--- | --: | --: | :--- |
| 全量 `regress.ts`（44 项合计） | `338.2s` | `344.3s` | **+6.1s（+1.8%）**（目标 < 5%，达标） |
| `E20`（`exec_tests.ts`） | `30.5s`（129 项） | `35.4s`（142 项） | +4.9s（含 13 组新增端到端/CLI/全语料校验测试） |
| `E20` 20 格压力矩阵单独计时 | — | **`0.32s`（318.4 ms）** | 目标 < 3s，**达标** |
| `E23`（`ref_exec.ts`） | `21.2s` | `21.1s` | -0.1s（-0.5%） |
| `E24`（`fuzz.ts` seed 1） | `14.0s` | `14.2s` | +0.2s（+1.4%） |

### 5.4 11 刀撤回变异实测（导出副本 `/tmp/jenny-s263-mut-*`，全部清理，不脏工作区）

| 编号 | 撤回变异 | 门禁退出码 | 实测精准失败输出行 |
| :-: | :--- | :-: | :--- |
| **S1** | `gen.ts:2112` 不为 `W2-4` 借用形参（`p.mode === null`）发 `gcShadowSet` | `1` | `AssertionError: m02_w24_direct 在 stress 下应 pass，实得 violation: [GC_AUDIT_MISSED_ROOT] 直接根对象 Node#1（分配于 m02_w24:1:1，真实持有槽 scope[1].x）未被影子帧或复合根登记 @m02_w24_direct.jn:4:20` |
| **S2** | `gc_typeinfo.ts:447` `heap_box` 返回 `0` 不穿透 | `1` | `AssertionError: m08_vec.jn:m8 在 gcAuditMode=stress 下应 pass，实得 violation: [GC_AUDIT_MISSED_ROOT] 直接根对象 Leaf#3（分配于 m08_vec.jn:9:33，真实持有槽 scope[2].bs[0].*box.leaf）未被影子帧或复合根登记 @m08_vec.jn:10:33` |
| **S3** | `gen.ts:4036` 撤回 `own` 移交后置空 | `1` | `AssertionError: test_gc_for_desugar 须正常运行通过，实得 violation: [GC_AUDIT_DANGLING_ROOT] [STALE_COMPOSITE_NOT_CLEARED] 复合根 #2(stack_local:nds) 宿主槽 nds 已移交（moved），但 trace_fn 仍返回 2 条残留强边 @gc_for_desugar.jn:17:23` |
| **S4** | `gen.ts:2464`/`2500` 撤回返回中值 `pushReturnTransit`/`popReturnTransit` | `1` | `Error: jrt 内部断言：gcShadowPop：违反严格 LIFO 顺序，栈顶为 #3，尝试弹出 #2 @m18_4_temp_ret.jn:15:3`（仅删 `pushReturnTransit` 时亦报 `popReturnTransit 栈顶不匹配`） |
| **S5** | `gen.ts:4410` `newHandle` 传 `payloadGcTypeIdx = 0` | `1` | `AssertionError: m16_handle_live.jn:m16 在 gcAuditMode=stress 下应 pass，实得 violation: [GC_AUDIT_MISSED_TRACE] 句柄表项 [0:Live](gcTypeIdx=0) 漏追踪到 Leaf#1（真值 1 条，描述符 0 条） @m16_handle_live.jn:6:23` |
| **S6** | `gen.ts:2493-2501` 将 `gcShadowPop` 提前到 `unwindTo` 之前 | `1` | `AssertionError: m18_4_temp_ret.jn:m18_4 在 gcAuditMode=stress 下应 pass，实得 violation: [GC_AUDIT_MISSED_ROOT] 直接根对象 Leaf#1（分配于 m18_4_temp_ret.jn:14:22，真实持有槽 inFlight[0:return_transit]）未被影子帧或复合根登记 @m18_4_temp_ret.jn:6:24` |
| **S7** | `lower/index.ts` 插入 `import { generateJs } from "../js/gen.ts"` | `1` | `E43 ❌ src/backend/lower/index.ts:29 -> ../js/gen.ts（规则：backend/lower/ 禁止导入 backend/js/）` |
| **S8** | `run.ts:384` 撤回 `driverTypeIdx` 驱动登记（返回 `0`） | `1` | `Error: jrt 内部断言：GC_AUDIT_TRUTH_INCONSISTENT: 对象 Node#1（分配于 <自动驱动>）rc=1 != TrueTotalInDeg=0 [漏记(TrueTotalInDeg < rc)]（scopes=0, temps=0, htab=0, liveObjs=0, inFlight=0）@<自动驱动>` |
| **S9** | `corpus.ts:257` 撤回 `classifyRefExecUnit` 的 `GC_AUDIT_*` 抢先分流 | `1` | `AssertionError: accepted + GC_AUDIT_MISSED_ROOT 必须进 auditDefect` |
| **S10** | `gen.ts:970` 默认方法闭包缺计划时返回 `null` 代替抛 `FC-7` | `1` | `AssertionError: Missing expected exception: FC-7：默认方法体内闭包缺少 FnShadowPlan 时必须抛内部错误，不得静默不发影子帧` |
| **S11** | `runtime/gc_rt.ts:350` 将默认 `gcAuditMode` 改回 `"off"` | `1` | `AssertionError: Runtime 默认 gcAuditMode 必须为 normal` |

---

## 6. 修法性质汇总与台账更新

- **台账更新**：
  - `T18`：已在 `docs/ledger/compiler.md` 状态列追加“→ 已退役（`S2.6-3`，待独立验收）”，同步更新 `MEMORY.md` §1“在用临时措施”表述。
  - `D330`：已在 `docs/ledger/compiler.md` 总览表更新为“待独立验收”，详情卡片状态轨迹末尾追加本单根本解决记录。
  - 新增台账编号：0（本单未新登记缺陷/临时措施）。
- **修法性质汇总**（根本 **7** 项 / 补丁 **0** 项 / 临时措施 **0** 项）：
  1. `gen.ts` 全量消费 `lowerModuleGc` 并退役 `T18` 11 个旧方法：**根本解决**。
  2. `run.ts` 根治 `D330` 驱动构参全程挂根：**根本解决**。
  3. `corpus.ts` / `ref_exec.ts` / `fuzz.ts` 独立 `auditDefects` 纯函数分流：**根本解决**。
  4. `gc_typeinfo.ts` 栈复合宿主 `allowStackView` 透传 + `SlotPut` 仅 `Full` 变体携带元素描述符：**根本解决**（已补 `E44` #27 锁）。
  5. `lower/index.ts` `buildLowerGcInput` 内建 `AssocTypeBinding` 默认 `resolveAssoc`：**根本解决**（保持零 `verify/` 导入，`E43` 0 违规）。
  6. `jrt.ts` `dropValue("hfn")` `finally` 原位摘根、`lwrite(path=[])` 写穿宿主直绑影子槽同步与 `storage("hfn")` 含拥有 `env` 归 `"unique"`：**根本解决**（已补 `E18` #122 锁）。
  7. `gc_rt.ts` / `gc_audit.ts` / `jrt.ts` / `gen.ts` 泛型宿主 `typeDicts` 传播（`HfnV.dicts` / `GcObj.typeDicts` / `Box.typeDicts` / `HandleEntry.typeDicts`）：**根本解决**（已补 `E18` #123 锁）。

---

## 7. `patch_census` 增减对照（含 U7 纳入 `backend/lower/` 四文件）

| 范围 | S | F | T | R | W | K | G |
| :--- | --: | --: | --: | --: | --: | --: | --: |
| 起点 `307371b6` 合计（纳入 U7 前） | 57 | 23 | 7 | 277 | 112 | 39 | 9 |
| 其中 `backend/js/gen.ts`（起点 → 本单） | 12 → **9** (-3) | 5 → **4** (-1) | 0 → 0 | 51 → 51 (+0) | 15 → **14** (-1) | 10 → 10 (+0) | 1 → 1 (+0) |
| 其中 `../runtime/jrt.ts`（起点 → 本单） | 0 → 0 | 0 → 0 | 0 → 0 | 65 → 65 (+0) | 1 → 1 (+0) | 7 → 7 (+0) | 0 → 0 |
| 本单 U7 新增 `backend/lower/{gc_guards,gc_roots,gc_typeinfo,index}.ts` | +12 | +5 | +1 | +0 | +14 | +0 | +1 |
| **本单合计（含 U7 四文件）** | **66** | **27** | **8** | **277** | **125** | **39** | **10** |

说明：`gen.ts` 删除 11 个旧 `T18` 方法后 S/F/W 指标全面净降（-3 / -1 / -1），`R` 与 `K` 均为 +0；总计增加项完全来自 U7 新纳入监控的 `backend/lower/` 四文件。

---

## 8. 提交记录

- `b8b6f1e1`：`[agy-code] feat(compiler): S2.6-3 全量接入共用 GC 降级层、D330 根治与 GC_AUDIT 分类`
- `5f58a0d9`：`[agy-code] fix(js): 区分直接与复合返回中值解包 J.unwrapRetGcDirect / J.unwrapRetGc`
- `9ec8f7ed`：`[agy-code] test(runtime): 补齐 E20 矩阵② W2-4 独立借用形参保活锁（杀灭 S1）`
- `fb4eae79`：`[agy-code] docs(ledger,log,handoff): S2.6-3 登记 T18 退役、D330 待验收与完整实测日志`
- `2c73eb94`：`[agy-code] fix(gc): S2.6-3 返工根治缺陷 A/B/C（own 临时、Vec 脱离镜像根与异常弹帧）`
- 第 2 轮返工提交见 `git log -1`（落实用户决策 Q1 选 A 结构性修复、补齐关联函数/跨模块/同名异源 `E20`/`E44` 锁并经 `preflight` 通过）。

---

## 9. 返工轮记录（对应独立验收报告 §7 的 5 项返工清单）

### 9.1 根因分析与根本修复（全部为根本解决，零补丁、零削弱审计、零改动已验收运行时语义）

1. **缺陷 A（`own` 形参消耗的无名右值临时与 `gc` 字段覆写 `rhsTmp` 悬根）——根本解决**：
   - **消耗点 1（未显式写 `own` 的 `own` 形参右值临时，`w1`/`w2`/`p04`/`w5`）**：原 `lower/gc_roots.ts` 仅对 `arg.mode === "own"` 的具名实参登记死槽清零点，`gen.ts` `arg()` 对 `a.mode === null` 一律走 `gplace` 留至 `tend` 才清零，致 `stabilizeOwn` 移出临时槽后 `<temp_arg>` 悬根。现于 `lower/gc_roots.ts` 新增 `FnShadowPlan.ownConsumedArgExprs`（并在 `nullifyPoints` 登记 `own_move`），由降级层按被调签名（自由函数、跨模块函数、静态/实例方法、trait/dyn/bound 方法、内建方法如 `Vec.push`、`TypeFn.paramModes` 及 `mem.replace`）统一识别 `own` 形参位；`gen.ts` 纯消费该计划，在 `arg()` 复用 `held()` 走 `J.takeTempDirect`/`J.takeTempComp` 在进被调前原子移交并清零/摘根（同步修正 `call()` 三处 `this.tmp(...)` 避免多实参提前移交）；只读借用（`w4`）与无 `gc` 程序（`n01`）零影响。
   - **消耗点 2（`gc` 字段/解引用/下标覆写 `rhsTmp` 与 `lwrite` `GcObj` 宿主描述符，`v4`/`h07`）**：① `jrt.ts` `gcAssignWrite` / `gcAssignInPlace` / `gcIndexSet` 在 `this.take(rhsTmp, site)` 之后立即调用 `this.unlinkCellGcRoot(rhsTmp.cell, site)`（先于 `lwrite`/`gcOverwriteInPlace`/`indexSet` 析构旧值），并移除 `gen.ts` `tryEmitGcDirectAssign` 调用后的冗余 `emitClearRoot`；② `gc_rt.ts` `gcAlloc` 为 `obj.cell` 挂反向引用 `cell.gcOwnerObj = obj`，`jrt.ts` `resolveCellGcType(c)` 统一解析栈复合根（`gcCompRoot`）、托管对象载荷（`gcOwnerObj`）与 `Box`/`Handle`/`Vec` 元素载荷（`gcElemTypeIdx`），使 `lwrite` 在覆写 `g.w = ...` 与 `xs[0] = ...` 时均能经 `withTransientCompositeRoot` 为旧值挂接瞬态复合根并透传 `typeDicts`（同步补齐 `gcOverwriteInPlace` 传 `host, obj.typeDicts` 与 `resolvePathDescIdx` 穿透 `type_param`）。
2. **缺陷 B（`jrt.ts` `dropDetachedCells` 脱离 `Vec` 元素析构期间缺影子侧镜像根，`v1`/`v2`/`v5`/`v6`/`h06`）——根本解决**：
   - 保持 `gc_audit.ts` 零修改（严守护栏 `G1`，绝不把 `inFlightOwners` 当影子根），不改任何既有运行时语义；
   - `jrt.ts` 新增 `resolveVecElemDesc(v, targetLoc?)`（优先取 `v.dicts[0].gcDesc` + `instanceDicts`，缺省沿 `targetLoc` 经 `resolveCellGcType` + `resolvePathDescIdx` 解出 `whitebox("Vec").elemIdx`，再回退至单元 `gcElemTypeIdx`），并在 `dropDetachedCells(cells, site, reverse, elemTypeIdx, elemTypeDicts)` 入口对每个存活脱离单元预挂 `stack_temp` 复合根镜像，每项析构完成后的 `finally` 内置 `moved`/`dead`/`gen++` 并摘除该项镜像根（遵循设计卡 `FC-10`“先析构后摘根”），外层 `finally` 兜底摘除异常中途剩余镜像根；覆盖全部三处调用方（`dropValue("vec")`、`clearVec`、`truncateVec`）。
3. **缺陷 C（含影子帧函数在异常路径未严格 LIFO 弹帧，`x1`）——根本解决**：
   - `gen.ts` 在 `emitFn`（含 `emitTest`）、`closure`、`emitAssert` 发射 `const $sf = rt.gcShadowPush(...)` 后立即以 `try { ... } finally { if (!$sf.popped) rt.gcShadowPop($sf, st); }` 包裹整个函数体：正常 `return` / 隐式出口仍按设计卡 §3.5 顺序在 `ensures` 与 `unwindTo` 之后弹帧（置 `$sf.popped = true`），异常/故障路径统一经外层 `finally` 严格 LIFO 弹帧；无影子帧函数（含 `n01`）不发射 `try/finally`。
4. **文档 U11 更正**：已修正本日志 §3 表 U11 为“`T18` 退役”，将 `jrt_tests.ts` 17 处 `gcAuditMode: "off"` 适配独立列为“测试夹具适配”。

### 9.2 返工轮回归锁与实测

- **新增回归锁**：
  - `E20`（`exec_tests.ts`，142 → **145 passed**）：新增 #143（缺陷 A 锁：`w1`/`w2`/`w5`/多参+方法 `own` 无名临时/`v4`/`h07` 全部 `stress` 0 报告并断言返回值）、#144（缺陷 B 锁：矩阵 ⑳ `v6` 作用域退出/`v1` `truncate`/`v5` `clear`/`v2` `gc` 宿主 `truncate`/`Vec` 下标覆写全部 `stress` 0 报告）、#145（缺陷 C 锁：`x1` 在 `off`/`normal`/`stress` 下均报 `fault INDEX_OUT_OF_BOUNDS` 且 `shadowTop === null` + 含影子帧闭包故障）。
  - `E18`（`jrt_tests.ts`，123 → **124 passed**）：新增 #124（`dropDetachedCells` 运行时单元测试：栈 `Vec` 无 `dicts` 回退 `truncateVec`、`gc Holder` `clearVec`、`dropValue("vec")` 在 `stress` 下 0 审计报告、瞬态复合根全部摘除、0 泄漏）。
  - `E44`（`gc_lower_tests.ts`，27 → **28 通过，0 失败**）：新增 #28（锁 `FnShadowPlan.ownConsumedArgExprs` 与 `own_move` `nullifyPoints` 覆盖 `w1`/`w2`/`w5`/`Vec.push` 且不误伤只读借用 `w4`）。
- **独立验收探针与 2b 探针全量复跑实测**：
  - `bash docs/tests/2026-12-01_s2_6_3_gen_integration_probes/run_probes.sh <NEW> <BASE(ef362225)>`（退出码 `0`）：
    - `p01`～`p06`、`v1`～`v8`、`w1`～`w5`、`n01`：**20 / 20 在 `default` 与 `stress` 下全部 `pass` 且返回值与基线一致（`unsupported=0`）**；
    - `pkg1`（`normal`/`stress`）、`pair_gc`（`default`/`stress`）、`d01`（`f1`/`f2`/`f3` `stress`）：**全部 `pass`**；
    - `x1`～`x4`：**4 / 4 与基线逐字一致**（均报 `fault INDEX_OUT_OF_BOUNDS`，无任何 `jrt 内部断言`）；
    - `n01_nogc.jn` 生成代码：**逐字相同（0 字节差异）**。
  - `2b` 探针 `docs/tests/2026-12-01_s2_6_2b_jrt_audit_probes/{h06_vec_truncate_gcholder,h07_lwrite_field}.jn`：**在 `default` 与 `stress` 下均 `pass`（退出码 0）**。
- **返工后全量回归与审计实测**：
  - `cd compiler && npx tsc -p .` + `npm --prefix tools run typecheck`：**0 错误**；
  - `cd compiler && node tools/regress.ts`：**44 / 44 通过**（总耗时 **340.8s**，较起点 `338.2s` 仅 **+0.8%**；`E18` 124 passed、`E20` 145 passed、`E23` 544/0/0/0、`E24` 116/0/0、`E43` 24 文件 0 违规、`E44` 28/28）；
  - `cd compiler && node tools/regress.ts --catalog`：**309 / 309 一致**；
  - `node tools/ref_exec.ts --gc-audit=stress`：**健全性缺陷 0/0、审计缺陷 0**（接受且干净 544）；
  - `node tools/fuzz.ts --n 3000 --seed 696003000 --gc-audit=stress`：2000 变异体、194,113 步，**健全性缺陷 0/0、审计缺陷 0、R5b 违例 0**；
  - `patch_census.py`：`gen.ts` 保持 S=9 / F=4 / T=0 / R=51 / W=14 / K=10 / G=1（零增长），`jrt.ts` 保持 0 / 0 / 0 / 65 / 1 / 7 / 0（零增长），`gc_roots.ts` T 由 1→2（+1），合计 S=66 / F=27 / T=9 / R=277 / W=125 / K=39 / G=10。

---

## 10. 第 2 轮返工记录（用户决策 Q1 选 A：结构性修复）

### 10.1 结构性修复方案与改动（根本解决，单一真值源）

1. **检查器单一真值源写入 `Expr.inst.callParamModes`**：
   - `compiler/src/core/ast.ts`：`Inst` 新增可选只读字段 `callParamModes?: readonly ("mut" | "own" | null)[]`（与 `call`/`ctor`/`binop` 平级，不改变 `e.inst.call` 语义与既有读者，且 `inst` 已位于 `NON_CHILD_KEYS`）。
   - `compiler/src/verify/decl_check/{context,call_sig,check,operators,type_utils}.ts`、`compiler/src/verify/arena/arena_typing.ts`、`compiler/src/verify/gc/gc_typing.ts`：在调用签名唯一解析入口 `sigOf` 的全部函数 / 模块限定函数 / 实例方法 / 关联函数（含单候选与多候选期望类型消歧）/ trait·dyn·bound·类型集方法与关联函数 / 内建函数与方法（含 `Vec.push`、`mem.replace`）/ 函数值与闭包路径统一返回 `paramModes`（枚举元组变体构造不写，走 `gen.ts` `argOwned`），并在 `check.ts` 经 `effect()` 封装的 `putCallParamModes(e, sig.paramModes)` 写入 `e.inst.callParamModes`（`probe_guard` 探阶段零效应）。
2. **彻底删除降级层平行解析与裸名兜底**：
   - `compiler/src/backend/lower/gc_roots.ts`：完整删除第 1 轮引入的 `fnsByKey` / `fnsByName` / `findTraitMethodDecl` / `unwrapTypeFn` / `resolveCallArgParamModes` 及多余导入（净删 162 行），`CallExpr` 处改为直接读取 `const callParamModes = e.inst?.callParamModes ?? null;`。
3. **新增回归锁（按 Q1 要求覆盖关联函数、跨模块、同名异源）**：
   - `E20`（`compiler/tests/runtime/exec_tests.ts`，145 → **146 passed**）：新增 #146（① 固有 + 泛型关联函数 `Sink.make` / `GenSink.take_t`；② 同名异源 `r07` 关联 `own` vs 自由借用与 `r08` 关联借用 vs 自由 `own`；③ 真实 `Tapestry.toml` 多模块包 `gl.eat` / 成员导入 `Mk.build` / 本地同名借用 `eat` 在 `normal` 与 `stress` 下全绿）。
   - `E44`（`compiler/tests/lower/gc_lower_tests.ts`，28 → **29 通过，0 失败**）：新增 #29（直接断言 `r06`/`r07`/`r08` 调用节点 `inst.callParamModes` 与 `FnShadowPlan.ownConsumedArgExprs` 精确一致，`r08` 关联借用 `SinkBorrow.make_b` 绝不被同名自由 `own` 函数误判）。

### 10.2 第 2 轮返工提交态实测

- **两轮验收探针目录全量复跑（对比干净基线 `ef362225`，退出码 `0`）**：
  - 首轮 `run_probes.sh`：`p01`～`p06`/`v1`～`v8`/`w1`～`w5`/`n01` 20/20 在 `default` 与 `stress` 全 `pass`、`pkg1`/`pair_gc`/`d01` 全 `pass`、`x1`～`x4` 与基线逐字一致、`n01` 生成代码逐字相同；
  - 复核轮 `rework/run_rework_probes.sh`：`r01`～`r08`（含 `r06`/`r07`/`r08`）与 `b01`～`b04`/`b06` 在 `default` 与 `stress` 全 `pass` 且返回值与基线 `off` 一致；`pkg2`（`qual`/`assoc`/`loc`）在 `normal`/`stress` 全 `pass`；`pair3`/`c01`/`c02` 与基线一致；`why.ts` 实测 `r06` `ownConsumed: 1 tempRoots: 1`，`r07`/`r08` 均 `ownConsumed: 1 tempRoots: 2`（零漏判、零误判）。
- **全量回归与审计实测**：
  - `cd compiler && npx tsc -p .` + `npm --prefix tools run typecheck`：**0 错误**；
  - `cd compiler && node tools/regress.ts`：**44 / 44 通过**（总耗时 **338.5s**，较起点 `338.2s` 仅 **+0.09%**；`E18` 124、`E20` 146、`E23` 544/0/0/0、`E24` 116/0/0、`E31` 21、`E36` 0 冲突、`E37` 15/15、`E43` 24 文件 0 违规、`E44` 29/29）；
  - `cd compiler && node tools/regress.ts --catalog`：**309 / 309 一致**；
  - `node tools/ref_exec.ts --gc-audit=stress`：**健全性缺陷 0/0、审计缺陷 0**（接受且干净 544）；
  - `node tools/fuzz.ts --n 3000 --seed 696003000 --show 0 --gc-audit=stress`：2000 变异体、194,293 步，**健全性缺陷 0/0、审计缺陷 0、R5b 违例 0**；
  - `patch_census.py`：`call_sig.ts`、`check.ts`、`gc_roots.ts`、`gen.ts`、`jrt.ts` 各项指标均零增长（合计维持 S=66 / F=27 / T=9 / R=277 / W=125 / K=39 / G=10）。

---

## 需留意事项（告知）

1. **接入期发现并同源根治的 4 处既有实现缺口**（均已补回归锁、无任何已验收行为破坏）：
   - `gc_typeinfo.ts`：① 栈复合宿主（`StructDecl`/`EnumDecl`/`TypeTuple`/`TypeArray`/`TypeResult`）透传 `allowStackView`，避免 `D118` 等栈结构体含 `dyn Show` 字段误抛 `VIEW_IN_HEAP_HOST`（堆/白盒容器仍按 `allowStackView: false` 失败关闭）；② `SlotPut<T>` 描述符仅 `Full(T)` 携带元素描述符（`S2.6-2a` 误将 `Placed(isize)` 列入，导致 `SlotBuf.put` 压力审计报非托管引用错配）。已补 `E44` #27 锁。
   - `jrt.ts`：① `dropValue("hfn")` `finally` 补 `unlinkCellGcRoot`；② `lwrite(path=[])` / `swapWriteLoc(path=[])` 写穿同步宿主直绑影子槽；③ `storage("hfn")` 对含拥有 `env` 单元的装箱闭包返回 `"unique"`，使 `gcFnFromLoc` 正常移出临时槽。已补 `E18` #122 锁。
   - `gc_rt.ts` / `gc_audit.ts` / `jrt.ts` / `gen.ts`：补齐泛型函数内分配的 `HfnV` / `GcObj` / `Box` / `HandleEntry` 携带运行期 `typeDicts`，解决 `ref_exec` 默认 `"normal"` 下泛型闭包捕获 `T` 触发 `FC-6` 缺少 `__td` 断言的问题。已补 `E18` #123 锁。
   - `run.ts`：`J.cellGcVal` 与 `J.unwrapRetGcDirect` 对畸形/被拒变异体传入非 `gc` 值报 `TypeConfusion`（而非透传给 `gcShadowSet` 触发 `FC-11` 内部崩溃），使 `fuzz` 3000 轮稳定运行；`sampleDict`/`sampleValue` 对常量泛型实参（如 `Gn<i8.MAX>`）跳过 GC 描述符查询。
2. **`filesContainGcSyntax` 闭世界门控**：`gen.ts` 仅在闭世界输入（入口 + 配对蓝图 + 可达导入模块）存在任意 `TypeRef(ctor="gc")` 或 `NewExpr(head.ctor="gc")` 时调用 `lowerModuleGc`，保证严格无 `gc` 的程序零额外代码与零可观察变化（避免无 `gc` 程序因 `T.Item` / `FiberLocal` 等 `FC-3`/`FC-4` 规则改变既有 `E23` 计数）；`E44` 直调 `lowerModuleGc` 仍全量校验 `FC-3`/`FC-4`/`FC-5`。
3. **`zero_diff.ts` 状态**：运行 `node tools/zero_diff.ts --base 307371b6 --cur HEAD` 时，工具在基准侧 `fuzz` 子进程以退出码 1 中断（`ENOENT fuzz_3404003.jsonl`，属工具年久失修）；按交接单 §5.1 未修改 `zero_diff.ts`，已用 `impact_scan`（6804/6804 零差异）+ `E23` `--gc-audit=off` 与默认模式逐单元 `diff -u` 零差异完整替代证明零可观察变化。
4. **`jrt_tests.ts` 原始 API 测试夹具适配**：因默认 `gcAuditMode` 翻转为 `"normal"`，原 17 处直接调 `rt.gcAlloc`（未建影子帧）的早期单元测试已显式传 `gcAuditMode: "off"`，#119 同步更新为锁默认 `"normal"`。

## 流程摩擦

无。

## 没做 / 交接

- 按交接单 §3 边界未触及 `T17`、后备追踪与域结束第 2～7 步（归 `S2.7`）；未修改 `GcTypeDesc`/`RuntimeGcTypeDesc` 形状、`golden_stream` v1 schema、`tools/regress.ts`、规范、`formal/` 与全局 `docs/tests/fuzz_seeds.json`。
- `regress --full --with-cli` 按实施 SOP §5 未在本单 G4 跑（由主控 PREFLIGHT / 独立验收运行）。
- 移交独立验收线按交接单核查要点复核。
