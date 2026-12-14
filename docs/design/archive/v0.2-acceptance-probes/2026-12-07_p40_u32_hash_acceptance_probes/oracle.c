#include <stdio.h>
#include <stdint.h>
#include <string.h>
#define B 0x811c9dc5u
static uint32_t fm(uint32_t h){h^=h>>16;h*=0x85ebca6bu;h^=h>>13;h*=0xc2b2ae35u;h^=h>>16;return h;}
static uint32_t mx(uint32_t s,uint32_t w){return fm(s^(w+0x9e3779b9u+(s<<6)+(s>>2)));}
static uint32_t sh(const char*p){uint32_t h=B;for(size_t i=0;i<strlen(p);i++){h^=(uint8_t)p[i];h*=0x01000193u;}h=fm(h);return h?h:1u;}
static uint32_t hu32(uint32_t v){return fm(v^B);}
static uint32_t hi32(int32_t s){uint32_t h=fm(((uint32_t)s)^B);return s>=0?h:fm(h^0x9e3779b8u);}
static uint32_t h64(uint64_t b){uint32_t lo=(uint32_t)b,hi=(uint32_t)(b>>32);uint32_t h=fm(lo^B);return hi==0?h:fm(h^(hi+0x9e3779b9u));}
int main(){
 const char* ss[]={"","a","q","xa","xq","jenny","h\xc3\xa9llo","\xe6\x97\xa5\xe6\x9c\xac"};
 for(int i=0;i<8;i++)printf("str[%d] 0x%08x\n",i,sh(ss[i]));
 printf("u32 0 0x%08x\n",hu32(0)); printf("u32 0xffffffff 0x%08x\n",hu32(0xffffffffu)); printf("u32 0x80000000 0x%08x\n",hu32(0x80000000u));
 printf("i32 -1 0x%08x\n",hi32(-1)); printf("i32 MIN 0x%08x\n",hi32(INT32_MIN)); printf("i32 MAX 0x%08x\n",hi32(INT32_MAX)); printf("i32 1 0x%08x\n",hi32(1));
 printf("i64 -1 0x%08x\n",h64((uint64_t)-1LL)); printf("i64 MIN32 0x%08x\n",h64((uint64_t)(int64_t)INT32_MIN));
 printf("i64 1<<40 0x%08x\n",h64(1ULL<<40)); printf("i64 2<<40 0x%08x\n",h64(2ULL<<40)); printf("i64 -(1<<40) 0x%08x\n",h64((uint64_t)-(1LL<<40)));
 printf("u64 max 0x%08x\n",h64(UINT64_MAX)); printf("i64 MIN 0x%08x\n",h64((uint64_t)INT64_MIN)); printf("u64 0x100000000 0x%08x\n",h64(0x100000000ULL));
 printf("bool t 0x%08x f 0x%08x\n",hu32(1),hu32(0)); printf("char A 0x%08x zhong 0x%08x\n",hu32('A'),hu32(0x4e2d));
 printf("struct P{9,true} 0x%08x\n",mx(mx(B,hi32(9)),hu32(1)));
 printf("tuple (7,true) 0x%08x\n",mx(mx(mx(B,2),hi32(7)),hu32(1)));
 printf("arr [1,2,3]i32 0x%08x\n",mx(mx(mx(mx(B,3),hi32(1)),hi32(2)),hi32(3)));
 printf("enum B(5i64) tag1 0x%08x\n",mx(mx(B,1),h64(5)));
 printf("enum A tag0 0x%08x\n",mx(B,0));
 printf("Ordering.Greater 0x%08x\n",mx(B,2));
 printf("Range 0..5 isize 0x%08x\n",mx(mx(B,h64(0)),h64(5)));
 printf("empty struct 0x%08x\n",B);
 printf("struct S{s:'jenny'} 0x%08x\n",mx(B,sh("jenny")));
 printf("[]str {a,q} 0x%08x\n",mx(mx(mx(B,2),sh("a")),sh("q")));
 printf("nested ?: some(5i32) 0x%08x\n",hi32(5));
 printf("struct W{k:i32? null} 0x%08x\n",mx(B,0xffffffffu));
 printf("i8 -128 0x%08x  u8 255 0x%08x  i16 -32768 0x%08x u16 65535 0x%08x\n",hi32(-128),hu32(255),hi32(-32768),hu32(65535));
 return 0;}
/* 多模块探针期望值（M02/M03/M04/M05）由同一公式算出：
 *   Plain{x:9,s:"jenny"} = mx(mx(B,h64(9)),sh("jenny"))            = 0x456cdb22
 *   Outer{k:Key(1)->0x5a5a5a5b, p:Plain}  = mx(mx(B,0x5a5a5a5b),Plain) = 0x2cd2a1f9
 *   b.Key{id:1}（自动合成）              = mx(B,hu32(1))               = 0x7daa455c
 *   paired K{id:-1}: h64(-1) * 2654435761 mod 2^32                     = 0x5c157a50
 */
