pre='struct P { a: i64 }
impl P { @operator("==") pub fn eq(self, other: P) -> bool { return self.a == other.a } }
struct N { v: i64 }
struct HW { w: handle N }
fn g<T: Eq>(x: T, y: T) -> bool { return x == y }'
w() { printf '%s\n%s\n' "$pre" "$3" > $1.jn; echo "$1 $2" >> EXPECT.txt; }
rm -f EXPECT.txt
w bound_p A 'fn t(a: P, b: P) -> bool { return g(a, b) }'
w bound_weak A 'fn t(a: handle N, b: handle N) -> bool { return g(a, b) }'
w struct_weak_eq A 'fn t(a: HW, b: HW) -> bool { return a == b }'
w scalar_p A 'fn t(a: P, b: P) -> bool { return a == b }'
w nullable_p A 'fn t(a: P?, b: P?) -> bool { return a == b }'
w nullable_weak A 'fn t(a: handle? N, b: handle? N) -> bool { return a == b }'
w vec_lt R 'fn t(a: Vec<i64>, b: Vec<i64>) -> bool { return a < b }'
w string_vec_eq R 'fn t(a: Vec<String>, b: Vec<String>) -> bool { return a == b }'
w slotbuf_eq R 'fn t(a: SlotBuf<i64>, b: SlotBuf<i64>) -> bool { return a == b }'
