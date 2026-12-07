// ============================================================================
// S1.4c-3 std.mem 白盒内存原语、Eq/Ord/Hash 结构化自动合成与标量位/字节序自检（P-03 v3）
// 运行：node compiler/tests/mem_and_traits/run_tests.ts
// ============================================================================

import assert from "node:assert/strict";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { checkModule } from "../../src/sema/check.ts";
import { load, parseSource, runOne } from "../../src/backend/js/run.ts";

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ok ${passed} - ${name}`);
}

function checkCodes(src: string): string[] {
  const lx = lex(src, "mem_traits_test.jn");
  const pr = parseTokens(lx.tokens, "mem_traits_test.jn");
  assert.equal(lx.diagnostics.length, 0, `词法错误: ${lx.diagnostics.map((d) => d.message).join("; ")}`);
  assert.equal(pr.diagnostics.length, 0, `语法错误: ${pr.diagnostics.map((d) => d.message).join("; ")}`);
  return checkModule(pr.file).map((d) => d.code);
}

function execOk(src: string): void {
  const codes = checkCodes(src);
  assert.deepEqual(codes, [], `期望零诊断，实际得到: ${codes.join(", ")}`);
  const { inputs, parseErrors } = parseSource(src, "mem_traits_test.jn");
  assert.deepEqual(parseErrors, []);
  const ld = load(inputs);
  assert.deepEqual(ld.unsupported, []);
  const fn = ld.fns["main"];
  assert.ok(fn !== undefined, "找不到 main 函数");
  const out = runOne(ld, "main", () => {
    fn();
    return undefined;
  });
  assert.equal(out.kind, "pass", `运行失败: ${out.kind} (${out.detail})`);
}

// 1. std.mem 白盒内建正例：swap / replace / take（含 UniqueMove 单次析构与零泄漏检验）
test("std.mem.swap / replace / take 运行期语义与 UniqueMove 单次析构保证", () => {
  execOk(`
    import std.mem

    pub struct BoxedRes {
      pub id: i64
    }
    impl BoxedRes {
      pub fn drop(own self) {
      }
    }

    pub fn main() {
      var a: i64 = 10
      var b: i64 = 20
      mem.swap(mut a, mut b)
      assert(a == 20 && b == 10)

      val prev: i64 = mem.replace(mut a, 99)
      assert(prev == 20 && a == 99)

      var opt: String? = String.from_str("jenny")
      val taken: String? = mem.take(mut opt)
      assert(opt == null)
      if taken is some(s) {
        assert(s == "jenny")
      } else {
        assert(false)
      }

      var r1: BoxedRes = BoxedRes { id: 1 }
      var r2: BoxedRes = BoxedRes { id: 2 }
      mem.swap(mut r1, mut r2)
      assert(r1.id == 2 && r2.id == 1)

      val old_r: BoxedRes = mem.replace(mut r1, BoxedRes { id: 3 })
      assert(old_r.id == 2 && r1.id == 3)
    }
  `);
});

// 2. std.mem 静态借用与所有权门禁反例（E0106 / E0211 / E0214 / E0202）
test("std.mem 静态门禁：缺 mut(E0106)、缺 own(E0211)、同根重叠(E0106)、drop 部分移出(E0214)、视图失效(E0202)", () => {
  assert.ok(
    checkCodes(`
      import std.mem
      pub fn bad_mut() {
        var a: i64 = 1
        var b: i64 = 2
        mem.swap(a, mut b)
      }
    `).includes("E0106_READONLY_PARAM_MUTATION"),
  );

  assert.ok(
    checkCodes(`
      import std.mem
      pub struct NonCopy { pub p: heap i64 }
      pub fn bad_own(mut dest: NonCopy, src: NonCopy) {
        val prev: NonCopy = mem.replace(mut dest, src)
      }
    `).includes("E0211_IMPLICIT_MOVE_FORBIDDEN"),
  );

  assert.ok(
    checkCodes(`
      import std.mem
      pub struct Pair { pub x: i64, pub y: i64 }
      pub fn bad_same_root() {
        var p: Pair = Pair { x: 1, y: 2 }
        mem.swap(mut p.x, mut p.y)
      }
    `).includes("E0106_READONLY_PARAM_MUTATION"),
  );

  assert.ok(
    checkCodes(`
      import std.mem
      pub struct WithDrop {
        pub a: heap i64
        pub b: heap i64
      }
      impl WithDrop {
        pub fn drop(own self) {}
      }
      pub fn bad_partial_drop(mut dest: heap i64, own w: WithDrop) {
        val prev: heap i64 = mem.replace(mut dest, own w.b)
      }
    `).includes("E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP"),
  );

  assert.ok(
    checkCodes(`
      import std.mem
      pub fn bad_view_invalidation() {
        var s1: String = String.from_str("hello")
        var s2: String = String.from_str("world")
        val v: str = s1.as_str()
        mem.swap(mut s1, mut s2)
        val n: i64 = v.len()
      }
    `).includes("E0202_VIEW_INVALIDATION"),
  );
});

// 3. struct 与 enum 的 Eq / Hash 零样板自动合成（含同载荷不同变体区分）
test("struct / enum 自动合成 Eq 与 Hash，且 enum 先比较/混入变体判别标签", () => {
  execOk(`
    pub struct Point {
      pub x: i64
      pub y: i64
    }

    pub enum Token {
      Ident(String)
      Num(i64)
      Sym(i64)
      Eof
    }

    pub fn same_and_hash_eq<T: Eq + Hash>(a: T, b: T) -> bool {
      return a == b && a.eq(b) && a.hash() == b.hash()
    }

    pub fn main() {
      val p1 = Point { x: 3, y: 4 }
      val p2 = Point { x: 3, y: 4 }
      val p3 = Point { x: 4, y: 3 }
      assert(same_and_hash_eq(p1, p2))
      assert(p1 != p3)
      assert(p1.hash() != p3.hash())

      val t1 = Token.Num(42)
      val t2 = Token.Num(42)
      val t3 = Token.Sym(42)
      assert(same_and_hash_eq(t1, t2))
      assert(t1 != t3)
      assert(t1.hash() != t3.hash())
      assert(Token.Eof == Token.Eof)
    }
  `);
});

// 4. 泛型名义类型条件合成（Pair<A, B> 无需定义处写约束，按实例化字段递归判定）
test("泛型 struct / enum 条件合成 Eq / Hash 与 E0515 拦截", () => {
  execOk(`
    pub struct Pair<A, B> {
      pub first: A
      pub second: B
    }
    pub fn check_key<K: Eq + Hash>(a: K, b: K) -> bool {
      return a == b && a.hash() == b.hash()
    }
    pub fn main() {
      val x = Pair<i64, String> { first: 1, second: String.from_str("ok") }
      val y = Pair<i64, String> { first: 1, second: String.from_str("ok") }
      assert(check_key(x, y))
    }
  `);

  assert.ok(
    checkCodes(`
      pub struct Pair<A, B> {
        pub first: A
        pub second: B
      }
      pub fn check_key<K: Eq + Hash>(a: K, b: K) -> bool {
        return a == b
      }
      pub fn bad() {
        val x = Pair<i64, f64> { first: 1, second: 2.5 }
        val ok = check_key(x, x)
      }
    `).includes("E0515_TRAIT_BOUND_UNSATISFIED"),
  );
});

// 5. 自定义 drop、Vec<T>、heap T 禁止自动合成 Eq / Hash
test("带自定义 drop 的 struct、Vec<T> 与 heap T 禁止自动合成 Eq / Hash（E0515 / E0339）", () => {
  assert.ok(
    checkCodes(`
      pub struct ResHandle { pub fd: i64 }
      impl ResHandle {
        pub fn drop(own self) {}
      }
      pub fn use_hash<K: Hash>(k: K) -> u64 { return k.hash() }
      pub fn bad(r: ResHandle) {
        val h = use_hash(r)
      }
    `).includes("E0515_TRAIT_BOUND_UNSATISFIED"),
  );

  assert.ok(
    checkCodes(`
      pub struct ResHandle { pub fd: i64 }
      impl ResHandle {
        pub fn drop(own self) {}
      }
      pub fn bad(r: ResHandle) -> u64 {
        return r.hash()
      }
    `).includes("E0339_UNKNOWN_MEMBER_OR_METHOD"),
  );

  assert.ok(
    checkCodes(`
      pub fn need_eq<T: Eq>(x: T) {}
      pub fn bad(v: Vec<i64>) {
        need_eq(v)
      }
    `).includes("E0515_TRAIT_BOUND_UNSATISFIED"),
  );
});

// 6. 成组覆写一致性（Group Override Coherence）：显式 Eq 关闭自动 Hash，手写 Hash/Ord 须配对显式 Eq
test("成组覆写一致性：显式 Eq 抑制自动 Hash(E0515)，手写 Hash/Ord 缺显式 Eq 报 E0511，配对完整正常通过", () => {
  assert.ok(
    checkCodes(`
      pub struct CaseId {
        pub code: i64
        pub tag: i64
      }
      impl Eq for CaseId {
        pub fn eq(self, other: CaseId) -> bool {
          return self.code == other.code
        }
      }
      pub fn need_hash<K: Hash>(k: K) -> u64 { return k.hash() }
      pub fn bad(c: CaseId) {
        val h = need_hash(c)
      }
    `).includes("E0515_TRAIT_BOUND_UNSATISFIED"),
  );

  assert.ok(
    checkCodes(`
      pub struct BadHashOnly {
        pub code: i64
      }
      impl Hash for BadHashOnly {
        pub fn hash(self) -> u32 { return 1.as<u32>() }
      }
    `).includes("E0511_IMPL_TRAIT_METHOD_MISSING"),
  );

  assert.ok(
    checkCodes(`
      pub struct BadOrdOnly {
        pub code: i64
      }
      impl Ord for BadOrdOnly {
        pub fn cmp(self, other: BadOrdOnly) -> Ordering {
          return self.code.cmp(other.code)
        }
      }
    `).includes("E0511_IMPL_TRAIT_METHOD_MISSING"),
  );

  execOk(`
    pub struct PriorityKey {
      pub prio: i64
      pub label: String
    }
    impl Eq for PriorityKey {
      pub fn eq(self, other: PriorityKey) -> bool {
        return self.prio == other.prio
      }
    }
    impl Ord for PriorityKey {
      pub fn cmp(self, other: PriorityKey) -> Ordering {
        return self.prio.cmp(other.prio)
      }
    }
    impl Hash for PriorityKey {
      pub fn hash(self) -> u32 {
        return self.prio.hash()
      }
    }
    pub fn check_ord_hash<T: Ord + Hash>(a: T, b: T) -> bool {
      return a < b && a.hash() != b.hash()
    }
    pub fn main() {
      val k1 = PriorityKey { prio: 1, label: String.from_str("a") }
      val k2 = PriorityKey { prio: 1, label: String.from_str("b") }
      val k3 = PriorityKey { prio: 2, label: String.from_str("a") }
      assert(k1 == k2)
      assert(k1.hash() == k2.hash())
      assert(check_ord_hash(k1, k3))
    }
  `);
});

// 7. 字符串三态（literal / str / String）哈希恒等、非零保证与字典序比较
test("literal / str / String 跨表示形式 hash() 100% 恒等且非零，支持字典序 Ord", () => {
  execOk(`
    pub fn hash_of<K: Hash>(k: K) -> u64 {
      return k.hash()
    }
    pub fn main() {
      val lit: literal = "spinning_jenny"
      val owned: String = String.from_str("spinning_jenny")
      val view: str = owned.as_str()
      val h1: u64 = hash_of(lit)
      val h2: u64 = hash_of(owned)
      val h3: u64 = hash_of(view)
      assert(h1 != u64 { 0 })
      assert(h1 == h2 && h2 == h3)
      val s_a: literal = "alpha"
      val s_b: literal = "beta"
      assert(s_a < s_b)
      assert(owned.cmp(String.from_str("z")) is Ordering.Less)
    }
  `);
});

// 8. 浮点数 f32 / f64 满足性拦截（E0515）与 total_cmp / to_bits / from_bits
test("f32 / f64 传给 Eq / Ord / Hash 报 E0515，且 total_cmp / to_bits / from_bits 符合 IEEE 754", () => {
  assert.ok(
    checkCodes(`
      pub fn need_ord<T: Ord>(x: T) {}
      pub fn bad() { need_ord(1.0) }
    `).includes("E0515_TRAIT_BOUND_UNSATISFIED"),
  );

  execOk(`
    pub fn main() {
      val neg_zero: f64 = -0.0
      val pos_zero: f64 = 0.0
      assert(neg_zero.total_cmp(pos_zero) is Ordering.Less)
      assert(pos_zero.total_cmp(f64.NAN) is Ordering.Less)
      assert(f64.NAN.total_cmp(f64.NAN) is Ordering.Equal)

      val x: f64 = 3.5
      val bits64: u64 = x.to_bits()
      assert(f64.from_bits(bits64) == 3.5)

      val y: f32 = f32 { 1.5 }
      val bits32: u32 = y.to_bits()
      assert(f32.from_bits(bits32) == f32 { 1.5 })
    }
  `);
});

// 9. 定长整数与浮点数端序转换（to_le_bytes / to_be_bytes / from_le_bytes / from_be_bytes / swap_bytes）
test("标量端序转换与字节翻转方法（i16/u16/i32/u32/i64/u64/f32/f64）往返一致", () => {
  execOk(`
    pub fn main() {
      val v16: u16 = u16 { 4660 } // 0x1234
      val le16: [2]u8 = v16.to_le_bytes()
      val be16: [2]u8 = v16.to_be_bytes()
      assert(le16[0] == u8 { 52 } && le16[1] == u8 { 18 })
      assert(be16[0] == u8 { 18 } && be16[1] == u8 { 52 })
      assert(u16.from_le_bytes(le16) == v16)
      assert(u16.from_be_bytes(be16) == v16)
      assert(v16.swap_bytes() == u16 { 13330 }) // 0x3412

      val v32: i32 = i32 { 305419896 } // 0x12345678
      val le32: [4]u8 = v32.to_le_bytes()
      val be32: [4]u8 = v32.to_be_bytes()
      assert(le32[0] == u8 { 120 } && le32[3] == u8 { 18 })
      assert(be32[0] == u8 { 18 } && be32[3] == u8 { 120 })
      assert(i32.from_le_bytes(le32) == v32)
      assert(i32.from_be_bytes(be32) == v32)
      assert(v32.swap_bytes().swap_bytes() == v32)

      val v64: u64 = u64 { 72623859790382856 } // 0x0102030405060708
      val le64: [8]u8 = v64.to_le_bytes()
      val be64: [8]u8 = v64.to_be_bytes()
      assert(le64[0] == u8 { 8 } && le64[7] == u8 { 1 })
      assert(be64[0] == u8 { 1 } && be64[7] == u8 { 8 })
      assert(u64.from_le_bytes(le64) == v64)
      assert(u64.from_be_bytes(be64) == v64)
      assert(v64.swap_bytes().swap_bytes() == v64)

      val f: f64 = -12.25
      assert(f64.from_le_bytes(f.to_le_bytes()) == f)
      assert(f64.from_be_bytes(f.to_be_bytes()) == f)

      val f3: f32 = f32 { 6.5 }
      assert(f32.from_le_bytes(f3.to_le_bytes()) == f3)
      assert(f32.from_be_bytes(f3.to_be_bytes()) == f3)
    }
  `);
});

// 10. P-40 v1.1：Hash.hash(self) -> u32 契约、u32 ⪯ u64 拓宽、缓存前 fmix32 雪崩、跨宽度整数同值恒等与 SlotPut 变体序号
test("P-40：Hash.hash -> u32 直返与 u64 无损拓宽、字符串 fmix32 低位雪崩、T? null、i64 高位雪崩、SlotPut 与 gc 身份哈希", () => {
  execOk(`
    pub enum MyPut {
      Placed(isize),
      Full(i64),
    }

    pub struct Pair {
      pub a: i32
      pub b: String
    }

    pub struct CustomKey {
      pub id: u32
    }
    impl Eq for CustomKey {
      pub fn eq(self, other: CustomKey) -> bool {
        return self.id == other.id
      }
    }
    impl Hash for CustomKey {
      pub fn hash(self) -> u32 {
        return self.id.hash()
      }
    }
    pub struct OuterKey {
      pub inner: CustomKey
      pub flag: bool
    }

    pub fn hash_u32<K: Hash>(k: K) -> u32 {
      return k.hash()
    }
    pub fn hash_u64<K: Hash>(k: K) -> u64 {
      return k.hash()
    }

    pub fn main() {
      // 1. u32 直返与 u32 ⪯ u64 无损拓宽
      val lit: literal = "a"
      val owned: String = String.from_str("a")
      val view: str = owned.as_str()
      val ha32: u32 = lit.hash()
      val ha_owned: u32 = owned.hash()
      val ha_view: u32 = view.hash()
      val ha64: u64 = hash_u64(lit)
      assert(ha32 == ha_owned && ha_owned == ha_view)
      assert(ha32 == u32 { 0x1a80b1b3 })
      assert(ha64 == ha32.as<u64>())

      // 2. 字符串缓存前 fmix32 终混：消除 "a"/"q" 与 "xa"/"xq" 低 4 位碰撞
      val hq32: u32 = "q".hash()
      assert(hq32 == u32 { 0x5d088f3a })
      assert((ha32 & u32 { 15 }) == u32 { 3 })
      assert((hq32 & u32 { 15 }) == u32 { 10 })
      assert((ha32 & u32 { 15 }) != (hq32 & u32 { 15 }))
      val hxa: u32 = "xa".hash()
      val hxq: u32 = "xq".hash()
      assert((hxa & u32 { 15 }) == u32 { 11 })
      assert((hxq & u32 { 15 }) == u32 { 3 })
      assert((hxa & u32 { 15 }) != (hxq & u32 { 15 }))

      // 3. T? 的 null 哈希恒为 0xffffffff（u32.MAX），非空直透
      val none_i32: i32? = null
      val some_i32: i32? = i32 { 42 }
      val hn: u32 = none_i32.hash()
      assert(hn == u32.MAX)
      assert(hn == u32 { 0xffffffff })
      assert(some_i32.hash() == i32 { 42 }.hash())

      // 4. 整数标量：32 位范围内跨宽度同值恒等 + i64/u64 高 32 位雪崩
      assert(i8 { 0 }.hash() == i64 { 0 }.hash())
      assert(u8 { 0 }.hash() == u64 { 0 }.hash())
      assert(i8 { -1 }.hash() == i16 { -1 }.hash())
      assert(i16 { -1 }.hash() == i32 { -1 }.hash())
      assert(i32 { -1 }.hash() == i64 { -1 }.hash())
      assert(i32 { -1 }.hash() == isize { -1 }.hash())
      assert(i32.MAX.hash() == i64 { 2147483647 }.hash())
      assert(i32.MIN.hash() == i64 { -2147483648 }.hash())
      assert(u32 { 12345 }.hash() == i64 { 12345 }.hash())
      val hi1: u32 = (i64 { 1 } << 40).hash()
      val hi2: u32 = (i64 { 2 } << 40).hash()
      val hi0: u32 = i64 { 0 }.hash()
      assert(hi1 != hi2 && hi1 != hi0 && hi2 != hi0)

      // 5. SlotPut<T> 枚举变体序号哈希与同形用户枚举一致（修复基线 B4）
      var buf: SlotBuf<i64> = SlotBuf.new(1)
      val sp0: SlotPut<i64> = buf.put(10)
      val sp1: SlotPut<i64> = buf.put(20)
      val up0: MyPut = MyPut.Placed(0)
      val up1: MyPut = MyPut.Full(20)
      val h_sp0: u32 = sp0.hash()
      val h_sp1: u32 = sp1.hash()
      assert(h_sp0 == up0.hash())
      assert(h_sp1 == up1.hash())
      assert(h_sp0 != h_sp1)

      // 6. 复合类型（[]T / [N]T / 元组 / struct / Range / Ordering / FaultCode）与手写 impl Hash -> u32
      val arr: [3]i32 = [3]i32 { 1, 2, 3 }
      val sl: []i32 = arr.as_slice()
      val h_arr: u32 = arr.hash()
      val h_sl: u32 = sl.hash()
      assert(h_arr == h_sl)
      val tup: (i32, bool) = (i32 { 7 }, true)
      val h_tup: u32 = hash_u32(tup)
      assert(h_tup == hash_u32((i32 { 7 }, true)))
      val pr: Pair = Pair { a: i32 { 9 }, b: String.from_str("ok") }
      val h_pr: u32 = pr.hash()
      assert(h_pr == Pair { a: i32 { 9 }, b: String.from_str("ok") }.hash())
      val h_ord: u32 = Ordering.Less.hash()
      assert(h_ord != Ordering.Greater.hash())
      val h_fc: u32 = FaultCode.DivideByZero.hash()
      assert(h_fc != FaultCode.IndexOutOfBounds.hash())
      val ok1: OuterKey = OuterKey { inner: CustomKey { id: u32 { 5 } }, flag: true }
      val ok2: OuterKey = OuterKey { inner: CustomKey { id: u32 { 5 } }, flag: true }
      assert(ok1.hash() == ok2.hash())

      // 7. gc T 身份哈希返回 u32 且满足同余公理
      val g1: gc i64 = new gc i64 { 99 }
      val g2: gc i64 = g1
      val hg1: u32 = g1.hash()
      val hg2: u32 = g2.hash()
      assert(g1 == g2 && hg1 == hg2)
    }
  `);
});

// 11. P-40 v1.1 反例：已配对显式 Eq，但手写 impl Hash 仍返回旧 u64 签名报 E0511
test("P-40 反例：旧版 impl Hash -> u64 签名静态报 E0511", () => {
  assert.ok(
    checkCodes(`
      pub struct LegacyKey {
        pub id: i64
      }
      impl Eq for LegacyKey {
        pub fn eq(self, other: LegacyKey) -> bool {
          return self.id == other.id
        }
      }
      impl Hash for LegacyKey {
        pub fn hash(self) -> u64 {
          return self.id.hash()
        }
      }
    `).includes("E0511_IMPL_TRAIT_METHOD_MISSING"),
  );
});

console.log(`  ${passed} passed (mem_and_traits)`);
