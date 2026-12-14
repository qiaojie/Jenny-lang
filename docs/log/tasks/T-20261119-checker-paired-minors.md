# 任务日志：T-20261119-checker-paired-minors

- **任务：** `T-20261119-checker-paired-minors`（复合赋值不叠报 `D208`、配对两侧同名报 `E0317` `D210`、检查 `.jn` 整体透传 `.jni` 解析期错误并退役 `E0112` 过滤 `D212`）
- **分支 / 起点：** `fix-1118` @ `d1236118`
- **执行者：** `antigravity-noen`
- **提交：** `ebcfff07`（`feat(compiler)`）
- **状态：** 自检通过，待独立验收

---

## 1. 同类扫描与 G2 先红后绿（基准 `d1236118`）

三项按交接单顺序 `D208` → `D210` → `D212` 逐项先红后绿。

### 1.1 `D208`：复合赋值左操作数被 `E0339` 拦下后不再叠报 `E0345`

- **同类扫描：** 扫描 `compiler/src/verify/decl_check/` 全部赋值与复合赋值路径，所有复合赋值算符（`+=`、`-=`、`*=`、`/=`、`%=`、`&=`、`|=`、`^=`、`<<=`、`>>=`）均经 `check.ts` `AssignStmt` 中唯一的 `if (s.op !== "=")` 分支（`binOp = s.op.slice(0, -1)`），无其他旁路分支。
- **G2 跑红（2 红 + 1 对照绿）：**
  - `compiler/tests/spec_corpus/E0339/E0339-N161.jn`（`borrow Pt` 上 `g += p`，`expect: E0339`）：基线实报 `E0339, E0345`（❌ 多 `E0345`）；
  - `compiler/tests/spec_corpus/E0339/E0339-N162.jn`（`i64?` 上 `o -= true`，`expect: E0339`）：基线实报 `E0339, E0345`（❌ 多 `E0345`）；
  - 对照 `compiler/tests/spec_corpus/E0345/E0345-N312.jn`（`i64` 上 `x += true`，`expect: E0345`）：基线通过；
  - 留出探针 `h204_compound.jn`：基线报 `E0339, E0345`（2 错）。

### 1.2 `D210`：配对两侧同名报 `E0317`

- **同类扫描（三种跨侧冲突形态现状 vs 改后）：**

| 情形 | 语料 | 改前（`d1236118`） | 改后（`ebcfff07`） |
| :--- | :--- | :--- | :--- |
| `.jni` 本地声明 `Foo` + `.jn` 导入 `case.a.{Foo}` | `E0317-N19/`、`b05_local_shadow_jn` | 零诊断（漏报） | **`E0317`** |
| `.jni` 导入 `case.a.{Foo}` + `.jn` 本地声明 `struct Foo` | `E0317-N20/` | 零诊断（漏报） | **`E0317`** |
| `.jni` 导入 `case.a.{Foo}` + `.jn` 导入 `case.b.{Foo}`（来源不同） | `E0317-N21/` | 零诊断（漏报） | **`E0317`** |
| 正例：两侧导入同一来源 `case.a.{Foo}` | `E0317-P7/`（`mode: run`，`assert(f(a) == 42)`） | 零诊断、`good` pass | 零诊断、`good` pass |
| 对照：单文件同名冲突 | `x_single_shadow` | `E0317` | `E0317`（不变） |

- **G2 跑红（3 红 + 1 正例绿）：** `E0317-N19`、`E0317-N20`、`E0317-N21` 在基线均报 `-`（❌ 缺 `E0317`）；`E0317-P7` 真执行 `good()` pass。

### 1.3 `D212`：检查 `.jn` 时整体透传 `.jni` 解析期错误与去重

- **G2 跑红（2 红）：**
  - `compiler/tests/spec_corpus/E0105/E0105-N8/`（`.jni` 语法错，检 `.jn`，`expect: E0105`）：基线 `-`（❌ 缺 `E0105`）；
  - `compiler/tests/spec_corpus/E0110/E0110-N2/`（`.jni` 含 `case::S`，检 `.jn`，`expect: E0110`）：基线 `-`（❌ 缺 `E0110`）；
  - 留出探针 `h10_parse_err_jni`、`h11_path_colon_jni` 检 `.jn`：基线均零诊断。

---

## 2. G3 实施与修法性质

### 2.1 代码改动（提交 `ebcfff07`）

1. **`D208`（`compiler/src/verify/decl_check/check.ts`）：** 在 `AssignStmt` 复合赋值分支两处 `builtinLacksBinaryOp` 报 `E0339` 后置 `compoundLeftBad = true`，右值 `check(dc, s.value, compoundLeftBad ? OPAQUE : (lt ?? OPAQUE), ...)` 仍检查右值内部错误但不再叠报 `E0345`。直接复用 `builtinLacksBinaryOp`，不另写判定。
2. **`D210`（`compiler/src/resolve/resolver.ts`）：** 将 `fileDecls` 改为 `modDecls`（记录 `{ kind, origin, fromBlueprint }`），`blueprints` 与当前文件共用同一套 `declareModuleLevel` 同层唯一性判定：仅放行“同源重复成员导入”与“配对蓝图本地声明与当前文件首次本地声明/重述”（认领后 `fromBlueprint` 置 `false` 防当前文件内二次重声明漏报），其余跨侧或同侧重名一律报 `E0317`。
3. **`D212`（`compiler/src/check_file.ts`、`compiler/src/jenny.ts`、`compiler/tests/diagnostics/run_tests.ts`）：**
   - `SegmentOutcome` 保留 `parseDiagnostics`（词法 + 语法解析期诊断，与 `featureGate` 分离）；
   - 删掉 `check_file.ts` 原先只透传 `E0112` 的按码过滤与 `E0112` 导入，改为整体透传 `sibling.fenceDiags` 与 `sibling.segs[*].parseDiagnostics` 到 `paired` 通道（位置标成配对文件）；
   - 新增 `frontendRunAll` / `checkFiles` 并在 `jenny.ts` `cmdFrontend` 支持多文件参数（`jenny check a.jni a.jn`），按 `(code, resolve(file), startLine, startCol, message)` 跨文件去重，确保同检 `.jni` 与 `.jn` 时每条解析错误只报一次；
   - `tests/diagnostics/run_tests.ts` 新增第 20 项单测验证单检 `.jn` 透传 `.jni` 位置与双文件正反序同检去重。
4. **既有语料更新（用户 2026-11-19 确认）：** `compiler/tests/spec_corpus/E0114/E0114-N14/case.jn`（`.jni` 导入 `case.a.{Foo}`、`.jn` 导入 `case.b.{Foo}`）保留原源码以维持 `D199`/V1 守卫，更新 `expect: E0114, E0317` 并加 `note:` 说明。

### 2.2 修法性质表

| 改动点 | 性质 | 说明 |
| :--- | :--- | :--- |
| `D208`：`decl_check/check.ts` 复合赋值复用 `builtinLacksBinaryOp` 抑制级联 `E0345` | **根本解决** | 与 `D204` 同口径复用唯一谓词；随 `P31-2` 退役 `builtinLacksBinaryOp` 时一并替换 |
| `D210`：`resolve/resolver.ts` `modDecls` 统一单文件与配对跨层唯一性 | **根本解决** | 单文件与配对共用唯一判定点，无旁路状态 |
| `D212`：`check_file.ts` 整体透传配对解析期诊断 + `frontendRunAll` 去重 | **根本解决（退役上一单补丁）** | 彻底删除上一单 U1 留下的 `if (d.code !== E0112) continue;` 按码过滤补丁，未新增任何按码过滤 |

---

## 3. G4 导出副本全量验证（`git archive ebcfff07` vs 基线 `d1236118`）

以下全部数字均为提交态 `ebcfff07` 导出副本上的实测值：

1. **`node tools/regress.ts --full --with-cli`：** **39 / 39** + `E16x --with-cli` 全部通过（总耗时 173.9s）：
   - `E11` 诊断格式 ✅（20 项全部通过）
   - `E16` 规范语料 ✅（共 1719 条：run 1663/1663 通过；gap 52；known 4）
   - `E16x` 语料交叉校验（`--full --with-cli`）✅（1719 条 × 6 遍，含逐条起进程，差异 0，耗时 85.8s）
   - `E19` 类型检查 ✅（tsc 0 错误）
   - `E23` 参考执行·差分 ✅（健全性缺陷 0/0）
   - `E24` 差分模糊（seed=1, n=1000）✅（健全性缺陷 0/0）
   - `E39` 算符/方法成对同构矩阵 ✅（71 格，不符 0）
2. **`node tools/regress.ts --catalog`：** 出处 309 个 ID，清单 309 个 ID，一致。
3. **新种子差分模糊（`node tools/fuzz.ts --n 3000 --seed 20261197 --show 0`）：**
   - 种子 1619；变异体 2414（跳过 586）；参考执行累计 370750 步；R5b = **0**；
   - 差分：接受 392（干净 289，未验证 103，**健全性缺陷 0（内存）/ 0（类型）**）；拒绝 2022。
4. **`patch_census.py`（7 列全报，`ebcfff07` vs `d1236118`）：**
   - `resolve/resolver.ts`：`S 3 / F 2 / T 0 / R 0 / W 7 / K 0 / G 0`（+0）
   - `verify/decl_check/check.ts`：`S 0 / F 0 / T 0 / R 42 / W 2 / K 0 / G 5`（+0）
   - **合计：** `S 51 / F 22 / T 6 / R 271 / W 104 / K 36 / G 9`（**全部 7 列均为 +0**）；另核 `check_file.ts`（不在脚本默认目录内）净删 1 处按码过滤（`d.code !== E0112`）、新增 0 处按码过滤。
5. **全仓 `impact_scan.ts`（`d1236118` vs `ebcfff07`）：**
   - 当前树 3703 个；可比 3682 个；只在当前有 20 个（本单新增语料）；只在基准有 0；内容不同 1（`compiler/tests/spec_corpus/E0114/E0114-N14/case.jn`，用户 2026-11-19 确认）；
   - 结果：**相同 3532；新增拒绝 5；新增接受 0；其他诊断变化 145**；
   - **`library/builtin/`、`library/std/`、`benchmarks/seed_10/`：0 变化**；
   - **新增拒绝（5，均已对账并获用户 2026-11-19 确认）：**
     - `compiler/tests/spec_corpus/E0114/E0114-N13/case.jni`（`0→2`，`D212` 透传配对 `.jn` 的 `E0105`）
     - `docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_acceptance_probes/b05_local_shadow_jn/case.jn`（`0→1`，`D210` `E0317`）
     - `docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_attrs_acceptance_probes/h07_trait_supertrait_diff/case.jn`（`0→2`，`D212` `E0105`）
     - `docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_attrs_acceptance_probes/h10_parse_err_jni/case.jn`（`0→1`，`D212` `E0105`）
     - `docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_attrs_acceptance_probes/h11_path_colon_jni/case.jn`（`0→1`，`D212` `E0110`）
   - **其他诊断变化（145 = 2 探针 + 5 语料辅助文件 + 27 旧阶段基准 + 111 归档文件）：**
     - `docs/tests/`（2，`D208` 消叠报）：`2026-11-18_d169_acceptance_probes/a16_char_minus_assign_rhs_int.jn`（`2→1`）、`2026-11-19_checker_minors_acceptance_probes/h204_compound.jn`（`2→1`）；
     - `compiler/tests/spec_corpus/`（5）：`E0114-N14/{a.jni,b.jni,case.jni}`（`1→1`，因 `case.jn` 加 1 行 `note:` 导致行号 +1）、`W0304-N14/{case.jn,case.jni}`（警告 `1→2`，`D212` 双向透传解析期警告，用户 2026-11-19 确认）；
     - `benchmarks/stage1_flow`～`stage4_native`（27，用户 2026-11-19 确认，原有解析错的旧阶段基准双向透传 `E0105`）：`B11_layered_gateway/layered_gateway.{jn,jni}`、`B12_stream_pipeline/stream_pipeline.{jn,jni}`、`B13_pcm_frame_pipeline/pcm_frame_pipeline.{jn,jni}`、`B14_zero_copy_http_view/http_view.{jn,jni}`、`B15_arena_ast_builder/arena_ast.{jn,jni}`、`B16_lru_doubly_linked/lru_doubly_linked.{jn,jni}`、`B17_struct_field_split_mut/field_split_mut.{jn,jni}`、`B18_trait_delegate_decorator/trait_delegate.{jn,jni}`、`B19_spin_fsm_order/spin_fsm_order.{jn,jni}`、`B20_spin_binary_codec/spin_binary_codec.jn`、`B21_spin_crud_service/spin_crud_service.jn`、`B22_c_ffi_crc32_hasher/c_ffi_crc32.{jn,jni}`、`B23_arena_json_tokenizer/arena_json_tokenizer.{jn,jni}`、`B24_kv_storage_engine/kv_storage_engine.jn`、`B25_closure_lifetimes/closure_lifetimes.{jn,jni}`；
     - `library/archive/v2.0_std/`（111，交接单已预期，v2.0 归档原有解析错经 `D212` 透传）：`codec/varint.{jn,jni}`、`collections/{hash_map,lru_cache,vec,vec_deque}.{jn,jni}`、`core/{any.jn,cmp.jn,cmp.jni,error.jn,error.jni,option.jn,option.jni,range.jn,range.jni,result.jn,result.jni,tuple.jn}`、`env/{args,vars}.{jn,jni}`、`ffi/c_abi.{jn,jni}`、`fiber/{channel.jn,channel.jni,parallel.jn,sync.jn,task.jn,task.jni}`、`fs/{dir,file,meta}.{jn,jni}`、`hash/{fnv.jn,hasher.jn,hasher.jni,siphash.jn}`、`io/{buf_io,cursor,path_buf}.{jn,jni}`、`math/{float.jn,int.jn,int.jni}`、`mem/{arena,raw_buf}.{jn,jni}`、`net/{addr,tcp,udp}.{jn,jni}`、`prim/{cast,endian,scalar}.{jn,jni}`、`process/{command.jn,command.jni,exit.jn}`、`rand/{entropy,seeded}.{jn,jni}`、`rt/intrinsics.{jn,jni}`、`slice/{ops.jn,ops.jni,search.jn,sort.jn}`、`spin/{emit,reflect,tokens}.jn`、`str/{chars,cstr,fmt,parse,search,str_view,string_buf}.{jn,jni}`、`thread/{atomic.jn,atomic.jni,os_sync.jn,os_thread.jn,os_thread.jni,sync.jn,sync.jni}`、`time/{clock.jn,clock.jni,duration.jn,instant.jn,instant.jni}`。
6. **回退变异（每项 1 刀，均在临时 `git archive ebcfff07` 副本上执行）：**
   - **M1（`D208`）：** 回退 `check.ts` `compoundLeftBad ? OPAQUE : (lt ?? OPAQUE)` 为 `lt ?? OPAQUE` → `E0339-N161`、`E0339-N162` 均红（`❌ 失败（多 E0345）`）。
   - **M2（`D210`）：** 回退 `resolver.ts` `modDecls` 判定只看 `isCurrentFile` → `E0317-N19`、`E0317-N20`、`E0317-N21` 均红（`❌ 失败（缺 E0317）`）。
   - **M3（`D212`）：** 回退 `check_file.ts` `parseDiagnostics` 透传只放行 `E0112` → `E0105-N8`、`E0110-N2` 均红（`❌ 失败（缺 E0105 / 缺 E0110）`），且 `tests/diagnostics/run_tests.ts` 第 20 项断言失败。

---

## 4. G5 交接

- **状态：** **自检通过，待独立验收**（下一棒：`claude-acceptance`）。
- **已更新文档：** 本日志、交接单 [`docs/handoff/T-20261119-checker-paired-minors.md`](../handoff/T-20261119-checker-paired-minors.md)（文末“完成情况汇总”）、台账 [`docs/tests/2026-11-06_r15_deferred_issues.md`](../tests/2026-11-06_r15_deferred_issues.md)（`D208`、`D210`、`D212` 均改为“已修，待独立验收”）。
- **未触碰工作区既有修改：** `jenny.code-workspace` 保持原样未暂存；未推送远端。
