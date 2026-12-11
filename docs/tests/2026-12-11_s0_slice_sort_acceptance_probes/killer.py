#!/usr/bin/env python3
"""McIlroy antiqsort adversary against the exact quicksort path of std.slice.sort (sort.jn @3e036d18).
Mirrors introsort_range / partition_range / move_median_to_front / insertion_sort_range comparison by comparison."""
import sys

class Counter:
    def __init__(self): self.n = 0

def make_sorter(depth_limited):
    def sort_unstable_by(s, cmp, cnt):
        n = len(s)
        if n < 2: return
        depth = 2 * n.bit_length() if depth_limited else 10**9
        introsort_range(s, 0, n, depth, cmp, cnt)
    def c(cmp, cnt, a, b):
        cnt.n += 1
        return cmp(a, b)
    def introsort_range(s, lo, hi, depth, cmp, cnt):
        left, right, budget = lo, hi, depth
        while right - left > 16:
            if budget == 0:
                heapsort_range(s, left, right, cmp, cnt); return
            budget -= 1
            p = partition_range(s, left, right, cmp, cnt)
            if p - left < right - p - 1:
                introsort_range(s, left, p, budget, cmp, cnt); left = p + 1
            else:
                introsort_range(s, p + 1, right, budget, cmp, cnt); right = p
        insertion_sort_range(s, left, right, cmp, cnt)
    def insertion_sort_range(s, lo, hi, cmp, cnt):
        i = lo + 1
        while i < hi:
            j = i
            while j > lo and c(cmp, cnt, s[j-1], s[j]) > 0:
                s[j-1], s[j] = s[j], s[j-1]; j -= 1
            i += 1
    def mm(s, lo, hi, cmp, cnt):
        mid = lo + (hi - lo) // 2; last = hi - 1
        if c(cmp, cnt, s[lo], s[mid]) < 0: s[lo], s[mid] = s[mid], s[lo]
        if c(cmp, cnt, s[last], s[lo]) < 0:
            s[last], s[lo] = s[lo], s[last]
            if c(cmp, cnt, s[lo], s[mid]) < 0: s[lo], s[mid] = s[mid], s[lo]
    def partition_range(s, lo, hi, cmp, cnt):
        mm(s, lo, hi, cmp, cnt)
        i, j = lo + 1, hi - 1
        while True:
            while i <= j and c(cmp, cnt, s[i], s[lo]) < 0: i += 1
            while i <= j and c(cmp, cnt, s[lo], s[j]) < 0: j -= 1
            if i >= j: break
            s[i], s[j] = s[j], s[i]; i += 1; j -= 1
        s[lo], s[j] = s[j], s[lo]
        return j
    def heapsort_range(s, lo, hi, cmp, cnt):
        count = hi - lo; start = count // 2
        while start > 0:
            start -= 1; sift(s, lo, start, count, cmp, cnt)
        last = count - 1
        while last > 0:
            s[lo], s[lo+last] = s[lo+last], s[lo]
            sift(s, lo, 0, last, cmp, cnt); last -= 1
    def sift(s, lo, start, count, cmp, cnt):
        root = start
        while root < count // 2:
            ch = 2 * root + 1
            if ch + 1 < count and c(cmp, cnt, s[lo+ch], s[lo+ch+1]) < 0: ch += 1
            if c(cmp, cnt, s[lo+root], s[lo+ch]) >= 0: return
            s[lo+root], s[lo+ch] = s[lo+ch], s[lo+root]; root = ch
    return sort_unstable_by

def killer(n):
    gas = n
    val = [gas] * n
    st = {"nsolid": 0, "cand": 0}
    def cmp(x, y):
        if val[x] == gas and val[y] == gas:
            if x == st["cand"]:
                val[x] = st["nsolid"]
            else:
                val[y] = st["nsolid"]
            st["nsolid"] += 1
        if val[x] == gas: st["cand"] = x
        elif val[y] == gas: st["cand"] = y
        return (val[x] > val[y]) - (val[x] < val[y])
    ptr = list(range(n))
    make_sorter(False)(ptr, cmp, Counter())
    return val[:]

def plain(a, b): return (a > b) - (a < b)

if __name__ == "__main__":
    for n in [64, 256, 1024, 4096]:
        k = killer(n)
        c1 = Counter(); a = k[:]; make_sorter(False)(a, plain, c1); assert a == sorted(k)
        c2 = Counter(); b = k[:]; make_sorter(True)(b, plain, c2); assert b == sorted(k)
        print(n, "quick-only cmps", c1.n, "introsort cmps", c2.n, "distinct", len(set(k)))
