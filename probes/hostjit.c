/* hostjit.c - host-side twin of rulesmith's 1 ms timer measurement (no QNX involved).
 * usage: hostjit [-n ticks] [-u period_us] [-e eventfile]
 * Absolute-deadline clock_nanosleep loop on CLOCK_MONOTONIC. Lateness = wake time - deadline.
 * Counts "late steps" as lateness > 1 period (= the step missed the next tick; rulesmithd's
 * definition) and gaps between consecutive wakeups > 2 periods (p5_timer's definition). */
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <time.h>
#include <unistd.h>
static int cmp(const void*a,const void*b){uint64_t x=*(uint64_t*)a,y=*(uint64_t*)b;return x<y?-1:x>y;}
static uint64_t ns(struct timespec t){return (uint64_t)t.tv_sec*1000000000ull+t.tv_nsec;}
int main(int argc,char**argv){
  long n=60000,u=1000;const char*ev=NULL;int o;
  while((o=getopt(argc,argv,"n:u:e:"))!=-1){if(o=='n')n=atol(optarg);else if(o=='u')u=atol(optarg);else ev=optarg;}
  uint64_t per=u*1000ull; uint64_t*gap=malloc(n*8),*lat=malloc(n*8);
  FILE*f=ev?fopen(ev,"w"):NULL;
  struct timespec t,w,rt; clock_gettime(CLOCK_MONOTONIC,&t); uint64_t dl=ns(t)+per,prev=ns(t);
  long late1=0,gap2=0,i;
  for(i=0;i<n;i++){
    struct timespec d={dl/1000000000ull,dl%1000000000ull};
    clock_nanosleep(CLOCK_MONOTONIC,TIMER_ABSTIME,&d,NULL);
    clock_gettime(CLOCK_MONOTONIC,&w); uint64_t now=ns(w);
    gap[i]=now-prev; lat[i]=now>dl?now-dl:0; prev=now;
    if(lat[i]>per)late1++;
    if(gap[i]>2*per){gap2++; if(f){clock_gettime(CLOCK_REALTIME,&rt);fprintf(f,"%ld.%06ld gap_us=%llu late_us=%llu i=%ld\n",(long)rt.tv_sec,rt.tv_nsec/1000,(unsigned long long)gap[i]/1000,(unsigned long long)lat[i]/1000,i);}}
    dl+=per; if(now>dl){ /* missed ticks: catch up like rulesmithd */ while(dl<=now)dl+=per; }
  }
  uint64_t*s=malloc(n*8),sum=0,mx=0;for(i=0;i<n;i++){s[i]=gap[i];sum+=gap[i];if(gap[i]>mx)mx=gap[i];}
  qsort(s,n,8,cmp);
  printf("hostjit: period_us=%ld ticks=%ld mean_us=%.1f p99_us=%llu p99.9_us=%llu max_us=%llu gaps_over_2ms=%ld late_steps_over_1ms=%ld (%.3f%%)\n",
    u,n,sum/1000.0/n,(unsigned long long)s[n*99/100]/1000,(unsigned long long)s[n*999/1000]/1000,(unsigned long long)mx/1000,gap2,late1,100.0*late1/n);
  return 0;}
