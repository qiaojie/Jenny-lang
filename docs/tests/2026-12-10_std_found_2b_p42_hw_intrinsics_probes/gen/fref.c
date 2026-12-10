#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <math.h>
int main(void){
  char kind[8]; unsigned long long a,b,c;
  while (scanf("%7s %llx %llx %llx", kind, &a,&b,&c)==4){
    if (kind[0]=='d'){ double x,y,z; memcpy(&x,&a,8);memcpy(&y,&b,8);memcpy(&z,&c,8);
      double r=fma(x,y,z); double t=nearbyint(x); uint64_t rb,tb; memcpy(&rb,&r,8); memcpy(&tb,&t,8);
      printf("%016llx %016llx\n",(unsigned long long)rb,(unsigned long long)tb);}
    else { uint32_t A=(uint32_t)a,B=(uint32_t)b,C=(uint32_t)c; float x,y,z; memcpy(&x,&A,4);memcpy(&y,&B,4);memcpy(&z,&C,4);
      float r=fmaf(x,y,z); float t=nearbyintf(x); uint32_t rb,tb; memcpy(&rb,&r,4);memcpy(&tb,&t,4);
      printf("%08x %08x\n",rb,tb);}
  }
}
