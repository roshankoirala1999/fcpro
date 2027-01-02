const {chromium}=require(process.cwd()+'/node_modules/playwright');const http=require('http');
(async()=>{const srv=http.createServer((q,r)=>{r.setHeader('content-type','text/html');r.end('x')}).listen(0,'127.0.0.1');await new Promise(r=>srv.once('listening',r));
const M='WebRtcHideLocalIpsWithMdns';
const cf3478='stun:stun.cloudflare.com:3478',cf53='stun:stun.cloudflare.com:53',g='stun:stun.l.google.com:19302';
for(const [n,urls,count,pages] of [['none',[],1,1],['none 2 pages',[],1,2],['none x8',[],8,1],['cf3478',[cf3478],1,1],['cf53',[cf53],1,1],['cf both',[cf3478,cf53],1,1],['google',[g],1,1],['both x8',[cf3478,cf53],8,1]]){
const b=await chromium.launch({args:[`--disable-features=${M}`]});const c=await b.newContext();const A=await c.newPage();const B=pages===2?await c.newPage():A;const url='http://127.0.0.1:'+srv.address().port;await A.goto(url);if(B!==A)await B.goto(url);
await A.exposeFunction('toB',(i,m)=>B.evaluate(([i,m])=>got('b',i,m),[i,m])).catch(()=>{});await (B===A?A:B).exposeFunction('toA',(i,m)=>A.evaluate(([i,m])=>got('a',i,m),[i,m]));
const init=([urls,count])=>{window.pcs=window.pcs||{a:[],b:[]};window.errs=[];window.mk=(s,i)=>{const pc=new RTCPeerConnection(urls.length?{iceServers:[{urls}]}:{});pcs[s][i]=pc;pc.q=[];pc.onicecandidateerror=e=>errs.push(e.errorCode+' '+e.url+' '+e.errorText);pc.onicecandidate=e=>e.candidate&&window[s==='a'?'toB':'toA'](i,{c:e.candidate.toJSON()});return pc};
window.got=async(s,i,m)=>{let pc=pcs[s][i]||mk(s,i);if(m.sdp){await pc.setRemoteDescription(m.sdp);pc.q.forEach(c=>pc.addIceCandidate(c));if(s==='b'){await pc.setLocalDescription();toA(i,{sdp:pc.localDescription.toJSON()})}}else if(pc.remoteDescription)pc.addIceCandidate(m.c);else pc.q.push(m.c)};
window.go=async()=>{for(let i=0;i<count;i++){const pc=mk('a',i);pc.createDataChannel('x');await pc.setLocalDescription();toB(i,{sdp:pc.localDescription.toJSON()})}}};
await A.evaluate(init,[urls,count]);if(B!==A)await B.evaluate(init,[urls,count]);await A.evaluate(()=>go());await new Promise(r=>setTimeout(r,4000));
console.log('PROBE',n,'|',await A.evaluate(()=>pcs.a.map(p=>p.connectionState+'/'+p.iceGatheringState).join(' ')+' '+[...new Set(errs)].join('; ')));await b.close()}
srv.close();process.exit()})()
