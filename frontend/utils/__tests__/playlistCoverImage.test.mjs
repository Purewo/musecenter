import assert from 'node:assert/strict';import fs from 'node:fs';import {createServer} from 'vite';import {Server} from 'node:net';
const listen=Server.prototype.listen;Server.prototype.listen=()=>{throw Error('no listener')};
const loader=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,entries:[]}});
const checks=[];const check=(name,fn)=>{fn();checks.push({name,status:'passed'})};
try{
 const {observeCoverImage}=await loader.ssrLoadModule('/components/common/coverImageLoad.ts');
 const setup=(complete=false,width=0,height=width)=>{const image=new EventTarget();Object.assign(image,{complete,naturalWidth:width,naturalHeight:height});let serial=0;const timers=new Map(),states=[];const clock={set:fn=>{timers.set(++serial,fn);return serial},clear:id=>timers.delete(id)};const dispose=observeCoverImage(image,status=>states.push(status),clock);return{image,timers,states,dispose,load(){image.naturalWidth=100;image.naturalHeight=100;image.dispatchEvent(new Event('load'))},error(){image.dispatchEvent(new Event('error'))},timeout(){for(const fn of [...timers.values()])fn()}}};
 check('success_clears_deadline_and_does_not_reset_on_repeated_load',()=>{const s=setup();s.load();s.load();assert.deepEqual(s.states,['ready']);assert.equal(s.timers.size,0);s.dispose()});
 check('cached_complete_has_no_load_event_and_still_becomes_ready',()=>{const s=setup(true,256);assert.deepEqual(s.states,['ready']);assert.equal(s.timers.size,0);s.dispose()});
 check('404_and_corrupt_complete_are_failure_not_infinite_loading',()=>{const a=setup();a.error();assert.deepEqual(a.states,['failed']);const b=setup(true);assert.deepEqual(b.states,['failed']);assert.equal(b.timers.size,0);a.dispose();b.dispose()});
 check('timeout_ignores_late_load_and_error',()=>{const s=setup();s.timeout();s.load();s.error();assert.deepEqual(s.states,['failed']);assert.equal(s.timers.size,0);s.dispose()});
 check('explicit_retry_has_new_image_attempt_and_can_succeed',()=>{const a=setup();a.error();a.dispose();const b=setup();assert.notEqual(a.image,b.image);b.load();assert.deepEqual(b.states,['ready']);assert.equal(b.timers.size,0);b.dispose()});
 check('rapid_source_switch_does_not_publish_old_request_or_deadline',()=>{const a=setup();const oldTimeout=[...a.timers.values()][0];a.dispose();const b=setup();b.load();a.load();oldTimeout();assert.deepEqual(a.states,[]);assert.deepEqual(b.states,['ready']);b.dispose()});
 check('unmount_removes_listeners_and_timers_reopen_handles_cached_image',()=>{const a=setup();a.dispose();a.load();a.error();assert.deepEqual(a.states,[]);assert.equal(a.timers.size,0);const b=setup(true,50);assert.deepEqual(b.states,['ready']);b.dispose()});
 const report={passed:checks.length,checks,browser_started:false,listener_started:false,limits:'Actual production event/deadline observer with EventTarget image and deterministic clock doubles; not native network/decode/DOM acceptance'};fs.writeFileSync(process.env.PLAYLIST_IMAGE_REPORT,JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await loader.close();Server.prototype.listen=listen}
