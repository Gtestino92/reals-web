import { captureDiagnostics } from './browser-diagnostics.mjs';
import { runReloadCases } from './second-chat-reload-browser-cases.mjs';
import { runHomeCases } from './home-parity-browser-cases.mjs';
// Real Home + useHomeNavigation + SecondChat, driven by two synthetic participants.
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixtureServer, scenario, advance, iso } from './second-chat-synthetic.mjs';
const {server,scenarios,origin}=await fixtureServer();
const directory=await mkdtemp(join(tmpdir(),'reals-second-review-'));
const chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--remote-debugging-port=0',`--user-data-dir=${directory}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
const sockets=[], results=[];let checks=0,port;
const audioBytes=(await readFile(new URL('../src/chat/fixtures/valid-aac-short.m4a',import.meta.url))).toString('base64');
const recorderStub=`window.homeInteractiveSeen=false;addEventListener('DOMContentLoaded',()=>{new MutationObserver(()=>{if([...document.querySelectorAll('.home button')].some(b=>b.textContent==='Buscar chat'&&!b.disabled&&!b.closest('[hidden]')))window.homeInteractiveSeen=true;}).observe(document.documentElement,{subtree:true,childList:true,attributes:true});});window.activeObjectUrls=new Set();const nativeCreate=URL.createObjectURL.bind(URL),nativeRevoke=URL.revokeObjectURL.bind(URL);URL.createObjectURL=blob=>{const url=nativeCreate(blob);activeObjectUrls.add(url);return url;};URL.revokeObjectURL=url=>{activeObjectUrls.delete(url);nativeRevoke(url);};window.activeTracks=0; Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{window.activeTracks++;let live=true;return{getTracks:()=>[{stop:()=>{if(live){live=false;window.activeTracks--;}}}]};}}});window.MediaRecorder=class {static isTypeSupported(){return true;}constructor(){this.mimeType='audio/mp4';this.state='inactive';} start(){this.state='recording';} stop(){this.state='inactive';const bytes=Uint8Array.from(atob('${audioBytes}'),c=>c.charCodeAt(0));this.ondataavailable?.({data:new Blob([bytes],{type:'audio/mp4'})});queueMicrotask(()=>this.onstop?.());}};`;
async function page(group,user,width,ownership=false){
 const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();const ws=new WebSocket(target.webSocketDebuggerUrl);sockets.push(ws);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let id=0,closing=false;const pending=new Map();
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Page.javascriptDialogOpening'){void call('Page.handleJavaScriptDialog',{accept:true}).catch(error=>{if(!closing)throw error;});}if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}});
 const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
 const evaluate=async(expression)=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);return r.result.value;};
 await captureDiagnostics(ws, call, `second-chat-${group}-${user}-${width}`);
 await call('Page.enable');await call('Page.addScriptToEvaluateOnNewDocument',{source:recorderStub+`;if(location.pathname==='/'){const saved=sessionStorage.getItem('second-fixture-session');if(saved)location.replace(saved);}`});await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<500});
 await call('Page.navigate',{url:`http://127.0.0.1:5175/tools/second-chat-fixture.html?user=${user}&backend=${encodeURIComponent(origin+'/'+group)}&ownership=${ownership?'1':'0'}`});
 // Ownership order depends on mounted managers, not Page.navigate acknowledgement.
 // Finish mounting the first participant before creating its competing tab.
 if(ownership && user==='a'){let mounted=false;for(let i=0;i<120;i++){try{mounted=await evaluate("!!window.fixture && !!document.querySelector('.second-chat')");}catch(error){if(!/Execution context was destroyed|Cannot find context/.test(error.message))throw error;}if(mounted)break;await new Promise(r=>setTimeout(r,100));}if(!mounted)throw Error('Ownership fixture did not mount');}
 return {call,evaluate,close:()=>{closing=true;return Promise.race([new Promise(r=>ws.addEventListener('close',r,{once:true})),call('Page.close').catch(error=>{if(!/Not attached to an active page|Target closed/.test(error.message))throw error;})]);}};
}
async function wait(p,expression,{foreground=true,action=false}={}){if(foreground)await p.call('Page.bringToFront');for(let i=0;i<120;i++){try{if(await p.evaluate(expression)){checks++;return;}}catch(error){if(action||!/Execution context was destroyed|Inspected target navigated|Cannot find context|Not attached to an active page/.test(error.message))throw error;}await new Promise(r=>setTimeout(r,100));}throw Error('Timeout '+expression+' '+await p.evaluate('document.body.innerText+JSON.stringify([...document.querySelectorAll(\"audio\")].map(a=>({src:a.src,error:a.error?.code,paused:a.paused})))'));}
async function refresh(p){await p.call('Page.bringToFront');await p.evaluate("document.dispatchEvent(new Event('visibilitychange'))");}
const visible="!b.closest('[hidden]')";
const UNSAFE_JS_CHAR_MAP={'<':'\\u003C','>':'\\u003E','/':'\\u002F','\u2028':'\\u2028','\u2029':'\\u2029'};
const UNSAFE_JS_CHARS=/[<>/\u2028\u2029]/g;
const jsLiteral=(value)=>JSON.stringify(value).replace(UNSAFE_JS_CHARS,(ch)=>UNSAFE_JS_CHAR_MAP[ch]);
async function click(p,text){
 const safeText=jsLiteral(text);
 await wait(p,`(()=>{const button=[...document.querySelectorAll('button')].find(b=>(b.textContent===${safeText}||b.getAttribute('aria-label')===${safeText}||b.querySelector('.home-priority-action')?.textContent===${safeText})&&!b.disabled&&${visible});if(!button)return false;button.click();return true;})()`,{action:true});
}
async function setText(p,selector,text){await p.evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,${JSON.stringify(text)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);}
async function open(p,label='Entrar al segundo chat'){await wait(p,"!!document.querySelector('.second-chat') || !!document.querySelector('.home:not([hidden]) button[aria-label=\"Ver Actividad\"]:not(:disabled)')");if(await p.evaluate("!!document.querySelector('.second-chat')"))return;await click(p,'Ver Actividad');await click(p,label);await wait(p,"!!document.querySelector('.second-chat')");await wait(p,"!document.querySelector('.second-chat').innerText.includes('Cargando el segundo chat')");}
async function send(p,text,delivery=null){
 await wait(p,"!!document.querySelector('#second-draft:not(:disabled)')");
 await setText(p,'#second-draft',text);
 await click(p,'Enviar mensaje');
 await wait(p,`[...document.querySelectorAll('.second-chat .chat-message-row')].some(row=>row.textContent.includes(${jsLiteral(text)}) && row.getAttribute('data-delivery')===${jsLiteral(delivery)})`);
}
async function completion(p){await click(p,'Opciones del chat');await click(p,'Finalizar de común acuerdo');await click(p,'Enviar solicitud');await wait(p,"document.querySelector('.second-chat').innerText.includes('Cierre propuesto')");}
async function safety(p,kind){await click(p,'Opciones del chat');await click(p,kind==='block'?'Bloquear':'Reportar por seguridad');if(kind!=='block'){await wait(p,"!!document.querySelector('dialog textarea')");await setText(p,'dialog textarea','Reporte sintético de prueba');}await click(p,'Confirmar');await wait(p,"!document.querySelector('.second-chat') && !![...document.querySelectorAll('h2')].find(h=>h.textContent==='Inicio'&&!h.closest('[hidden]'))");}
async function reload(p){const id=await p.evaluate('window.fixture.documentId');await p.call('Page.reload');await wait(p,`!!window.fixture && window.fixture.documentId!==${JSON.stringify(id)}`);}
async function history(p,delta){
 const snapshot=await p.call('Page.getNavigationHistory'),target=snapshot.entries[snapshot.currentIndex+delta];
 // A fresh passive redirect has no same-document Home below it. Exercise the
 // application's Back policy without navigating the harness out to about:blank.
 if(!target)return;
 if(!target.url.startsWith('http://127.0.0.1:5175/')){if(delta<0)await p.evaluate("dispatchEvent(new PopStateEvent('popstate',{state:{owner:history.state?.owner,trail:['home']}}))");return;}
 await p.evaluate(`history.go(${delta})`);
 await wait(p,"document.readyState==='complete' && !!window.fixture");
}
async function assert(p,expr){await wait(p,expr);}
async function captureThemes(p, width, name, condition) {
 const directory='artifacts/second-chat-refinements';
 await mkdir(directory,{recursive:true});
 for(const theme of ['light','dark']){
  await p.call('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]});
  await assert(p,condition);
  const screenshot=await p.call('Page.captureScreenshot',{format:'png'});
  await writeFile(join(directory,`${width}-${theme}-${name}.png`),Buffer.from(screenshot.data,'base64'));
 }
}
async function run(name,width,initial,body){const filter=process.argv.find(arg=>arg.startsWith('--case='))?.slice(7);if(filter&&!new RegExp(filter).test(name))return;const key=`${width}-${name}`,s=scenario(initial);scenarios.set(key,s);const a=await page(key,'a',width,!!initial.ownership),b=await page(key,'b',width===390?1280:390,!!initial.ownership);try{await body({a,b,s});results.push({name,width,result:'PASS'});console.log(`${width} ${name}: PASS`);}catch(error){console.log(JSON.stringify({name,width,audioReads:s.audioReads,audioVersion:s.audioVersion}));throw error;}finally{await a.close();await b.close();}}
try{
 for(let i=0;i<60;i++){try{port=(await readFile(join(directory,'DevToolsActivePort'),'utf8')).split('\n')[0].trim();break;}catch{}await new Promise(r=>setTimeout(r,100));}
 for(const width of [390,1280]){
  await runHomeCases(width,{run,click,assert,refresh,history,reload,pageTime:async(p,time)=>p.evaluate(`window.fixture.setTime(${time})`)});
  if(process.argv.includes('--home-only'))continue;
  await runReloadCases(width,{run,open,click,assert,refresh,history,reload});
  const activeHistory={me:'a',...Promise.withResolvers()};
  const audioMessage={id:'1',chatSessionId:'c',senderId:'b',clientMessageId:null,messageType:'AUDIO',content:null,sentAt:iso(Date.now()),replyTo:null,reactionType:null,audio:{durationMillis:1000,sizeBytes:2000,contentType:'audio/mp4'}};
  await run('refinements-active',width,{audioVersion:2,writableAudio:true,historyGate:activeHistory,messages:[audioMessage]},async({a,b,s})=>{
   try{
    await assert(a,"!!document.querySelector('.second-chat-loading') && !document.querySelector('#second-draft')");
    await captureThemes(a,width,'loading',"document.querySelectorAll('.second-chat-loading [role=status]').length===1 && !document.querySelector('.second-chat-loading button')");
    if(s.historyGate)throw Error('Expected a pending history request');
   }finally{activeHistory.resolve();}
   await assert(a,"!!document.querySelector('#second-draft') && !document.querySelector('.second-chat-loading')");
   await setText(a,'#second-draft','Un borrador\ncon dos líneas');
   await captureThemes(a,width,'composer',`(()=>{
    const send=document.querySelector('button[aria-label="Enviar mensaje"]'), mic=document.querySelector('[aria-label="Grabar audio"]'), draft=document.querySelector('#second-draft');
    return [send,mic].every(button=>button?.getBoundingClientRect().width===44 && button.getBoundingClientRect().bottom===draft.getBoundingClientRect().bottom)
      && !!send.querySelector('svg') && draft.offsetHeight>44
      && document.querySelector('.second-chat-heading .chat-phase')?.textContent==='SEGUNDO CHAT';
   })()`);
   await click(a,'Opciones del chat');
   await click(a,'Reportar por seguridad');
   await assert(a,"!!document.querySelector('dialog[open]')");
   await captureThemes(a,width,'dialog',`(()=>{
    const dialog=document.querySelector('dialog[open]'), fields=dialog.querySelectorAll('label'), actions=dialog.querySelector('.chat-confirm-actions');
    return dialog.getBoundingClientRect().width<=innerWidth-30 && [...fields].slice(1).every((field,i)=>field.getBoundingClientRect().top-fields[i].getBoundingClientRect().bottom>=16)
      && actions.getBoundingClientRect().top-fields[2].getBoundingClientRect().bottom>=16
      && parseFloat(getComputedStyle(actions).gap)>=12 && [...actions.children].every(button=>button.offsetHeight>=44)
      && !document.body.innerText.includes('Procesando');
   })()`);
   await click(a,'Volver');
   await click(a,'Opciones del chat');
   await click(a,'Finalizar de común acuerdo');
   await captureThemes(a,width,'resolution',`(()=>{
    const dialog=document.querySelector('dialog[open]'), actions=dialog?.querySelector('.chat-confirm-actions');
    return !!actions && parseFloat(getComputedStyle(actions).gap)>=12 && [...actions.children].every(button=>button.offsetHeight>=44);
   })()`);
   await click(a,'Cancelar');
   await click(a,'Reproducir audio');
   await assert(a,`document.querySelector('.chat-playback').dataset.phase==='ended' && (()=>{const [elapsed,total]=document.querySelector('.chat-playback output').textContent.split(' / ');return elapsed===total&&total!=='0:00';})()`);
   await open(b);
   await assert(b,'document.visibilityState==="visible"');
   await wait(a,"document.visibilityState==='hidden' && !document.querySelector('.chat-playback audio')",{foreground:false});
   await assert(a,"document.querySelector('.chat-playback').dataset.phase==='ended' && !document.querySelector('.chat-playback audio')");
   await click(a,'Reproducir audio de nuevo');
   await assert(a,"document.querySelector('.chat-playback').dataset.phase==='playing' && document.querySelector('audio').currentTime<document.querySelector('audio').duration");
   await assert(a,"document.querySelector('#second-draft').value.startsWith('Un borrador') && !document.querySelector('.second-chat-loading')");
  });
  await run('refinements-retained',width,{status:'FINISHED',endedReason:'SECOND_CHAT_MUTUAL_COMPLETION'},async({a,s})=>{
   const gate={me:'a',...Promise.withResolvers()};
   s.historyGate=gate;
   s.messages.push({id:'1',chatSessionId:'c',senderId:'b',clientMessageId:null,messageType:'TEXT',content:'Mensaje conservado',sentAt:iso(s.now),replyTo:null,reactionType:null,audio:null});
   try{
    await click(a,'Ver Actividad');
    await click(a,'Ver segundo chat');
    await assert(a,"!!document.querySelector('.second-chat-loading') && !document.querySelector('.chat-history')");
   }finally{gate.resolve();}
   await captureThemes(a,width,'retained',`(()=>{
    const list=document.querySelector('.chat-timeline-retained');
    if(!list)return false;
    const style=getComputedStyle(list);
    return style.borderTopWidth==='1px' && style.borderTopColor!=='rgba(0, 0, 0, 0)' && style.backgroundColor!=='rgba(0, 0, 0, 0)'
      && list.textContent.includes('Mensaje conservado') && document.body.innerText.includes('Podés leerlo hasta')
      && !document.querySelector('#second-draft,.chat-heart');
   })()`);
  });
  await run('available-and-scheduled',width,{joined:new Set(),status:'AVAILABLE'},async({a,b,s})=>{
   await open(a);await open(b);await assert(a,"!document.querySelector('.second-chat').innerText.match(/ya no está activo|no está disponible para lectura/)");
   await wait(a,"!!document.querySelector('#second-draft')");await wait(b,"!!document.querySelector('#second-draft')");await send(a,'Mensaje de contrato');await refresh(b);await assert(b,"document.querySelector('.second-chat').innerText.includes('Mensaje de contrato')");await refresh(a);await assert(a,"!document.querySelector('.second-chat [role=alert]')");await assert(b,"!document.querySelector('.second-chat [role=alert]')");if(s.writes.filter(w=>w.path.endsWith('/join')).length!==2)throw Error('Explicit entries must JOIN once each');checks++;

  });
  await run('confirmed-join-read-failure-recovery',width,{joined:new Set(),status:'AVAILABLE',failChatReadFor:'a'},async({a,b,s})=>{
   await open(a);await assert(a,"document.querySelector('.second-chat [role=alert]')?.innerText.includes('No pudimos actualizar el chat. Revisá tu conexión y usá Reintentar.')");
   if(s.writes.filter(w=>w.path.endsWith('/join')).length!==1)throw Error('Unexpected entry count');
   // Keep the outage in place through foreground revalidation until recovery is exercised.
   s.failChatReadFor=null;
   await click(a,'Reintentar');await wait(a,"!!document.querySelector('#second-draft:not(:disabled)')");await open(b);await refresh(a);
   await assert(a,"!document.querySelector('.second-chat [role=alert]')");await assert(b,"!document.querySelector('.second-chat [role=alert]')");
   if(s.writes.filter(w=>w.path.endsWith('/join')).length!==2)throw Error('Recovery replayed successful JOIN');checks++;
  });
  await run('no-show-concurrent-join',width,{joined:new Set(['a'])},async({a,b,s})=>{
   await click(b,'Ver Actividad');
   await open(a);
   const gate={path:'/connections/connection/second-chat/no-show-claims',...Promise.withResolvers()};
   s.gate=gate;
   try{
    await click(a,'Bruno no se presentó');
    for(let i=0;i<120&&!gate.started;i++)await new Promise(r=>setTimeout(r,100));
    if(!gate.started)throw Error('Claim did not reach the fixture before the competing JOIN');
    await click(b,'Entrar al segundo chat');
    await wait(b,"!!document.querySelector('#second-draft:not(:disabled)')");
   }finally{gate.resolve();}
   await refresh(a);await assert(a,"!!document.querySelector('#second-draft') && !document.querySelector('.second-chat').innerText.includes('Reclamo por ausencia pendiente') && !document.querySelector('.second-chat').innerText.includes('Esperando a')");
   if(s.claim||s.status!=='ACTIVE'||s.joined.size!==2)throw Error('Join/claim race');checks++;
  });
  await run('no-show-countdown-hard-cutoff',width,{joined:new Set(['a'])},async({a,b,s})=>{
   s.now=s.scheduled+15*60000-10000;await open(a);await click(a,'Bruno no se presentó');await assert(a,"document.querySelector('.second-chat').innerText.includes('Quedan')");advance(s,10000);await refresh(a);await assert(a,"document.querySelector('.second-chat').innerText.includes('Podés leerlo hasta') && !document.querySelector('#second-draft')");await open(b,'Ver segundo chat');await assert(b,"!document.querySelector('#second-draft')");await history(a,-1);await assert(a,"!document.querySelector('.second-chat')");await history(a,1);await assert(a,"!document.querySelector('.second-chat')");
  });
  await run('inactivity-response-timeout',width,{},async({a,b,s})=>{
   await open(a);await open(b);await send(a,'Mensaje pendiente de respuesta');await refresh(a);await click(a,'Bruno no respondió');await click(a,'Enviar reclamo');await refresh(b);await assert(b,"document.querySelector('.second-chat').innerText.includes('Respondé para mantener el chat')");await send(b,'Respuesta que cancela');await refresh(a);await assert(a,"!document.querySelector('.second-chat').innerText.includes('Reclamo por falta de respuesta')");await send(a,'Otra respuesta');await click(a,'Bruno no respondió');await click(a,'Enviar reclamo');await assert(a,"document.querySelector('.second-chat').innerText.includes('Reclamo por falta de respuesta')");advance(s,60000);await refresh(a);await assert(a,"document.querySelector('.second-chat').innerText.includes('terminó por falta de respuesta') && !document.querySelector('#second-draft')");
  });
  await run('completion-timeout-cooldown-message',width,{},async({a,b,s})=>{
   await open(a);await open(b);await completion(a);advance(s,60000);await refresh(a);await assert(a,"!!document.querySelector('#second-draft') && !document.querySelector('.second-chat').innerText.includes('Cierre propuesto')");await click(a,'Opciones del chat');await assert(a,"!!document.querySelector('.second-chat [role=menu]') && ![...document.querySelectorAll('.second-chat [role=menuitem]')].some(item=>item.textContent==='Finalizar de común acuerdo')");await click(a,'Opciones del chat');advance(s,60000);await refresh(a);await completion(a);await send(b,'Mensaje que cancela cierre');await refresh(a);await assert(a,"!document.querySelector('.second-chat').innerText.includes('Cierre propuesto') && !!document.querySelector('#second-draft')");advance(s,60000);await refresh(a);await completion(a);await refresh(b);await click(b,'Finalizar el chat');await refresh(a);await assert(a,"!document.querySelector('.second-chat') && document.body.innerText.includes('Finalizaron el chat de común acuerdo.')");await history(a,-1);await assert(a,"!document.querySelector('.second-chat')");await history(a,1);await assert(a,"!document.querySelector('.second-chat')");
  });
  await run('safety-after-uncertain-message',width,{failSend:true},async({a,b,s})=>{
   await open(a);await open(b);await send(a,'Envío sin confirmar','uncertain');await assert(a,"document.querySelector('.second-chat').innerText.includes('Sin confirmar')");await safety(a,'report');if(s.writes.filter(w=>w.path==='/chats/c/messages').length!==1)throw Error('Safety replayed message');checks++;await refresh(b);await wait(b,"!document.querySelector('#second-draft')");
  });
  await run('block-home-with-inaccessible-chat',width,{},async({a,b})=>{await open(a);await open(b);await safety(a,'block');await history(a,-1);await history(a,1);await assert(a,"!document.querySelector('.second-chat')");});
  await run('active-back-cutoff-forward',width,{joined:new Set(['a'])},async({a,b,s})=>{
   await open(a);const length=await a.evaluate('history.length');await a.evaluate("dispatchEvent(new PopStateEvent('popstate',{state:{owner:history.state.owner,trail:['home']}}))");await assert(a,"!!document.querySelector('.second-chat') && history.state.trail.at(-1)==='second-chat'");if(await a.evaluate('history.length')!==length)throw Error('History grew');checks++;
   s.now=s.scheduled+15*60000;await refresh(a);await assert(a,"!![...document.querySelectorAll('.second-chat button')].find(b=>b.textContent==='Volver a Inicio')");await click(a,'Volver a Inicio');await assert(a,"!document.querySelector('.second-chat')");await history(a,1);await assert(a,"!document.querySelector('.second-chat')");
  });
  await run('absolute-expiry-home',width,{},async({a,b,s})=>{await open(a);await open(b);s.now=s.scheduled+120*60000;await refresh(a);await assert(a,"!document.querySelector('.second-chat') && document.body.innerText.includes('El segundo chat venció.')");});
  await run('counterpart-audio-retirement',width,{audioVersion:2},async({a,s})=>{
   s.messages.push({id:'1',chatSessionId:'c',senderId:'b',clientMessageId:null,messageType:'AUDIO',content:null,sentAt:iso(s.now),replyTo:null,reactionType:null,audio:{durationMillis:1000,sizeBytes:2000,contentType:'audio/mp4'}});
   await open(a);
   await wait(a,"!!document.querySelector('#second-draft:not(:disabled)')");
   await setText(a,'#second-draft','Synthetic draft');
   await a.evaluate("document.addEventListener('play', e => { if(e.target instanceof HTMLAudioElement) e.target.loop = true; }, {capture:true,once:true})");
   await click(a,'Reproducir audio');
   await wait(a,"(window.retiringPlayer=document.querySelector('audio')) && !retiringPlayer.paused && retiringPlayer.currentTime > 0");
   s.audioAccess='RESTRICTED';
   await refresh(a);
   await wait(a,"retiringPlayer.paused && !retiringPlayer.isConnected && !retiringPlayer.hasAttribute('src') && !document.querySelector('.chat-playback')");
   await assert(a,"document.querySelector('#second-draft').value==='Synthetic draft'");
  });
  await run('audio-policy-url-upload-and-identity',width,{},async({a,b,s})=>{
   s.messages.push({id:'1',chatSessionId:'c',senderId:'b',clientMessageId:null,messageType:'AUDIO',content:null,sentAt:iso(s.now),replyTo:null,reactionType:null,audio:{url:'placeholder',durationMillis:1000,sizeBytes:2000,contentType:'audio/mp4'}});
   await open(a);await open(b);await refresh(a);await assert(a,"!!document.querySelector('#second-draft') && !document.querySelector('[aria-label=\"Grabar audio\"]')");await click(a,'Reproducir audio');await wait(a,"document.querySelector('.chat-playback')?.dataset.phase==='ended'");if(s.audioReads<2||s.audioRenewals!==1)throw Error('Expected expired media and one URL renewal before playback');checks++;
   s.writableAudio=true;s.failUpload=true;await refresh(a);await click(a,'Grabar audio');await assert(a,"window.activeTracks===1");await click(a,'Detener');await assert(a,"!!document.querySelector('.chat-audio-draft')");await click(a,'Enviar audio');await assert(a,"!!document.querySelector('[data-delivery=uncertain] .chat-audio-pending') && !document.querySelector('.chat-audio-draft')");await safety(a,'block');await assert(a,"window.activeTracks===0 && !document.querySelector('audio')");
   await b.evaluate('window.fixture.invalidate()');await assert(b,"document.body.innerText.includes('Sesión finalizada') && !document.querySelector('audio') && !document.querySelector('.second-chat')");
  });
  await run('recording-ownership-replacement',width,{writableAudio:true},async({a,b})=>{await open(a);await open(b);await click(a,'Grabar audio');await assert(a,'window.activeTracks===1');await a.evaluate('window.fixture.replace()');await assert(a,"window.activeTracks===0 && !document.querySelector('.second-chat') && !document.querySelector('audio')");await history(a,-1);await history(a,1);await assert(a,"!document.querySelector('.second-chat')");});
  await run('terminal-and-retention-withdrawal',width,{},async({a,b,s})=>{await open(a);await open(b);s.status='CLOSED';await refresh(a);await assert(a,"!document.querySelector('.second-chat')");await history(a,-1);await history(a,1);await assert(a,"!document.querySelector('.second-chat')");s.status='FINISHED';s.retention=s.now+60000;await refresh(b);await assert(b,"!!document.querySelector('.second-chat') && !document.querySelector('#second-draft')");advance(s,60000);await refresh(b);await assert(b,"!document.querySelector('.second-chat')");});
  await run('large-font-retained',width,{status:'FINISHED'},async({a,b})=>{await open(a,'Ver segundo chat');await open(b,'Ver segundo chat');for(const p of[a,b]){await p.evaluate("document.documentElement.style.fontSize='200%'");await assert(p,'document.documentElement.scrollWidth<=innerWidth');}});
 }
 console.log(JSON.stringify({result:'PASS',checks,cases:results,limitations:'Synthetic scheduler/HTTP and recorder; real Home/history/MP4 validation/playback. No real backend concurrency, microphone or Android screenshot parity claimed.'}));
}finally{sockets.forEach(s=>s.close());chrome.kill();server.close();}
