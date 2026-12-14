# T-20261123-d236-temp-arg-view-origin：修复 D236——临时值作实参、被调方经签名契约返回视图时来源丢失

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收（实现提交 `0271cde3`、`4640d9b4`）
- **来源：** [交接单 `T-20261123-d236-temp-arg-view-origin`](../../handoff/T-20261123-d236-temp-arg-view-origin.md)、[复测探针与结果](../../design/archive/v0.2-acceptance-probes/2026-11-23_d236_scope_probes/README.md)、[编译器台账 `D236` / `D247`](../../ledger/compiler.md)
- **分支和起点：** `orch/T-20261123-d236-temp-arg-view-origin`，`9b95216e`（对照基准 `origin/develop` `ab00da31`）

---

## 第 0 步：触点扫描、根因定位与结构设计卡（SOP §4.2）

### 1. 基准状态与复测探针复跑（交接单第 0 步 #1）

- **基准提交：** `9b95216e`（`orch/T-20261123-d236-temp-arg-view-origin`，merge-base `origin/develop` `ab00da31`）。
- **基线门禁实测：**
  - `cd compiler && npm run typecheck`：0 错误。
  - `cd compiler && node tools/state_guard.ts`（E37）：self-test 22 项全过；扫描 14 项模块级状态，登记 14 项（复位 11、豁免 3），一致。
  - `python3 docs/tests/patch_census.py compiler`：合计 `S=51, F=22, T=6, R=270, W=105, K=35, G=9`。
- **复跑 `node docs/design/archive/v0.2-acceptance-probes/2026-11-23_d236_scope_probes/run_probes.mjs`（起点 `9b95216e`，15/15 与 README 基线 `7739792a` 完全一致，1a 合入无变化）：**

| 探针 | 起点 `9b95216e` 实测 | 导出副本原型修复后实测 | 与 README 期望一致 |
| :--- | :--- | :--- | :---: |
| `k01_temp_literal` | `exit=0 零诊断 \| run --unchecked: UAF` | `exit=1 E0207, E0202 \| UAF` | ✅ |
| `temp_call_result` | `exit=0 零诊断 \| run --unchecked: UAF` | `exit=1 E0207, E0202 \| UAF` | ✅ |
| `temp_enum` | `exit=0 零诊断` | `exit=1 E0207, E0202` | ✅ |
| `temp_paren` | `exit=0 零诊断` | `exit=1 E0207, E0202` | ✅ |
| `temp_if_arm` | `exit=0 零诊断` | `exit=1 E0207, E0202` | ✅ |
| `temp_no_mutation` | `exit=0 零诊断` | `exit=1 E0207` | ✅ |
| `temp_static_field` | `exit=0 零诊断` | `exit=1 E0207` | ✅ |
| `temp_nonview_struct` | `exit=0 零诊断` | `exit=1 E0207` | ✅ |
| `generic_temp` | `exit=0 零诊断 \| run --unchecked: UAF` | `exit=1 E0207, E0202 \| UAF` | ✅（详见 §2.3 条文判定） |
| `named_local`（对照） | `exit=1 E0202` | `exit=1 E0202` | ✅（不变） |
| `no_dyn`（对照） | `exit=1 E0202` | `exit=1 E0202` | ✅（不变） |
| `direct_method_dyn_local`（对照） | `exit=1 E0207, E0202` | `exit=1 E0207, E0207, E0202` | ✅（保留拒绝；第 2 条 `E0207` 来自 `v = d.name()` 继承 `d.origin` 里的 `temp`） |
| `temp_dyn_method_direct`（对照） | `exit=1 E0202` | `exit=1 E0202` | ✅（不变） |
| `fnvalue_temp`（对照） | `exit=1 E0202` | `exit=1 E0202` | ✅（不变） |
| `generic_named`（对照） | `exit=1 E0202` | `exit=1 E0202` | ✅（不变） |

---

### 2. 根因定位与逐路径同因判定（交接单第 0 步 #2）

#### 2.1 三组对照组令牌与 `FlowImpl` 实测比对（起点 `9b95216e`）

直接对 `buildBorrowCfg` + `checkOwnership` 采集被调方 `FlowImpl` 与调用方诊断信息：

1. **`via_dyn` vs `via_gen`（及对照 `via_val` / `Tr|Holder#name`）：**
   - `bc.sigs.get("Tr.name")`：`params[0] = { name: "self", isSelf: true, mode: null, ty: { kind: "name", name: "Tr", args: [] } }`，`ret = str`。
   - `FlowImpl(via_dyn)`：`ret = ["static"]`，`dests = {}`（**丢失 `in:t`**）。
   - `FlowImpl(via_gen)`：`ret = ["static"]`，`dests = {}`（**丢失 `in:t` 与 `place:t`**）。
   - 对照 `FlowImpl(via_val)`：`ret = ["in:t"]`，`dests = {}`；`FlowImpl(Tr|Holder#name)`：`ret = ["in:self"]`，`dests = {}`。
2. **`k01_temp_literal` vs `named_local`：**
   - 两者在调用 `via_dyn` 后，`v.origin` **均为 `{ "static" }`**（`via_dyn` 的 `FlowImpl` 没有 `in:t`，调用点映射 `mapTok` 根本未被调用）。
   - **`named_local` 起点看似报出 `E0202` 是假象：** 起点诊断原文为 `位置 buf 被绑定 h 冻结，冻结期禁 赋值`——冻结 `buf` 的是同词法块内尚未死亡的具名局部 `h`，而非 `v`。一旦把 `val h` 移入内层块（`R1_dyn_named_inner`：`if true { val h = Holder { s: buf.as_str() }; v = via_dyn(h) }; buf = ...`），`named_local` 同样 **0 诊断漏放**。
3. **`generic_temp` vs `no_dyn`（及 `generic_named`）：**
   - `generic_temp`：调用 `via_gen` 后 `v.origin = { "static" }`，0 诊断，运行期 UAF。
   - `generic_named`：起点诊断原文同样为 `位置 buf 被绑定 h 冻结`（同上，内层块写法 `R2_gen_named_inner` 0 诊断漏放）。
   - `no_dyn`：调用 `via_val`（`FlowImpl.ret = ["in:t"]`），`v.origin = { "local:buf@0!ro" }`，诊断原文为 `位置 buf 被绑定 v 冻结，冻结期禁 赋值`。

#### 2.2 根因所在位置与对应规范条文

唯一根因位于 **`FlowContract(sig)` 的计算与签名形参/接收者代换缺失**，具体落在以下四处联动代码：

1. **核心缺陷 1（Trait `Self` 未代换）：**
   - `compiler/src/verify/borrow_cfg/build.ts:1372-1376`：注册 `TraitDecl` 成员签名时将 `Self`（`self` 及其他 `Self` 形参）编码为 trait 自身名 `{ kind: "name", name: U(mod, item.name), args: [] }`（如 `Tr`），且未纳入 trait 级 `item.typeParams`。
   - `compiler/src/verify/borrow_cfg/types.ts:591-608, 898-941`：`dynMethodSig` 与 `boundMethodSig` 均返回空 `substEnv`；泛型约束方法调用（`:917`）虽返回了 `substEnv: new Map([[b, autoDeref(rt)]])`，但 `ownership_checker.ts:2718-2719` 的 `callApply` 只取 `hit?.sig`，**完全丢弃了 `hit.substEnv`**。
   - 于是进入 `ownership_checker.ts:2808-2828` 的 `FlowContract` 分支后，对 `Tr.name` 的 `self: Tr` 调用 `isView(model, Tr, this.viewParams)` 得 `false`（`Tr` 既不在 `structs`/`enums`，也不在 `viewParams`），调用 `placeCanEscape(model, self: Tr, tp)` 亦得 `false`（`storageClass` 落回 `"trivial"`），**`self`（及任何 `Self` 形参）的 `In` 与 `Place` 边全部归零**。
   - 违反 **core/03 §3.6**（L196：`FlowContract(sig)` 必须包含“在某个与签名一致的实例化下合法的全部边——`In(p) → d`（`p` 的类型可能含视图，含 `Self`、类型形参、关联类型）、`Place(p) → ret`（`p` 在某个实例化下落点为调用方位置）”）。
2. **核心缺陷 2（`FlowContract` 误用调用方 `this.viewParams`）：**
   - `compiler/src/verify/ownership_checker.ts:2810, 2813` 把调用方的 `this.viewParams` 传给 `isView`，而不是 `sig.typeParams ∪ this.viewParams`。因此前向引用或纯 `.jni` 泛型函数（如 `fn ext_gen<T: Tr>(t: T) -> str`）在 `FlowContract` 中 `T` 不在调用方 `viewParams` 内，漏掉 `In(t) → ret` 与 `In(t) → mutViewDests`（仅靠 `placeCanEscape` 碰巧给了一条 `Place` 边，导致 `buf` 修改不报 `E0202`）。
3. **核心缺陷 3（`In` 与 `Place` 误写为 `else if` 互斥，且平行实现于两处）：**
   - `compiler/src/verify/ownership_checker.ts:2813-2818` 与 `compiler/src/verify/flow_summary.ts:36-39`（`contractEdges`）两处平行实现均写成 `if (isView(...)) ... else if (placeCanEscape(...)) ...`。
   - 违反 **core/03 §2**（L73：同一形参可同时提供 `In(p)` 与 `Place(p)`，如 `struct Req { s: str, buf: String }`、类型形参 `T`、`mut` 视图形参）与 **§3.6**（L196）。导致 `Req` 经函数值 / 闭包 / 前向引用 / `.jni` / 未覆盖默认方法调用时完全丢失 `Place(r) → ret`（零诊断、运行期 UAF），且 `flow_summary.ts#implWithinContract` 会把合法的 `FlowImpl(from_req) = { place:r }` 误判为越界。
4. **配套映射收口（core/03 §3.7）：**
   - `compiler/src/verify/ownership_checker.ts:2760-2769`（`mapTok("in", i)`）：当 `In(p)` 映射到非 `dyn` 形参的已知非视图具体实参（如 `via_gen(Own { n: 1 })`）时，应按 **core/03 §3.7**（L217：“实例化后 $\neg\text{IsView}(\text{Type}(a_p))$ 时为空”）直接返回 `[]`，避免对非视图调用/循环表达式误触发 `originSet(..., true)` 兜底；同时对栈 `dyn` 形参（含分支叶子带 `ToDyn` 的实参）保持完整递归。

#### 2.3 `generic_temp` 是否同时报 `E0207` 的规范条文判定

- **结论：`generic_temp`（`val v: str = via_gen(Holder { s: buf.as_str() }); buf = ...`）按现行规范应同时报 `E0207` 与 `E0202`。**
- **条文依据：**
  1. `core/03 §3.3`（L158）：泛型默认只读形参 `t: T` 落点为调用方位置，故在 `via_gen<T: Tr>(t: T) -> str` 内 `Legal(ret) = { Static, In(t), Place(t) }`。
  2. `core/03 §3.6`（L196）：`via_gen` 体内 `t.name()` 经类型形参约束调用，选用 `FlowContract(Tr.name)`；对未知具体类型 `Self := T`，`In(self) → ret` 与 `Place(self) → ret` 均在契约内，经映射得 `FlowImpl(via_gen).ret = { Static, In(t), Place(t) }`。
  3. `core/03 §3.6`（L195）：泛型体只推导**一次**，实例化时**只丢弃去向非视图的边与映射为空的 `In`**（不丢弃 `Place` 边，保证视图流诊断与字典模式/单态化编译模式无关）。
  4. `core/03 §3.7`（L218–L228）与 `§3.1`（L122，`P-25`）：调用点 `In(t) ↦ Origin(Holder { s: buf.as_str() }) = { local:buf }`（触发改 `buf` 报 `E0202`），`Place(t) ↦ PlaceRoot(Holder { s: buf.as_str() }) = { Temp_stmt }`（混入绑定 `v` 触发 `E0207`）。

#### 2.4 逐条路径同根因判定

在 `git archive HEAD` 导出的临时副本上应用上述**同一处**统一修复（`flowContractEdges` + `substEnv` 透传），与撤回该修复逐条对照：

| 路径类别 | 撤回修复 | 应用修复 | 是否同一根因 | 处置 |
| :--- | :--- | :--- | :---: | :--- |
| 复测 9 个漏报探针（`k01_temp_literal`、`temp_call_result`、`temp_enum`、`temp_paren`、`temp_if_arm`、`temp_no_mutation`、`temp_static_field`、`temp_nonview_struct`、`generic_temp`） | 9/9 零诊断漏放 | 9/9 按规范报码 | **是** | 本单修复 |
| 内层块具名局部经 `via_dyn` / `via_gen` / `d.name()` 逃逸（`R1/R2/R6_*_inner`） | 零诊断漏放 | 报 `E0203 + E0202` | **是** | 本单修复 |
| `heap dyn Tr` 方法调用（`via_hdyn` 临时值、`h.name(); drop h`） | 零诊断漏放（UAF） | 报 `E0207` / `E0202` | **是** | 本单修复 |
| `dyn` / `T: Tr` 的 `mut` 去向吸收（`via_dyn_put`、`via_gen_put`、`via_gen_set`） | 零诊断漏放（UAF） | 报 `E0207 + E0202` / `E0202` | **是** | 本单修复 |
| Trait `Self` 作第二形参（`a.pick(b)`）与关联函数（`T.from_other(x)`） | 零诊断漏放（UAF） | 报 `E0207 + E0202` | **是** | 本单修复 |
| 复合视图+拥有结构 `Req` 经 `FlowContract`（函数值 / 闭包 / 前向引用 / `.jni` / 默认方法） | 零诊断漏放（UAF） | 报 `E0207` | **是** | 本单修复 |
| 前向引用 / 纯 `.jni` 泛型函数丢 `In` 边（`R3_fwd_gen_temp_mut`、`R10_jni_gen_temp_mut`） | 仅报 `E0207`，漏 `E0202` | 报 `E0207 + E0202` | **是** | 本单修复 |
| 跨模块 `dep.via_dyn` / `dep.via_gen` | 零诊断漏放 | 报 `E0207 + E0202` | **是** | 本单修复 |
| **`TraitDecl` 默认方法体内部经 `self` 调其他 trait 方法写 `mut` 去向（`R5_default_body_bad_mut`）** | **零诊断（`jrt` UAF）** | **仍然零诊断（`jrt` UAF）** | **否（不同根因）** | **新登台账 `D247`，`NEED_HUMAN` 报用户定排期，本单不顺手修** |

**`D247` 独立根因说明：** 在 `TraitDecl` 默认方法体（如 `trait BadDef { fn get(self) -> str; fn leak(self, mut dst: Holder) -> void { dst.s = self.get() } }`）中，`decl_check` 将 `self.src.ty` 保留为 `TypeName("Self")`，而 `borrow_cfg/build.ts:1418` 对 `TraitDecl` 成员 `pushFn` 传入 `selfTy = BadDef` 且未在 `typeParams`/`typeParamBounds` 中建立 `Self` 绑定。因此 `self.get()` 在 `builtinSig` 中按 `receiverKey(Self) = "Self"` 查找失败直接返回 `null`（根本未进入 `FlowContract`），且 `checkFn` 中 `BadDef.leak` 的 `legalRet` / `self.origin` 也缺失 `in:self` / `place:self`。实测在 `HEAD` 与 D236 修复原型上均 `jenny check` 退出码 `0`、`jenny run --unchecked --fn f` 报 `[UAF] 字符串缓冲已释放`（退出码 `1`）。

---

### 3. 正交扫描实测（交接单第 0 步 #3）

说明：下表在起点 `9b95216e` 与导出副本原型修复版上逐格实测，覆盖全部 10 类被调方形态、实参形态（含形参位与接收者位）与 4 类去向（新绑定、已有绑定赋值、`mut` 去向、`return`）。`HEAD` 起点漏报格标 **❌ 漏报**；`R1`–`R8` 共享夹具文件内因 `PRE` 辅助函数名 `mk_opt` 位置无影响诊断已剔除噪声，仅记录所有权/视图诊断。

| 组别（被调方形态） | 格 ID | 写法概要（位置 / 去向） | 规范期望（条文） | 起点 `9b95216e` | 原型修复后 | 判定 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. 具名函数（`dyn` / `heap dyn` 形参）** | `R1_dyn_named_ok` | 具名局部 `h` 不改源（新绑定） | 通过（core/03 §3.1/§3.2） | 通过 | 通过 | 正例 |
| | `R1_dyn_named_inner` | 内层块具名局部 `h` → 外层赋值，改 `buf` | `E0203 + E0202`（§3.1/§3.2/§3.7） | **❌ 通过** | `E0203, E0202` | 同因 |
| | `R1_dyn_struct_lit` | 结构体字面量 `Holder{…}`，改 `buf` | `E0207 + E0202`（§3.1/§3.4/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_enum_lit` | 枚举字面量 `E.A(…)`，改 `buf` | `E0207 + E0202`（§3.1/§3.4） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_call_res` | 调用结果 `mk(…)`，改 `buf` | `E0207 + E0202`（§3.1/§3.4） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_paren` | 括号 `(Holder{…})`，改 `buf` | `E0207 + E0202`（§3.1/§3.4） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_match_arm` | `match` 分支临时，改 `buf` | `E0207 + E0202`（§3.1/§3.4） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_coalesce` | `??` 分支临时，改 `buf` | `E0207 + E0202`（§3.1/§3.4） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_own_temp` | `own` 移交临时 `id_own(own ob)` | `E0207`（§3.1/§3.4） | **❌ 通过** | `E0207` | 同因 |
| | `R1_dyn_str_lit_ok` | 字符串字面量 `via_dyn("hello")` | 通过（§3.1 `PlaceRoot(lit)=Static`） | 通过 | 通过 | 正例 |
| | `R1_dyn_nonview_temp` | 不含视图临时 `Own { n: 1 }` | `E0207`（§3.1 `Origin=Temp_stmt`） | **❌ 通过** | `E0207` | 同因 |
| | `R1_dyn_dest_assign` | 已有绑定赋值 `v = via_dyn(temp)` | `E0207 + E0202`（§3.4/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_dest_mut` | `mut` 去向 `via_dyn_put(temp, mut dst)` | `E0207 + E0202`（§3.3a/§3.4/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_dest_return` | `return via_dyn(Holder { s: buf.as_str() })` | `E0207`（§3.3/§3.4） | **❌ 通过** | `E0207` | 同因 |
| | `R1_hdyn_temp` | `via_hdyn(new heap OwnedBuf{…})` | `E0207`（§2 所有权边 + §3.6/§3.7） | **❌ 通过** | `E0207` | 同因 |
| | `R1_hdyn_named_ok` | `val h: heap dyn Tr = …; via_hdyn(h)` | 通过（§2/§3.2） | 通过 | 通过 | 正例 |
| **2. 具名函数（泛型形参 `T: Tr`）** | `R2_gen_named_ok` | 具名局部 `h` 不改源 | 通过（§3.6/§3.7） | 通过 | 通过 | 正例 |
| | `R2_gen_named_inner` | 内层块具名局部 `h` → 外层赋值，改 `buf` | `E0203 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0203, E0202` | 同因 |
| | `R2_gen_struct_lit` | 结构体字面量，改 `buf` | `E0207 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R2_gen_enum_lit` | 枚举字面量，改 `buf` | `E0207 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R2_gen_call_res` | 调用结果 `mk(…)`，改 `buf` | `E0207 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R2_gen_own_temp` | `own` 移交临时 `id_own(own ob)` | `E0207`（§3.6/§3.7） | **❌ 通过** | `E0207` | 同因 |
| | `R2_gen_nonview_temp` | 不含视图临时 `OwnedBuf { buf: … }` | `E0207`（§3.6/§3.7） | **❌ 通过** | `E0207` | 同因 |
| | `R2_gen_dest_assign` | 已有绑定赋值 `v = via_gen(temp)` | `E0207 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R2_gen_dest_mut_put` | `mut` 去向 `via_gen_put(temp, mut dst)` | `E0202`（`In(t)→dst`，`mut` 去向不含 `Place`） | **❌ 通过** | `E0202` | 同因 |
| | `R2_gen_dest_mut_self` | `mut self` 接收者 `via_gen_set(mut h, buf.as_str())` | `E0202`（§3.3a/§3.6/§3.7） | **❌ 通过** | `E0202` | 同因 |
| | `R2_gen_dest_return` | `return via_gen(Holder { s: buf.as_str() })` | `E0207`（§3.3/§3.6/§3.7） | **❌ 通过** | `E0207` | 同因 |
| | `R2_gen2_self_second_param` | `trait Tr2 { fn pick(self, other: Self) -> str }` 第二个 `Self` 形参 | `E0207 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R2_gen2_bound_assoc` | 约束关联函数 `T.from_other(x)`（`x: Self`） | `E0207 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| **3. 具名函数（具体形参 / 前向引用）** | `R3_val_struct_lit` | `via_val(Holder{…})`（`FlowImpl`） | `E0202`（§3.6） | `E0202` | `E0202` | 正常 |
| | `R3_req_temp` | `via_req(Req{…})`（`FlowImpl`） | `E0207`（§3.6） | `E0207` | `E0207` | 正常 |
| | `R3_fwd_req_temp` | 前向引用 `fwd_req(Req{…})`（`FlowContract`） | `E0207`（§2/§3.6 `In` 与 `Place` 并存） | **❌ 通过** | `E0207` | 同因 |
| | `R3_fwd_gen_temp_mut` | 前向引用泛型 `fwd_g(Holder{…})`，改 `buf` | `E0207 + E0202`（§3.6/§3.7） | **❌ 仅 `E0207`（漏 `E0202`）** | `E0207, E0202` | 同因 |
| **4. 静态解析方法（接收者位）** | `R4_static_holder_temp` | `(Holder{…}).name()`，改 `buf` | `E0202`（`FlowImpl`） | `E0202` | `E0202` | 正常 |
| | `R4_static_req_temp` | `(Req{…}).name()` | `E0207`（`FlowImpl`） | `E0207` | `E0207` | 正常 |
| | `R4_static_own_ok` | `(Own { n: 1 }).name()`（返回 `"k"`） | 通过（`FlowImpl = {Static}`） | 通过 | 通过 | 正例 |
| **5. 未覆盖 trait 默认方法** | `R5_default_holder_temp` | `(Holder{…}).alias()`，改 `buf` | `E0202` | `E0202` | `E0202` | 正常 |
| | `R5_default_req_temp` | `(Req{…}).alias()`（回退 `FlowContract`） | `E0207`（§3.6） | **❌ 通过** | `E0207` | 同因 |
| | `R5_default_dyn_temp` | `via_alias(Holder{…})`（经 `dyn` 调默认方法） | `E0207 + E0202`（§3.6） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R5_default_body_bad_mut` | **默认方法体内 `dst.s = self.get()`** | `E0203`（§3.3a，`Place(self)` 禁入 `mut` 去向） | **❌ 通过（`jrt` UAF）** | **❌ 通过（`jrt` UAF）** | **不同根因 → `D247`** |
| **6. `dyn` 方法直接调用（接收者位）** | `R6_dyn_direct_inner` | 内层块 `val d: dyn Tr = h; v = d.name()`，改 `buf` | `E0203 + E0202`（§3.1/§3.6） | **❌ 通过** | `E0203, E0202` | 同因 |
| | `R6_dyn_outer_host_ok` | 外层 `o: Own`，内层 `d: dyn Tr = o; v = d.name()` | 通过（§2 视图边，不借 `d` 自身槽） | 通过 | 通过 | 正例 |
| | `R6_hdyn_direct_drop` | `val h: heap dyn Tr = …; val v = h.name(); drop h` | `E0202`（§2 所有权边 + §3.2） | **❌ 通过（UAF）** | `E0202` | 同因 |
| **7. 函数值** | `R7_fnval_holder_temp` | `g: fn(Holder) -> str` | `E0202`（§3.6） | `E0202` | `E0202` | 正常 |
| | `R7_fnval_req_temp` | `g: fn(Req) -> str` | `E0207`（§2/§3.6） | **❌ 通过（UAF）** | `E0207` | 同因 |
| | `R7_fnval_dyn_temp` | `g: fn(dyn Tr) -> str` | `E0207 + E0202`（§3.1/§3.6） | `E0207, E0202` | `E0207, E0202` | 正常 |
| **8. 闭包** | `R8_closure_dyn_temp` | `val g = fn(t: dyn Tr) -> str { … }; g(temp)` | `E0207 + E0202`（§3.6） | `E0207, E0202` | `E0207, E0202` | 正常 |
| | `R8_closure_req_temp` | `val g = fn(r: Req) -> str { … }; g(Req{…})` | `E0207`（§2/§3.6） | **❌ 通过（UAF）** | `E0207` | 同因 |
| **9. 跨模块函数（有 `.jn`）** | `R9_xmod_dyn_temp` | `dep.via_dyn(dep.Holder{…})`，改 `buf` | `E0207 + E0202`（§3.6） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R9_xmod_gen_temp` | `dep.via_gen(dep.Holder{…})`，改 `buf` | `E0207 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| **10. 纯 `.jni` 外部函数** | `R10_jni_dyn_temp` | `ext.ext_dyn(ext.Holder{…})`，改 `buf` | `E0207 + E0202`（§3.6） | `E0207, E0202` | `E0207, E0202` | 正常 |
| | `R10_jni_gen_temp_mut` | `ext.ext_gen(ext.Holder{…})`，改 `buf` | `E0207 + E0202`（§3.6/§3.7） | **❌ 仅 `E0207`（漏 `E0202`）** | `E0207, E0202` | 同因 |
| | `R10_jni_req_temp` | `ext.ext_req(ext.Req{…})` | `E0207`（§2/§3.6） | **❌ 通过（UAF）** | `E0207` | 同因 |

---

### 4. 全流水线触点与平行状态核对（SOP §4.2 第 2、3 项）

对照 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 逐阶段核对：

| 流水线阶段 | 涉及模块 | 本单改动 / 下游影响 | 是否引入平行表或模块级状态 |
| :--- | :--- | :--- | :--- |
| 1. 前端解析与门禁 | `lexer.ts`、`rd_parser.ts`、`feature_gate.ts`、`syntax_checker.ts` | 零改动 | 否 |
| 2. Core 去糖与名字解析 | `core/lower.ts`、`resolve/resolver.ts`、`resolve/module_paths.ts` | 零改动 | 否 |
| 3. 定型与声明检查 | `verify/decl_check/*.ts` | 零改动（实测 `k01`、`temp_call_result`、`temp_enum`、`temp_paren`、`temp_if_arm`、`temp_nonview_struct` 全部已正确挂载 `e.src.coerce = [ToDyn]`） | 否 |
| 3. 借用 CFG 构造与类型谓词 | `verify/borrow_cfg/build.ts`、`verify/borrow_cfg/types.ts` | `build.ts:1374` 为 `TraitDecl` 成员签名补入 trait 级 `typeParams`；`types.ts` 中 `dynMethodSig` / `boundMethodSig` 返回 `{ sig, traitName }` 以填充 `substEnv`，并新增 `FlowContract` 唯一实现 `flowContractEdges` | **净消除 1 处平行实现**，零新增模块级状态与旁注表 |
| 3. 所有权检查与流摘要产物 | `verify/ownership_checker.ts`、`verify/flow_summary.ts` | `ownership_checker.ts:2808-2828` 与 `flow_summary.ts:32-41` 均删除各自手写循环，统一委托给 `flowContractEdges`；`mapTok("in")` 按 core/03 §3.7 过滤已知非视图非 `dyn` 实参 | 否（`Checker` 成员字段不变，`FC-10` 自检全过） |
| 3. 边界 / 效果 / 包检查 | `bounds_prover.ts`、`effect_inferencer.ts`、`module/package.ts` | 零改动 | 否 |
| 4. 参考后端与运行时 | `backend/js/gen.ts`、`runtime/jrt.ts` | 零改动 | 否 |
| 规范 / 生成物 / 库 / 基准 | `docs/design/specs/`、四大 `*.gen.ts`、`library/`、`benchmarks/` | 零改动 | 否 |

- **AST 节点构造 / 浅拷贝触点（SOP §4.2 第 3 项）：** 本单不增删改任何 Surface/Core AST、IR（`BcModule`/`BcFn`/`BcExpr`）或 `FlowImpl`/`FlowSummaryFile` 节点/结构字段，无浅拷贝丢键风险。

---

### 5. 结构设计卡（改什么 / 不改什么 / 修法性质 / 规模评估）

#### 5.1 改什么

1. **`compiler/src/verify/borrow_cfg/types.ts`：**
   - `dynMethodSig`（`:591`）与 `boundMethodSig`（`:600`）返回 `{ sig: FnSig; traitName: string } | null`，使 `callSig` 与 `builtinSig` 分别构造 `substEnv: new Map([[traitName, rt]])`（保留 `rt` 以区分栈 `dyn`/`mut dyn` 与 `heap dyn`）和 `substEnv: new Map([[traitName, name(owner)]])`。
   - 新增唯一真值实现 `flowContractEdges(model, sig, opts)`（core/03 §3.6）：
     - 形参有效类型 `effTy(p)`：对 `p.isSelf` 优先取实际接收者类型 `opts.recvTy`（如 `dyn Tr`、`mut dyn Tr`、`heap dyn Tr`、`T`、`heap T`），其余经 `opts.substEnv` 代换（覆盖 `other: Self`、`T.from_other(x: Self)` 等）；
     - `allTp = sig.typeParams ∪ callerTypeParams`（用于 `placeCanEscape`），`viewTp = sig.typeParams ∪ callerViewParams`（用于 `isView`）；
     - `retMayBeView = effRet !== null && isView(model, effRet, viewTp)`（非视图返回值不产 `→ ret` 边）；
     - `mutViewDests` 覆盖 `p.mode === "mut"` 或 `mut dyn` 形参且满足 `isView(model, effTy(p), viewTp)`；
     - **`In(p)` 与 `Place(p)` 两条独立 `if`（非 `else if`）：**
       - 若 `isView(model, ty, viewTp)`：加 `in(i) → ret`（当 `retMayBeView`）与 `in(i) → d`（对所有 `d ∈ mutViewDests`）；
       - 若 `retMayBeView && !isStackDynSelf && placeCanEscape(model, { mode: p.mode, ty }, allTp)`：加 `place(i) → ret`。其中 `isStackDynSelf`（`p.isSelf` 且 `ty` 为栈 `dyn`/`mut dyn`）对应 core/03 §2 路径规则第 2 条——栈 `dyn` 解引用经视图边，底层对象位置已由 `Origin(dyn(x)) = PlaceRoot(x) ∪ Origin(x)` 经 `In(self)` 承载，不得误借 16B 胖指针自身槽位 `Place(recv)`；而 `heap dyn` 是所有权边（`star(dyn)`，非视图），自然走 `Place(self)`；
     - `hasEnv === true` 时加 `env → ret` 与 `env → d`。
2. **`compiler/src/verify/flow_summary.ts`：**
   - `contractEdges(model, sig)`（`:33`）删除重复循环，直接委托 `flowContractEdges(model, sig, { hasEnv: true })`。
3. **`compiler/src/verify/ownership_checker.ts`：**
   - `callApply`（`:2808-2828`）删除手写 `FlowContract` 循环，统一调用 `flowContractEdges(this.model, sig, { substEnv: hit?.substEnv, recvTy, callerTypeParams: this.curTypeParams, callerViewParams: this.viewParams, hasEnv: closureTy !== null })`。
   - `mapTok("in", i)`（`:2760-2769`）：按 core/03 §3.7，当实参静态类型非空且 `¬isViewTy(aTy)`、无 `ToDyn` 且代换后形参非栈 `dyn` 时返回 `[]`（不再走 `originSet(..., true)` 误补 `unknown` 或串入非视图调用源）。
4. **`compiler/src/verify/borrow_cfg/build.ts`：**
   - `registerSig`（`:1150`）增加可选 `ownerTypeParams: readonly TypeParam[] = []` 并在 `TraitDecl`（`:1374`）传入 `item.typeParams`，确保泛型 trait 成员的 `sig.typeParams` 完整。
5. **语料、测试与台账（编码阶段）：**
   - 按交接单要求先红后绿，补齐 9 个复测漏报反例、6 个对照组、正交扫描漏报格、近邻正例与同构探针，登记回测清单并追加 `D236` 台账状态。

#### 5.2 不改什么

- 不改 core/03、next/01 或任何现行规范文字与四大生成物。
- 不改 `FlowImpl` 与 `FlowSummaryFile` 的公共数据结构与序列化格式。
- 不碰 Arena 与 `jrt`；不做 `D127`、`D232`、`D241`。
- **不顺手修复不同根因的 `D247`**（`TraitDecl` 默认方法体内部 `self.src.ty = Self` 导致 `builtinSig` 失效与 K1-I0 漏检）——用户已于 2026-11-24 在 Q1（`7f0f1bde`）拍板选 A：本单按当前设计卡推进 `D236`，`D247` 保持台账登记并另开独立修复单排期。

#### 5.3 修法性质与规模评估（SOP §4.1）

- **修法性质：根本解决。** 规则唯一收口在 `borrow_cfg/types.ts#flowContractEdges`，消除 `ownership_checker.ts` 与 `flow_summary.ts` 两份平行实现，不按 `dyn`、泛型、函数值或具体类型打补丁；导出副本原型实测 `patch_census` 7 项指标（`S/F/T/R/W/K/G`）全为 `+0`（`51/22/6/270/105/35/9` 持平）。
- **规模评估：** 仅涉及 4 个既有 `verify/` 文件内的局部函数收口，不改动 `FlowImpl` 推导公共结构或跨模块摘要格式，无需大改架构；但因合并了两处 `FlowContract` 平行实现，已按 SOP §4.2 交付本结构设计卡与失败关闭防线清单。

---

### 6. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | AST 消费点 / 环节 | 防线要求与失败关闭判定 |
| :--- | :--- | :--- |
| **FC-D236-1** | `FlowContract` 边集生产者（`borrow_cfg/types.ts`、`ownership_checker.ts`、`flow_summary.ts`） | `ownership_checker.ts#callApply` 与 `flow_summary.ts#contractEdges` 均唯一调用 `flowContractEdges`；`In(p)` 与 `Place(p)` 必须为两条独立 `if`（禁止 `else if` 互斥），确保同时具备视图与调用方落点的形参（泛型 `T`、`Req`、`mut` 视图形参）不丢任一边。 |
| **FC-D236-2** | Trait 方法与约束调用签名消费点（`CallExpr` 方法调用 / 关联函数调用 `dynMethodSig`、`boundMethodSig`、`tpBounds`、`registerSig`） | 凡解析到 `TraitDecl` 签名的入口均须传递 `substEnv` 将 trait 名（`Self`）代换为实际接收者/类型形参，且 `TraitDecl` 的 trait 级 `typeParams` 进入 `sig.typeParams`；禁止把未代换的 trait 名直接送入 `isView`/`placeCanEscape` 滑进 `"trivial"` 放行。 |
| **FC-D236-3** | 接收者存储类别消费点（栈 `dyn`/`mut dyn` vs `heap dyn` vs `T`/`heap T`） | 栈 `dyn`/`mut dyn` 接收者按视图边走 `In(self)`（吸收 `Origin(dyn(x)) = PlaceRoot(x) ∪ Origin(x)`），不叠加 `Place(recv)`（避免合法 `via_dyn`/`d.name()` 误报）；`heap dyn` 接收者保留 `star(dyn)` 按所有权边走 `Place(self)`，拦截临时 `heap dyn`（`E0207`）与 `drop h`（`E0202`）。 |
| **FC-D236-4** | `mut` 去向吸收消费点（`mut` 形参、`mut self` 接收者、`mut dyn` 形参：`applyCallAbsorb` → `absorbDest`） | `mutViewDests` 覆盖 `p.mode === "mut"` 与 `mut dyn` 且使用 `viewTp = sig.typeParams ∪ callerViewParams` 判定，保证 `via_dyn_put`、`via_gen_put`、`via_gen_set`、`via_mdyn_set` 等 `mut` 去向完整吸收并即时触发 `E0202`/`E0203`/`E0207`。 |
| **FC-D236-5** | 调用返回值 4 类去向消费点（`checkBind` 新绑定、`checkAssign`/`absorbAssign` 赋值、`checkRetView` 返回、`originOf` 嵌套表达式/复合构造/分支臂尾） | 4 类消费点全部读取同一 `callApply` 产出的 `result` 与 `viaContract`：`Temp_stmt` 混入绑定/赋值/返回均报 `E0207`，源修改均报 `E0202`，寿命越界均报 `E0203`，经契约路径产出的令牌继续附“此处使用签名契约”。 |
| **FC-D236-6** | 实参形态消费点（字面量 / 枚举 / 调用 / 括号 / `if` / `match` / `??` / 管道 `|>` / `own` 临时 / 字符串字面量 / 非视图临时） | `mapTok("in")` 按 core/03 §3.7 对非 `dyn` 形参且 `¬isViewTy(aTy)` 的实参返回 `[]`，但对栈 `dyn` 形参（即使 `ToDyn` 挂在 `if`/`match`/`??` 分支叶子上）必须完整递归 `originOf`；`mapTok("place")` 统一经 `placeRoots` 对所有非位置右值临时产出 `temp`。 |
| **FC-D236-7** | 跨模块与外部声明消费点（跨模块 `FlowImpl`、纯 `.jni`、前向引用、函数值、闭包、未覆盖 trait 默认方法调用） | 跨模块有 `.jn` 的 `via_dyn`/`via_gen` 推导出的 `FlowImpl` 在依赖侧即经 `flowContractEdges` 完整保留 `in`/`place` 边；无 `FlowImpl` 的纯 `.jni`/前向引用/函数值/闭包/默认方法调用回退同一 `flowContractEdges`，不遗漏 `sig.typeParams` 或 `Place` 边。 |
| **FC-D236-8** | 范围隔离防线（不同根因 `D247`） | `TraitDecl` 默认方法体内部 `self.src.ty = Self` 导致的 `builtinSig` 失效（`D247`）不在本单静默打补丁，已独立登记台账并经用户 Q1（`7f0f1bde`）拍板选 A 另开独立修复单排期。 |

---

### 7. 探针维度与撤回变异计划（编码与 G4 用）

1. **语料与单测维度：**
   - **D236 复测 9 反例 + 6 对照组**全量入库（`mode: run` 验证 `check` 拒绝且 `--unchecked` 复现 UAF）；
   - **正交扩展反例：** 内层块 `named_local`/`generic_named`/`d.name()`、`heap dyn` 临时与 `drop`、`via_dyn_put`/`via_gen_put`/`via_gen_set` `mut` 去向、`Req` 经函数值/闭包/前向引用/纯 `.jni`/默认方法、`Self` 第二形参与 `T.from_other` 关联函数、跨模块 `dep.via_dyn`/`dep.via_gen`、括号/别名/管道同构对；
   - **近邻正例：** 具名局部不改源、`via_dyn("hello")` 字符串字面量、`R6_dyn_outer_host_ok` 外层宿主 + 内层 `dyn`、返回 `Static` 来源、实参拥有值且返回非视图、`T: Tr + NonView` 合法用法。
2. **撤回变异计划（编码阶段 G4 在导出副本上至少 4 刀）：**
   - **刀 1：** 撤回 `dynMethodSig` 的 `substEnv` 透传 → `k01` 及全部 `dyn` / `heap dyn` 新增反例全红；
   - **刀 2：** 撤回 `flowContractEdges` 中 `effTy` 对 `substEnv`/`recvTy` 的应用 → `generic_temp`、`R2_*` 新增反例全红；
   - **刀 3：** 把 `flowContractEdges` 中 `Place` 的独立 `if` 改回 `else if` → `Req`（函数值/闭包/前向引用/纯 `.jni`/默认方法）及 `generic_temp` 的 `E0207` 变红；
   - **刀 4：** 把 `viewTp` 改回只用 `callerViewParams`（不含 `sig.typeParams`）→ 前向引用 / 纯 `.jni` 泛型函数的 `E0202` 变红。

---

### 8. 影响面预测清单（`impact-predict`，交接单第 0 步 #5）

在 `git archive HEAD` 导出的两份独立临时副本上应用本设计卡方案并实跑 `node compiler/tools/impact_scan.ts <基准副本> <原型副本> --report-only`（全仓含 `compiler/tests/spec_corpus/`、`docs/tests/`、提案探针、规范示例与 `library/`）：

- **实测汇总：** 当前树 **4,430** 个 `.jn`/`.jni` 文件，可比 **4,430** 个；**相同 4,430，新增拒绝 0，新增接受 0，其他诊断变化 0**（总耗时 109.9 秒；零误拒）。
- **原型自检附加实测：** `npm run typecheck` 0 错；`node tests/sema/run_tests.ts` 与 `node tests/sema/m2_gate.ts` 全过；`patch_census.py` 7 列增量全为 `0`。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 编码实施与自检（IMPLEMENTING）

### 1. 做了什么（全部属根本解决，零临时补丁 / 零 `TEMP` 标记）

1. **统一 `FlowContract(sig)` 唯一真值实现（`compiler/src/verify/borrow_cfg/types.ts:446-508`）：**
   - 新增 `FlowContractEdge` 与 `flowContractEdges(model, sig, opts)`，合并原分散在 `ownership_checker.ts` 与 `flow_summary.ts` 的两份平行循环。
   - `allTp` / `viewTp` 统一纳入 `"Self"` 与 `sig.typeParams`（并集调用方 `callerTypeParams` / `callerViewParams`）；`effTy(p)` 对 `p.isSelf` 优先取调用点 `recvTy`，其余经 `substEnv` 代换。
   - `retMayBeView = effRet !== null && isView(model, effRet, viewTp)` 守卫所有 `→ ret` 边；`mutViewDests` 覆盖 `p.mode === "mut"` 与 `mut dyn`（`pk.name === "mutdyn"`）。
   - `In(p)` 与 `Place(p)` 为两条独立 `if`（非 `else if`），覆盖泛型 `T` 与复合视图+拥有结构（如 `Req`）；向 `mutViewDests` 发射 `In` 边时排除 `d === p.name` 自环（避免 `mut self` 经 `ToDyn` 擦除调用 `mut dyn` 方法时把 `Place(self)` 误写回 `self` 触发 `E0203`，修复 `E33 NM8`）。
   - `isStackDynSelf` 仅对 `p.isSelf` 且类型为栈 `dyn` / `mut dyn` 排除 `Place(recv)`。
2. **Trait `Self` 独立哨兵与泛型实参保留（`compiler/src/verify/borrow_cfg/build.ts:126-129, 173-177, 1160-1171, 1376-1382`）：**
   - `TraitDecl` 成员签名统一用独立哨兵 `{ kind: "name", name: "Self", args: [] }` 编码 `Self`（不再用 trait 名，杜绝 `subst` 污染签名里的 `dyn Tr` / `heap dyn Tr`），并将 trait 级 `item.typeParams` 合并进 `sig.typeParams`。
   - `TypeDyn` 与 `heap dyn` 降级到 `CoreType` 时保留 `lastTypeArgs(target)`（使 `dyn Mapper<Holder>` 携带 `[Holder]`）。
3. **仅在真正在用的 `builtinSig` 路径构造 `substEnv`（`compiler/src/verify/borrow_cfg/types.ts:961-1010`）：**
   - `dynMethodSig` 命中时构造 `Self -> rt` 及 `traitArgs -> sig.typeParams[0..n]`；`tpBounds` 命中时构造 `Self -> autoDeref(rt)`；`boundMethodSig` 命中时构造 `Self -> name(owner)`。
   - **未碰 `callSig` / `callRet` 死代码**（核对补充 N3）。
4. **消费侧委托与非视图实参过滤（`compiler/src/verify/flow_summary.ts:32-40`、`compiler/src/verify/ownership_checker.ts:2761-2785, 2823-2833`）：**
   - `flow_summary.ts#contractEdges` 与 `ownership_checker.ts#callApply` 均删除旧手写循环，统一委托 `flowContractEdges`。
   - `ownership_checker.ts#mapTok("in")` 按 core/03 §3.7 对 `aTy !== null && !hasUnknown(this.model, aTy, this.curTypeParams) && !this.isViewTy(aTy) && this.toDyn(a) === null && !this.isDynTy(pTy)` 返回 `[]`（含 `!hasUnknown` 失败关闭守卫，核对补充 N1）。
5. **规范语料与单测锁定：**
   - 新增 **58 条**规范语料（严格一分支一文件）：`E0207-N34`～`N66`（33 条）、`E0202-N78`～`N90`（13 条）、`E0203-N27`～`N29`（3 条）、`E0207-P16`～`P24`（9 条），覆盖 9 个复测漏报探针、6 个对照组、正交扫描全部同因漏报格、6 项核对补充、13 刀撤回变异锁死、跨包/纯 `.jni`/别名/括号同构对与近邻正例。
   - `compiler/tests/sema/flow_summary_tests.ts` 新增 **T48～T52**（刀 10 `implWithinContract`、N6a 精确诊断条数、N5 `fn(mut dyn Tr) -> str`、5 条驱动豁免正例 `ok()` 的 `jrt` 实跑断言、`NM8` 自环去重与同包 `case.dep` 跨模块检验）。
   - 同步更新 `docs/design/specs/tests/regression_catalog.md` §1 E16 基线（`1964 条：run 1920/1920、gap 39、known 5`）与 `docs/ledger/compiler.md` `D236` / `D247` 状态列（只追加）。

### 2. 对第 0 步核对补充（N1～N6）的逐项落实

| 补充项 | 落实说明与锁死证据 |
| :--- | :--- |
| **N1（`!hasUnknown` 失败关闭）** | `ownership_checker.ts:2776` 明确要求 `!hasUnknown(this.model, aTy, this.curTypeParams)`；含 `gc` 字段结构体实参（定型为 `unknown`）保留 `originSet(a, true)` 兜底并由 `E0207-N65.jn` 锁死（刀 5b 撤回即红）。 |
| **N2（`Self` 哨兵不碰 trait 名）** | `build.ts:1380` 改以 `"Self"` 哨兵编码 `Self`，`types.ts:961-1010` 仅代换 `"Self"`（与 trait 泛型形参 `U`），绝不代换 trait 名 `Tr`；由 `E0207-N58`、`E0207-N59`、`E0202-N82`、`E0202-N89` 覆盖 `o: dyn Tr` 与 `-> heap dyn Tr` 的 `dyn` / `T: Tr` 双路径。 |
| **N3（不碰 `callSig`/`callRet` 与收窄 `FC-D236-2`）** | `types.ts` 中 `callSig` / `callRet` 零改动；`FC-D236-2` 范围收窄为**“视图流边计算入口（`builtinSig` → `flowContractEdges`）”**，模态检查路径（`ownership_checker.callSig` → `checkCallModes` / `pipeMut`）仅读参数 `mode` 字段而不消费 `Self` 类型，不受影响。 |
| **N4（撤回变异补满 10+ 刀）** | 在导出副本上实测全部 10 刀 + N1 刀 5b + 自环去重刀 11 + 核对刀 1a/1b，共 13 刀全部变红（详见下表 §5）。 |
| **N5（栈 `dyn` 的 `Place` 口径对称性说明）** | 按 core/03 §2 路径规则第 2 条（栈 `dyn` / `mut dyn` 经视图边解引用）与 §3.1/§3.7：对 `d.name()` 的 **`self` 接收者**，方法调用解引用到的是底层宿主对象而非 16B 胖指针槽位 `d`，底层宿主的 `PlaceRoot(x)` 已由 `Origin(dyn(x)) = PlaceRoot(x) ∪ Origin(x)` 经 `In(self)` 承载；而对**非 `self` 的 `mut dyn` 形参**（如 `fn(mut dyn Tr) -> str`），`placeCanEscape`（`types.ts:441`）与 `FlowImpl` 的 `legalRet`（`ownership_checker.ts:772`）保持现有对称口径，以保证函数值调用 `g(mut h)` 在内层块 `h` 场景下沿用 K1-T1 拒绝（由 `E0207-P21` 与 `T50` 锁死修复前后一致：外层局部合法、内层局部报 `E0203 + E0202`）。 |
| **N6(a)（`direct_method_dyn_local` 新增第 2 条 `E0207`）** | 按 core/03 §3.4 与 §3.7：`val d: dyn Tr = Holder { s: buf.as_str() }` 处 `d` 的 `Origin` 含 `Temp_stmt`（第 1 条 `E0207`）；随后 `val v: str = d.name()` 经 `FlowContract(Tr.name)` 的 `In(self) → ret` 吸收 `Origin(d)`，故 `Origin(v)` 同样含 `Temp_stmt`（第 2 条 `E0207`，并注明“此处使用签名契约”）。此条为规范要求的级联诊断而非多报；已由 `T49` 锁定精确条数（2 条 `E0207` + 1 条 `E0202`）并由 `E0207-N64` 入库。 |
| **N6(b)（静态未覆盖默认方法回退 `FlowContract` 既有偏差）** | `R5_default_req_temp` 静态解析到未覆盖默认方法时，当前 `calleeKey` 查 `Tr|T#m` 命不中 `Tr.m` 的 `FlowImpl` 而按 `viaDefault` 回退 `FlowContract`，与 core/03 §3.6 调用点选用表第 2 行（应复用默认方法体推导出的 `FlowImpl`）存在既有保守偏差。已在 `docs/ledger/compiler.md` `D247` 状态列补注，且**未**把仅因回退 `FlowContract` 产生的多余拒绝写入规范语料（`E0207-N57` 测的是经 `dyn` 调用默认方法，按 core/03 §3.6 第 3 行本应走 `FlowContract`）。 |

### 3. 必做失败关闭防线逐项代码定位（SOP §5 G4）

| 防线编号 | 落点（`file:line`） | 核对结果 |
| :--- | :--- | :---: |
| **FC-D236-1** | `compiler/src/verify/borrow_cfg/types.ts:458-507`（`flowContractEdges`）、`ownership_checker.ts:2825-2833`、`flow_summary.ts:33-40` | ✅ 唯一入口、`In`/`Place` 独立 `if`、排除 `d === p.name` 自环 |
| **FC-D236-2**（按 N3 收窄为视图流边计算入口） | `compiler/src/verify/borrow_cfg/build.ts:126-129, 173-177, 1160-1171, 1376-1382`、`types.ts:961-1010`（`builtinSig`）；模态检查入口 `ownership_checker.callSig` 不受影响 | ✅ `Self` 哨兵 + trait `typeParams` + `dyn` 泛型实参透传 |
| **FC-D236-3** | `compiler/src/verify/borrow_cfg/types.ts:496-500`（`isStackDynSelf`） | ✅ 栈 `dyn`/`mut dyn` 接收者走 `In(self)` 不叠 `Place(recv)`，`heap dyn` 走 `Place(self)` |
| **FC-D236-4** | `compiler/src/verify/borrow_cfg/types.ts:481-487, 494`（`mutViewDests`） | ✅ 覆盖 `mut` 与 `mutdyn`，过滤 `d === p.name` 自环 |
| **FC-D236-5** | `compiler/src/verify/ownership_checker.ts:2825-2838`（统一回流 `result` / `dests` / `viaContract`） | ✅ 新绑定 / 赋值 / `mut` 去向 / `return` 四类去向共用 |
| **FC-D236-6** | `compiler/src/verify/ownership_checker.ts:2761-2785`（`mapTok("in")` + `!hasUnknown` 守卫 + `placeRoots`） | ✅ 完整覆盖全部实参形态及 `unknown` 失败关闭 |
| **FC-D236-7** | 跨包 `E0207-N61`/`N66`、纯 `.jni` `E0207-N62`/`N63`/`P24`、同包 `T52`、函数值/闭包/前向引用 `E0207-N53`～`N56` | ✅ 全路径统一收口 |
| **FC-D236-8** | `D247` 未动（`docs/ledger/compiler.md` 已登记并获 Q1 拍板选 A） | ✅ 范围严格隔离 |

### 4. 提交

- `8224649b` / `20d941d6`：第 0 步触点扫描、设计卡、正交扫描、`D247` 登记与用户 Q1 裁定同步。
- `0271cde3`：`[agy-code] feat(compiler)` — D236 核心实现（`flowContractEdges`、Trait `Self` 哨兵与泛型实参代换、`mapTok("in")` `!hasUnknown` 守卫）、57 条规范语料、`flow_summary_tests` T48～T51 与回测清单 E16 基线。
- `4640d9b4`：`[agy-code] fix(compiler)` — 去除 `flowContractEdges` `mut` 去向自环边（修复 `E33 NM8`）、补齐刀 6（`E0207-P17` `mut dyn` 内层接收者）/ 刀 7（`E0202-N90` `fn(mut dyn Settable, str) -> void`）与 `T52`、统一 `E0207-N61`/`N66` 为跨包 `path = "dep"` 布局并更新 E16 基线至 1964 条。
- `docs(tasks)` 收尾提交：见本日志所在提交（同步任务日志、交接单完成情况汇总与 `D236`/`D247` 台账）。

### 5. 验证（全部为提交态 `4640d9b4` 在 `git archive` 干净导出副本上的实测数字）

- **G2 先红实测（将 `4640d9b4` 最终 58 条语料与 `flow_summary_tests.ts` 拷入导出副本 `dc8c18c5`）：**
  - `spec_corpus.ts --strict`：`1878 / 1920` 通过，**42 / 58 条新增语料红**（`E0202-N78`～`N83`/`N89`/`N90`、`E0203-N27`～`N29`、`E0207-N34`～`N57`/`N60`～`N63`/`N65`/`N66`、`E0207-P19`；其余 16 条为 6 个对照组 + 8 条正例 + N2 防回归锁 `E0207-N58`/`N59`）。
  - `flow_summary_tests.ts`：`T48`、`T49`、`T52` FAIL（`T50`/`T51` 为对照与正例通过）。
- **复测探针 `node docs/design/archive/v0.2-acceptance-probes/2026-11-23_d236_scope_probes/run_probes.mjs`（`4640d9b4`）：** 15 / 15 全部符合规范期望，3 个 UAF 探针（`k01_temp_literal`、`temp_call_result`、`generic_temp`）均在 `check` 阶段拦截（`exit=1 E0207, E0202`）。
- **四大 `*-check` + `typecheck`（导出副本 `4640d9b4`）：**
  - `grammar-check`：通过（四方一致，零漂移）。
  - `diag-check`：通过（137 码 / 21 别名 / 24 panic 名）。
  - `attr-check`：通过（11 属性）。
  - `builtin-check`：通过（56 类 / 3 错误 / 50 常量 / 352 方法）。
  - `npm run typecheck`：`tsc 0 错误`。
- **全量回归与目录校验（导出副本 `4640d9b4`）：**
  - `cd compiler && node tools/regress.ts`：**40 / 40 项全部通过**（`E1`–`E40` 全绿；`E16` `1964` 条 `run 1920/1920`、`E23` 健全性缺陷 `0/0`、`E24` `0/0`、`E27/E28/E29` 异常 `0`、`E32` `3143/3143`、`E33` `1145/1145` 不符 `0`、`E34` `0`、`E36` 冲突 `0`、`E37` `14/14`、`E38` `3/3`、`E39` `71/71`、`E40` `0`）。
  - `cd compiler && node tools/regress.ts --catalog`：**出处 309 个 ID，清单 309 个 ID，一致**。
- **文档审计（导出副本 `4640d9b4`）：** `node tools/docs_audit.ts` — **失效链接 0 个（139 个文件）**。
- **新种子差分模糊（导出副本 `4640d9b4`）：**
  - `node tools/fuzz.ts --n 3000 --seed 2026112401 --show 0`：语料种子 `1860`，变异体 `2370`（跳过 `630`），参考执行累计 `256,619` 步，不可达语句变多 `0`，**健全性缺陷 `0`（内存）/ `0`（类型）**（接受 `384`：干净 `260`、未验证 `124`；拒绝 `1986`：违例 `245`、`illtyped 533`）。
- **`patch_census.py`（`4640d9b4` 对照 `origin/develop` `ab00da31`）：**
  - 合计 `S=51, F=22, T=6, R=270, W=105, K=35, G=9`，**7 列增量全为 `+0`**（无任何补丁特征增长）。
- **`impact_scan.ts`（`ab00da31` 对照 `4640d9b4`，`--report-only`）：**
  - 当前树 `4,494` 个文件，可比 `4,430` 个（只在当前有 `64` 个新增语料文件）；**相同 `4,430`，新增拒绝 `0`，新增接受 `0`，其他诊断变化 `0`**（预期外变化 `0`，与第 0 步 `impact-predict` 完全吻合）。
- **G4 撤回变异全表（导出副本 `4640d9b4` 上逐刀实测，13 / 13 刀全红）：**

| 刀号 | 撤回的判定分支 | 实测变红用例 |
| :--- | :--- | :--- |
| **刀 1a** | `dynMethodSig` 返回空 `substEnv`（不代换 `Self` 与 trait 泛型实参） | `E0202-N83` 红（多 `E0207`；`1919/1920`） |
| **刀 1b** | 撤回 `flowContractEdges` 的 `Self` 识别与 `effTy` 代换（D236 主修复） | **34 条红**（`E0202-N78`～`N83`/`N89`、`E0203-N27`～`N29`、`E0207-N34`～`N52`/`N57`/`N60`/`N61`/`N65`/`N66`；`1886/1920`） |
| **刀 2** | `effTy` 忽略 `recvTy` 与 `substEnv` | **7 条红**（`E0202-N83`/`N84`/`N86`、`E0203-N27`/`N29`、`E0207-P16`/`P17`；`1913/1920`） |
| **刀 3** | `flowContractEdges` 中 `Place` 独立 `if` 改回 `else if` | **13 条红**（`E0203-N28`、`E0207-N42`/`N49`～`N56`/`N62`/`N63`/`N66`；`1907/1920`） |
| **刀 4** | `viewTp` 移除 `sig.typeParams` | **2 条红**（`E0207-N56`、`E0207-N62`；`1918/1920`） |
| **刀 5a** | 去掉 `mapTok("in")` 非视图过滤 | `E0207-P20` 红（多 `E0207`；`1919/1920`） |
| **刀 5b（N1）** | 去掉 `mapTok("in")` 的 `!hasUnknown` 守卫 | `E0207-N65` 红（缺 `E0207`；`1919/1920`） |
| **刀 6** | 去掉 `isStackDynSelf` 排除 | `E0207-P17` 红（多 `E0203`；`1919/1920`） |
| **刀 7** | `mutViewDests` 去掉 `mutdyn` | `E0202-N90` 红（缺 `E0202`；`1919/1920`） |
| **刀 8** | `build.ts` 去掉 `TraitDecl` 的 `item.typeParams` | `E0202-N83` 红（缺 `E0202`；`1919/1920`） |
| **刀 9** | 去掉 `retMayBeView` 守卫 | `E0207-P19` 红（多 `E0202`；`1919/1920`） |
| **刀 10** | `flow_summary.contractEdges` 改回旧 `else if` 循环 | `flow_summary_tests` **`T48` FAIL**（`from_req: place:r; via_gen: place:t`） |
| **刀 11** | 去掉 `d !== p.name` 自环去重 | `flow_summary_tests` **`T52` FAIL**（且 `E33 NM8` 误报 `E0203`） |

### 6. 没做 / 交接

- 按用户 Q1 拍板（选 A），不同根因的 `D247`（`TraitDecl` 默认方法体内部 `self.src.ty = Self` 导致 `builtinSig` 失效，及静态未覆盖默认方法 `viaDefault` 回退 `FlowContract` 的既有偏差）保持台账登记，留待独立修复单，本单未动。
- 未改动任何规范卷、四大生成物、Arena、`jrt` 或 `fuzz.ts`。

---

## 返工与 Q2 裁定响应（REWORK）

### 1. 做了什么

1. **执行用户 Q2 裁定（选 A，`4af4c0e1`）：** 独立验收（[`2026-11-24_d236_temp_arg_view_origin_acceptance.md`](../../tests/2026-11-24_d236_temp_arg_view_origin_acceptance.md)）确认本单 D236 修复本身合格、修法根本、门禁全绿、留出探针 28/28 符合期望、零误拒；因新查出既有且不同根因的健全性缺陷 `D248`（关联类型投影 `T.Item` 返回来源丢失），用户拍板选 A——`D248` 与 `D247` 同样留在台账另开独立修复单排期，`D236` 按“已验收（根本）”收尾。因此本轮**零改动编译器源码**（`compiler/src/` 与独立验收对象 `33945f63` 完全一致）。
2. **落实验收报告 §5 附带建议：**
   - **A6 闭包 `env` 边锁定（提交 `c98e73e7`）：** 新增 `compiler/tests/spec_corpus/E0202/E0202-N91.jn`（闭包在内层块捕获外层 `buf` 的视图 `s` 并经 `v = g()` 返回给外层变量，块外改写 `buf` 须报 `E0202`），同步更新 `docs/design/specs/tests/regression_catalog.md` §1 E16 基线至 `1965 条（run 1921/1921、gap 39、known 5）`。
   - **A2 / A3 / A5 / A8 精度与对称性分支说明：**
     - `A2`（`tpBounds` 的 `Self -> autoDeref(rt)`）、`A3`（`boundMethodSig` 的 `Self -> name(owner)`）与 `A8`（`mapTok("in")` 中 `subst(p.ty, hit.substEnv)`）服务于调用点类型代换精度与口径统一；单刀撤回后 `"Self"` 仍留在 `allTp` / `viewTp` 内并走失败关闭保守判定，且 `mapTok("in")` 对非视图具体实参返回空集，故不影响健全性。
     - `A5`（`callApply` 传 `recvTy`）与 `substEnv["Self"]` 语义一致，确保 `effTy(self)` 始终准确读取调用点接收者类型（含 `isStackDynSelf` 区分栈 `dyn`/`mut dyn` 与 `heap dyn`），单刀撤回后有 `substEnv["Self"]` 兜底，不影响健全性。
3. **文档与台账闭环：** 在 `docs/ledger/compiler.md` 为 `D248` 追加用户 Q2 选 A 拍板记录、为 `D236` 追加返工补 A6 锁定语料记录（实施方严守铁律 6，仍写“自检通过，待独立验收”，由验收线在复核轮写入“已验收（根本）”）；在交接单文末追加 `## 完成情况汇总（返工）`。

### 2. 返工轮提交与实测验证（提交态 `c98e73e7`）

- **提交：** `c98e73e7`（`[agy-code] test(corpus): 新增 E0202-N91 锁死 FlowContract 闭包 env 边（验收撤回变异 A6）`）+ 本次 `docs(tasks)` 返工收尾提交。
- **验收脚本 `mutations.mjs A6` 实测：** `FlowContract 不发 env 边（hasEnv 恒 false）` → 语料 `1920/1921`，**`E0202-N91` 变红（缺 `E0202`）**。
- **全量回归与目录校验（`c98e73e7`）：**
  - `cd compiler && node tools/regress.ts`：**40 / 40 项全部通过**（`E16` `1965` 条 `run 1921/1921`、`E23` `0/0`、`E24` `0/0`、`E33` `1145/1145`）。
  - `cd compiler && node tools/regress.ts --catalog`：**出处 309 个 ID，清单 309 个 ID，一致**。
- **文档审计与 `preflight`：** 详见本次 `docs(tasks)` 提交后的最终实测（`docs_audit` 失效链接 `0`、`preflight` 8/8 通过退出码 `0`）。

---

## 流程摩擦

1. **`fuzz.ts` 内存单文件剥离路径（`withMain` 删 `u.src`）与同包多模块目录语料不兼容：** `compiler/tools/fuzz.ts:869-871` 仅跳过含 `lib/` 或 `Tapestry.toml` 含 `path =` 的目录种子，未跳过不含 `path =` 的同包多模块目录语料（如原 `E0207-N61` 含 `Tapestry.toml` + `dep.jn` + `case.jn`）。变异 `dep.jn` 时 `withMain` 删除 `u.src`，导致 `checkerVerdict` 以 `pkg = null` 把 `import case.dep` 当作外部未装载模块零诊断放行，而 `load(asts)` 又把两文件同装进 `jrt` 跑出预期 UAF，造成 `E24` 误报“内存健全性缺陷 #1”。因 `fuzz.ts` 属测试基础设施且不在本单范围，未修改 `fuzz.ts`，改为将 `E0207-N61` / `E0207-N66` 对齐既有 `E0207-N30` 的 `[dependencies] dep = { path = "dep" }` 布局，并将同包 `case.dep` 跨模块检验锁入 `flow_summary_tests` `T52`；建议后续另单补齐 `fuzz.ts` 对多 `.jn` 同包目录种子的过滤或内存包装载。
2. **编排器 Q2 选 A 拍板后路由回实施返工而非直接进验收收尾：** 验收线因范围外既有缺陷 `D248` 挂 `NEED_HUMAN`（Q2），用户拍板选 A（D236 直接按“已验收（根本）”收尾，D248 另开单），但编排器 `decide --choice A` 仍将任务从 `BLOCKED_HUMAN` 路由回实施线 `IMPLEMENTING`（返工轮），多跑一轮实施与完整 `regress`/`preflight`。处理：本轮不改动已通过验收的编译器源码，利用返工轮补齐验收报告 §5 建议的 A6 闭包 `env` 边锁定语料 `E0202-N91`、注明 A2/A3/A5/A8 精度性质并同步台账 `D248` 拍板状态，重跑全量 `regress` 与 `preflight` 后交回验收线写“已验收（根本）”。
