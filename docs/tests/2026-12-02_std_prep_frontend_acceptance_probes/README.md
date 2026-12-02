# `T-20261202-std-prep-frontend` 验收留出探针

- **权威来源**：结论与解读以 [验收报告](../2026-12-02_std_prep_frontend_acceptance.md) §3、§4 为准，本页只列文件与跑法。
- **验收对象**：`69f9c491`（待验提交 `728b85bf` 只多一笔 fuzz 种子登记）；基线：merge-base `41148229`。
- **跑法**：在仓库根目录执行 `node compiler/src/jenny.ts check <入口>`；运行类探针加 `run <入口> --fn <函数名>`（`h08.jn` 另加 `--gc-audit=stress`）。多包探针的入口是目录下的 `case.jn`。

| 编号 | 入口 | 维度 | 期望（按规范） | 待验提交实测 | 基线实测 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| H01 | `h01/case.jn` | 成员导入 / 跨包 | `E0339`：`Secret` 的 impl 写在私有导入的 `pkga.hidden` 里，不在 `Foo` 的定义模块或重导出模块（surface/02 §4.3 规则 ③） | **0 诊断（漏报）** | 0 诊断 |
| H01b | `h01b/case.jn` | 本地 / 跨包对照 | `E0339`：同一私有 impl 写给内建 `str` | `E0339` ✅ | 0 诊断 |
| H01p | `h01p/case.jn` | 规则 ③ 正例 | 接受；impl 在 `Foo` 的定义模块 `pkga.types`，`run --fn good` 通过 | 接受，run pass ✅ | — |
| H02 | `h02/case.jn` | 同名异源 | 两个包各自给 `i64` 实现不同 Trait 的同名方法 `tag`；运行应各调各的 | check 0 诊断；run `CONTRACT_VIOLATION`（**D350**，基线既有） | 相同 |
| H02b | `h02b/case.jn` | 同名异源 | 同 H02，去掉依赖包契约 | run 报 `pkga/mod.jn:5:3` ensures 不成立（**D350**） | 相同 |
| H02c | `h02c.jn` | 单包对照 | 单包同形写法报 `E0317` | `E0317` ✅ | — |
| H03a | `h03a/case.jn` | 成员导入 | `import pkga.{PubTrait}` 后 `s.pub_tag()` 接受，run 通过 | ✅ | 接受 |
| H03b | `h03b/case.jn` | 成员导入 | 同上导入下调 `s.priv_tag()` 报 `E0339` | `E0339` ✅ | 0 诊断 |
| H03c | `h03c/case.jn` | 模块限定 / 约束满足 | `fn gen<T: pkga.PubTrait>`，`gen(1)` 接受，run 通过 | ✅ | 接受 |
| H03d | `h03d/case.jn` | 模块整体导入 | `import pkga` 后调 `priv_tag` 报 `E0339` | `E0339` ✅ | 0 诊断 |
| H06 | `h06/case.jn` | 配对 `.jni`/`.jn` | 三组固有 impl（无约束 / `Clone` / `.jni` 写 `EH` 别名、`.jn` 写展开 `Eq + Hash`），check、run 通过 | ✅ | 接受 |
| H06m | `h06m/case.jn` | 配对 `.jni`/`.jn` | 同 H06，`.jn` 块顺序打乱 | ✅ | 接受 |
| H06n | `h06n/case.jn` | 配对 `.jni`/`.jn` | 第三块 `.jn` 故意写成 `T: Eq`，报 `E0114` | `E0114` ✅ | `E0114` |
| H07a | `h07a.jn` | 本地 / 嵌套 | `Vec<HashMap<i64,i64>>`，用户 `HashMap` 含 `handle(own)` 字段，`T: Send` 约束报 `E0515` | `E0515` ✅ | 0 诊断 |
| H07b | `h07b.jn` | 本地正例 | 同上但无 `handle(own)` 字段，接受 | ✅ | 接受 |
| H07c / H07e | `h07c.jn` / `h07e.jn` | 同名异源成对 | 用户 `VecDeque` 与改名 `MyDeque` 结论一致，都报 `E0515` | 两者都 `E0515` ✅ | `VecDeque` 0 诊断、`MyDeque` `E0515` |
| H07f | `h07f.jn` | 遮蔽内建名 | 用户重定义 `struct Vec` 含 `handle(own)`：`E0317` + `E0515` | ✅ | 只报 `E0317` |
| H08 | `h08.jn` | GC 运行 | 嵌套 `Vec<HashMap<i64, gc Node>>`，`--gc-audit=stress` 下 run 通过 | pass ✅ | jrt 内部断言崩溃 `whitebox(HashMap) 尚未接入` |
| H09 | `h09_effect_valuepos.test.ts.txt` | 值位 / 成员导入 / 模块限定 | 追加到 `compiler/tests/sema/dropeff_tests.ts` 临时副本末尾运行：函数值位、成员导入裸调、`Instant.now` 作值都推出 `["IO"]`，`Duration.from_secs` 作值为 `[]` | 5 / 5 ✅ | — |
| H10 | `h10/case.jn` | 规则 ④ 正例 | 私有导入模块里的 `impl Clone for Foo`，外部包 `f.clone()` 接受且 run 通过 | ✅（当前也被规则 ③ 的漏判放行，见报告） | — |
| H12 | `h12.jn` | 本地 | `impl Shout for str` 后对字面量 `str` 调方法，run 应通过 | run `illtyped`（**D351**，基线既有） | 相同 |
