test "H05 isize and usize resolve through the transparent aliases" {
  val a: isize = -7
  val four: isize = 4
  assert(a.div_euclid(four) == -2)
  assert(a.rem_euclid(four) == 1)
  assert(a.midpoint(isize { 4 }) == -2)
  assert(a.clamp(isize { -5 }, isize { 5 }) == -5)
  assert(a.checked_pow(u32 { 3 }) == isize { -343 })
  assert(isize.MAX.checked_pow(u32 { 2 }) == null)
  assert(isize.MIN.midpoint(isize.MAX) == -1)
  assert(isize.MIN.rem_euclid(isize { -1 }) == 0)
  assert(isize.MIN.gcd_signed(isize { 0 }) == null)
  assert(isize.MIN.gcd_signed(isize { 12 }) == isize { 4 })
  assert(!isize.MIN.is_power_of_two())
  assert((isize.MAX / 2 + 1).is_power_of_two())
  assert((isize.MAX / 2 + 1).next_power_of_two() == isize.MAX / 2 + 1)
  assert((isize.MAX / 2 + 2).next_power_of_two() == null)
  assert(isize { 17 }.next_power_of_two() == isize { 32 })

  val u: usize = 48
  assert(u.gcd(usize { 18 }) == usize { 6 })
  assert(u.lcm(usize { 18 }) == usize { 144 })
  assert(usize.MAX.lcm(usize.MAX - 1) == null)
  assert(usize.MAX.ilog2() == usize.BITS.as<isize>() - 1)
  assert(!u.is_power_of_two())
  assert(u.next_power_of_two() == usize { 64 })
  assert(usize.MAX.next_power_of_two() == null)
  assert(usize.MAX.midpoint(usize.MAX - 2) == usize.MAX - 1)
  assert(u.clamp(usize { 50 }, usize { 60 }) == usize { 50 })
  assert(usize { 3 }.checked_pow(u32 { 5 }) == usize { 243 })

  val xs: [3]i64 = [10, 20, 30]
  assert(xs.len().midpoint(isize { 8 }) == 5)
  assert(xs.len().is_power_of_two() == false)
}

fn same64(x: f64, y: f64) -> bool {
  return (x.is_nan() && y.is_nan()) || x.to_bits() == y.to_bits()
}

test "H06a FloatMathExt f64 exact and special values" {
  val z: f64 = 0.0
  val nz: f64 = -0.0
  assert(f64.MIN.lerp(f64.MAX, 0.5) == 0.0)
  assert((2.0).lerp(10.0, 0.25) == 4.0)
  assert((10.0).lerp(2.0, 0.25) == 8.0)
  assert((2.0).lerp(10.0, 1.0) == 10.0)
  assert(f64.MAX.midpoint(f64.MAX) == f64.MAX)
  assert((1.0).midpoint(4.0) == 2.5)
  assert(nz.signum() == -1.0 && z.signum() == 1.0 && f64.NAN.signum().is_nan())
  assert((180.0).to_radians().approx_eq(3.141592653589793, 1e-15))
  assert((1.0).to_degrees().approx_eq(57.29577951308232, 1e-13))
  assert((1.0).approx_eq(1.5, 0.5) && !(1.0).approx_eq(1.5, 0.25))
  assert(!f64.NAN.approx_eq(f64.NAN, 1.0) && f64.INFINITY.approx_eq(f64.INFINITY, 0.0))
  assert((1.0).expm1().approx_eq(1.718281828459045, 1e-15))
  assert((1.0).ln_1p().approx_eq(0.6931471805599453, 1e-15))
  assert(f64.NEG_INFINITY.expm1() == -1.0 && (-1.0).ln_1p() == f64.NEG_INFINITY)
  assert(nz.expm1().is_sign_negative() && nz.ln_1p().is_sign_negative())
  assert((1e-12).expm1() > 1e-12 && (1e-12).ln_1p() < 1e-12)
}

test "H06b FloatMathExt f32 exact and special values" {
  val one: f32 = 1.0
  val nz: f32 = -0.0
  assert(f32.MIN.lerp(f32.MAX, f32 { 0.5 }) == f32 { 0.0 })
  assert(f32 { 2.0 }.lerp(f32 { 10.0 }, f32 { 0.25 }) == f32 { 4.0 })
  assert(f32.MAX.midpoint(f32.MAX) == f32.MAX)
  assert(one.midpoint(f32 { 4.0 }) == f32 { 2.5 })
  assert(nz.signum() == f32 { -1.0 } && f32.NAN.signum().is_nan())
  assert(f32 { 180.0 }.to_radians().approx_eq(f32 { 3.1415927 }, f32 { 5e-7 }))
  assert(one.to_degrees().approx_eq(f32 { 57.29578 }, f32 { 1e-5 }))
  assert(one.approx_eq(f32 { 1.5 }, f32 { 0.5 }) && !one.approx_eq(f32 { 1.5 }, f32 { 0.25 }))
  assert(one.expm1().approx_eq(f32 { 1.7182818 }, f32 { 3e-7 }))
  assert(one.ln_1p().approx_eq(f32 { 0.6931472 }, f32 { 2e-7 }))
  assert(f32.NEG_INFINITY.expm1() == f32 { -1.0 } && (f32 { -1.0 }).ln_1p() == f32.NEG_INFINITY)
  assert(nz.expm1().is_sign_negative() && nz.ln_1p().is_sign_negative())
}

// The f32 half of this comparison lives in f32_dispatch.jn: `jrt` runs every f32 extension-trait call
// through the f64 impl (ledger entry in the acceptance report), so f32 last-bit rounding differs there.
test "H06c FloatMathExt f64 is bit-identical to the matching free function" {
  val v: [9]f64 = [f64.MIN, -3.5, -0.75, -0.0, 1.0e-310, 0.1, 7.25, f64.INFINITY, f64.NAN]
  val t: f64 = 0.3
  var i: isize = 0
  while i < 9 {
    val x: f64 = v[i]
    assert(same64(x.to_radians(), to_radians(x)))
    assert(same64(x.to_degrees(), to_degrees(x)))
    assert(same64(x.signum(), signum(x)))
    assert(same64(x.expm1(), expm1(x)))
    assert(same64(x.ln_1p(), ln_1p(x)))
    var j: isize = 0
    while j < 9 {
      val y: f64 = v[j]
      assert(same64(x.midpoint(y), midpoint_float(x, y)))
      assert(same64(x.lerp(y, t), lerp(x, y, t)))
      assert(x.approx_eq(y, t) == approx_eq(x, y, t))
      j += 1
    }
    i += 1
  }
}

test "H07 built-in scalar methods keep resolving next to the extension traits" {
  val x: f64 = -2.25
  assert(x.abs() == 2.25 && x.abs().sqrt() == 1.5)
  assert(x.clamp(-1.0, 1.0) == -1.0 && (5.0).clamp(0.0, 2.0) == 2.0)
  assert((0.0).sin() == 0.0 && (0.0).exp().midpoint(3.0) == 2.0)
  assert(x.copysign(1.0).lerp(4.25, 0.5) == 3.25)
  val y: f32 = -2.25
  assert(y.clamp(f32 { -1.0 }, f32 { 1.0 }) == f32 { -1.0 } && y.abs().sqrt() == f32 { 1.5 })
  val n: i64 = -12
  assert(n.unsigned_abs().gcd(u64 { 18 }) == u64 { 6 })
  assert(n.checked_mul(2) == i64 { -24 } && n.wrapping_add(13).is_power_of_two())
  assert(u32 { 40 }.leading_zeros() == 26 && u32 { 40 }.ilog2() == 5)
}

struct Pair {
  lo: i64
  hi: i64
}

fn bump(mut c: Pair) -> i64 {
  c.lo += 1
  return c.lo
}

test "H08 constant receivers, chains, field aliasing and single evaluation" {
  assert(PI.to_degrees().approx_eq(180.0, 1e-13))
  assert(FRAC_PI_2_F32.to_degrees().approx_eq(f32 { 90.0 }, f32 { 1e-4 }))
  assert(TAU.midpoint(0.0).to_bits() == PI.to_bits())
  assert(i32.MAX.midpoint(i32.MIN) == i32 { -1 })
  assert((i64 { -50 }).div_euclid(7).rem_euclid(5).midpoint(10).clamp(0, 5) == 5)
  assert(((u64 { 48 }).lcm(36) ?? u64 { 0 }).gcd(u64 { 64 }).ilog2() == 4)

  var p: Pair = Pair { lo: -9, hi: 4 }
  p.lo = p.lo.midpoint(p.hi)
  assert(p.lo == -3 && p.hi == 4)
  p.hi = p.hi.clamp(p.lo, p.lo)
  assert(p.hi == -3)

  var c: Pair = Pair { lo: 0, hi: 0 }
  assert(bump(mut c).midpoint(bump(mut c) + 6) == 4)
  assert(c.lo == 2)
  assert(bump(mut c).clamp(bump(mut c), 100) == 4)
  assert(c.lo == 4)
}

fn mid_all<T: Int + IntMathExt>(a: T, b: T, c: T) -> T {
  return a.midpoint(b).midpoint(c)
}

fn rem_via<T: SignedMathExt>(a: T, b: T) -> T {
  return a.rem_euclid(b)
}

fn gcd_via<T: UnsignedMathExt>(a: T, b: T) -> T {
  return a.gcd(b)
}

fn lerp_via<T: FloatMathExt>(a: T, b: T, t: T) -> T {
  return a.lerp(b, t)
}

test "H09 generic dispatch through the extension-trait bounds" {
  assert(mid_all(i8 { -128 }, i8 { 127 }, i8 { 9 }) == i8 { 4 })
  assert(mid_all(u64.MAX, u64.MAX, u64.MAX) == u64.MAX)
  assert(rem_via(i16 { -7 }, i16 { 4 }) == i16 { 1 })
  assert(rem_via(isize { -7 }, isize { -4 }) == 1)
  assert(gcd_via(u32 { 48 }, u32 { 18 }) == u32 { 6 })
  assert(gcd_via(usize { 48 }, usize { 18 }) == usize { 6 })
  assert(lerp_via(f32 { 0.0 }, f32 { 8.0 }, f32 { 0.5 }) == f32 { 4.0 })
}
