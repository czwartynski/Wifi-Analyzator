/* Atrapa środowiska Objective-C: sprawdza kolejność wywołań i typy w src/native/macos.js. */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
typedef struct{const char*k;int64_t n;const char*s;int i;}O;
static O*mk(const char*k,int64_t n,const char*s,int i){O*o=malloc(sizeof*o);o->k=k;o->n=n;o->s=s;o->i=i;return o;}
void*objc_getClass(const char*n){return mk(strdup(n),0,0,0);}
void*sel_registerName(const char*n){return strdup(n);}
static int polls,args,invoked,pools,status=-1;
#define S(x) (!strcmp(s,x))
#define K(x) (!strcmp(o->k,x))
#define P(x) return (int64_t)(intptr_t)(x)
static void die(const char*k,const char*s){fprintf(stderr,"nieznane wywolanie [%s %s]\n",k,s);abort();}
static int64_t go(O*o,const char*s,void*a,int64_t b){
 int hide=getenv("FAKE_NO_LOCATION")!=0;
 if(!o)return 0;
 if(S("alloc")||S("init"))P(o);
 if(S("drain")){pools++;return 0;}
 if(K("CLLocationManager")){if(status<0)status=hide?2:0;if(S("authorizationStatus")){int r=status;return r;}if(S("requestWhenInUseAuthorization")){status=3;return 0;}if(S("startUpdatingLocation")||S("stopUpdatingLocation"))return 0;}
 if(S("sharedWiFiClient")&&K("CWWiFiClient"))P(o);
 if(S("interface"))P(mk("IF",0,0,0));
 if(K("IF")){if(S("powerOn"))return 1;if(S("interfaceName"))P(mk("STR",0,"en0",0));if(S("cachedScanResults"))P(invoked&&!getenv("FAKE_SCAN_ERROR")?mk("SET",0,0,0):0);
  if(S("methodSignatureForSelector:")){if(strcmp(a,"scanForNetworksWithName:includeHidden:error:"))die("sig",a);P(mk("SIG",0,0,0));}
  if(S("bssid"))P(mk("STR",0,"50:c7:bf:0:2:1",0));if(S("ssid"))P(mk("STR",0,"Dom",0));if(S("noiseMeasurement"))return -92;}
 if(K("NSInvocation")){if(S("invocationWithMethodSignature:"))P(o);if(S("setTarget:")||S("setSelector:")||S("retainArguments"))return 0;
  if(S("setArgument:atIndex:")){args|=1<<b;if(b==3&&*(char*)a!=1)die("arg","3");if(b==2&&*(int64_t*)a)die("arg","nil");if(b==4){void**e=*(void***)a;if(!e)die("arg","error");if(getenv("FAKE_SCAN_ERROR"))*e=(void*)0x10;}return 0;}}
 if(K("NSInvocationOperation")){if(S("initWithInvocation:"))P(o);if(S("isFinished"))return ++polls>2;if(S("release"))return 0;}
 if(K("NSOperationQueue")&&S("addOperation:")){if(args!=28)die("args","brak");invoked=1;return 0;}
 if(K("SET")&&S("allObjects"))P(mk("ARR",0,0,0));
 if(K("ARR")){if(S("count"))return 2;if(S("objectAtIndex:"))P(mk("NET",0,0,(int)(intptr_t)a));}
 if(K("NET")){int i=o->i;if(S("supportsSecurity:"))return i&&!a;if(S("ssid"))P(hide||i?0:mk("STR",0,"Dom",0));if(S("bssid"))P(hide?0:mk("STR",0,i?"0:1a:b:c:d:e":"50:c7:bf:0:2:1",0));
  if(S("rssiValue"))return i?-80:-55;if(S("noiseMeasurement"))return i?0:-92;if(S("beaconInterval"))return 100;if(S("wlanChannel"))P(mk("CH",0,0,i));
  if(S("informationElementData"))P(i?0:mk("DATA",0,0,0));}
 if(K("CH")){if(S("channelNumber"))return o->i?6:37;if(S("channelBand"))return o->i?1:3;if(S("channelWidth"))return o->i?1:3;}
 if(K("DATA")&&S("base64EncodedStringWithOptions:"))P(mk("STR",0,"MBQBAAAPrAQBAAAPrAQBAAAPrAgAAA==",0));
 if(K("STR")&&S("UTF8String"))P(o->s);
 die(o->k,s);return 0;}
__asm__(".text\n.globl objc_msgSend\n.type objc_msgSend,@function\nobjc_msgSend:\n push %rbx\n mov %rsi,%rbx\n call pick@PLT\n pop %rbx\n movsd ratev(%rip),%xmm0\n ret\n.data\nratev: .double 866.0\n.text\n");
int64_t pick(O*o,const char*s,void*a,int64_t b){if(s&&S("transmitRate"))return 0;return go(o,s,a,b);}
