# S2.8-4 验收留出探针（`T-20261202-s2-8-4-next03-sync-closeout`）

报告：[`2026-12-03_s2_8_4_next03_sync_closeout_acceptance.md`](../2026-12-03_s2_8_4_next03_sync_closeout_acceptance.md)

- `run_probes.sh <仓库副本根>`：在 `/tmp` 副本上依次跑 `H01`–`H09`（向副本 `next/03` 末尾注入各维违例，看 `spec_audit` 无参 / `--json` 两个入口是否以 `[ZERO_DEBT]` 退出 1）、`bypass/` 下的绕检探针（`check` 码 + `run --unchecked` 运行期结果），以及 `W1`–`W4` 撤回变异（每刀只动一处，跑完即还原）。**不要在工作树原位运行。**
- `acc_driver.ts`：只挂 `runS28BypassTests` / `runSpecAuditTests` 两组的小驱动，脚本临时复制到副本 `compiler/` 下运行。
- `bypass/`：
  - `h10_e0208_param.jn`：`E0208` 移出发生在被调函数形参 `g: gc Box` 上（不是本地绑定）；
  - `h11_e0215_method.jn`：`E0215` 视图在被调函数内由形参派生，别名作为另一个形参传入（同一对象传两次）；
  - `h12_e0208_shadow.jn` / `h13_e0208_shadow_renamed.jn`：局部绑定与类型同名（`val Box: gc Box`）对照改名版，结论应一致；
  - `h14_pair/`：`.jni` 声明 `Node` 与 `drop` 签名、`.jn` 给出钩子体的配对 `E0213`；
  - `h18_modq/`：经依赖包模块限定类型 `a.Box` 的 `E0208`；
  - `h16_for_unique_alias.jn` / `h17_for_copy_alias.jn`：`next/03 §8.4` `M-K3-04` 两轨——`UniqueMove` 元素遍历中经别名写容器应报 `RUNTIME_BORROW_VIOLATION`；复制型元素遍历中经别名 `clear()` 应正常通过（每轮重读 `len`）。
