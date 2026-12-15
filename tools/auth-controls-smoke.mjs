// Vite on 5174; node tools/auth-controls-smoke.mjs. Isolated components with synthetic dependencies; no Firebase/backend requests.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { inflateSync } from 'node:zlib';
import { join, resolve, sep } from 'node:path';
const dir=await mkdtemp(join(tmpdir(),'reals-auth-controls-'));
const chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--remote-debugging-port=0',`--user-data-dir=${dir}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
let ws;
try {
  let target;
  for(let i=0;i<60;i++){try{const port=(await readFile(join(dir,'DevToolsActivePort'),'utf8')).split('\n')[0];target=(await(await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t=>t.type==='page');if(target)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  if(!target)throw Error('Chrome did not start');
  ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
  let serial=0;const pending=new Map();ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}});
  const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
  const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);return r.result.value;};
  const unsafeCharMap={'<':'\\u003C','>':'\\u003E','/':'\\u002F','\\':'\\\\','\b':'\\b','\f':'\\f','\n':'\\n','\r':'\\r','\t':'\\t','\0':'\\0','\u2028':'\\u2028','\u2029':'\\u2029'};
  const escapeUnsafeChars=str=>str.replace(/[<>\/\\\b\f\n\r\t\0\u2028\u2029]/g,ch=>unsafeCharMap[ch]??ch);
  const delay=ms=>new Promise(r=>setTimeout(r,ms));
  const wait=async(expression,label)=>{for(let i=0;i<120;i++){if(await evaluate(expression))return;await delay(40);}throw Error(label);};
  const check=(ok,label)=>{if(!ok)throw Error(label);console.log('PASS',label);};
  const button=async text=>{const expression=`Array.from(document.querySelectorAll('button')).find(n=>n.getClientRects().length&&(n.textContent===${JSON.stringify(text)}||n.getAttribute('aria-label')===${JSON.stringify(text)})&&!n.disabled)`;await wait(`!!(${expression})`,text);await evaluate(`(${expression}).click()`);};
  await call('Page.enable');await call('Page.navigate',{url:(process.env.REALS_SMOKE_URL??'http://127.0.0.1:5174')+'/tools/auth-controls-fixture.html'});await delay(1200);

  await evaluate(`(async()=>{
    const {default:React}=await import('/node_modules/.vite/deps/react.js'),{default:ReactDOM}=await import('/node_modules/.vite/deps/react-dom_client.js'),{LoginScreen}=await import('/src/auth/LoginScreen.tsx'),{AccountSection}=await import('/src/home/AccountSection.tsx'),{SessionController}=await import('/src/auth/session.ts'),{ApiClient}=await import('/src/auth/api.ts');
    let root;const el=document.getElementById('auth-controls-root');
    window.signIns=[];
    // Authentication renders only the progress shell; a pending reset keeps the disabled form mounted.
    // Records only the submitted email and the password length; synthetic values only.
    window.renderLogin=(busy=false)=>{root??=ReactDOM.createRoot(el);root.render(React.createElement(LoginScreen,{passwordResetLoading:busy,onSignIn:(email,password)=>signIns.push({email,passwordLength:password.length}),onSignUp:()=>{},onGoogleSignIn:()=>{},onPasswordReset:()=>{}}));};
    window.renderAccount=()=>{root?.unmount();root=ReactDOM.createRoot(el);window.passwordWrites=0;const controller=new SessionController({observe:()=>()=>{},signOut:async()=>{}},new ApiClient(),false);Object.defineProperty(controller,'hasPasswordProvider',{get:()=>true});controller.changePassword=async()=>{passwordWrites++;await new Promise(resolve=>window.finishPassword=resolve)};root.render(React.createElement('main',{className:'login-page'},React.createElement('section',{className:'login-panel'},React.createElement('div',{className:'home'},React.createElement(AccountSection,{controller,disabled:false})))));};
    const {OperationalApp}=await import('/src/App.tsx');
    window.renderRecovery=()=>{root?.unmount();root=ReactDOM.createRoot(el);const identity={uid:'synthetic',emailVerified:true,getIdToken:async()=> 'synthetic',reload:async()=>{}};const service={observe:next=>{next(identity);return()=>{}},signOut:async()=>{}};root.render(React.createElement(OperationalApp,{firebase:{service,localVerification:false},api:new ApiClient(async()=>{throw new TypeError('Synthetic offline')})}));};
    renderLogin();
  })()`);
  await mkdir('artifacts/auth-controls',{recursive:true});
  const screenshot=async name=>writeFile(`artifacts/auth-controls/${name}.png`,Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  const click=async selector=>{await evaluate(`document.querySelector(${escapeUnsafeChars(JSON.stringify(selector))}).scrollIntoView({block:'center'})`);const point=await evaluate(`(()=>{const r=document.querySelector(${escapeUnsafeChars(JSON.stringify(selector))}).getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});};
  const key=async(value,code,virtual)=>{await call('Input.dispatchKeyEvent',{type:'keyDown',key:value,code,windowsVirtualKeyCode:virtual});await call('Input.dispatchKeyEvent',{type:'keyUp',key:value,code,windowsVirtualKeyCode:virtual});};
  // Reads one screen pixel from a 1x1 PNG capture (8-bit RGB/RGBA; every PNG filter leaves the first pixel of the first row unchanged).
  const pixel=async(x,y)=>{const png=Buffer.from((await call('Page.captureScreenshot',{format:'png',clip:{x:Math.round(x),y:Math.round(y),width:1,height:1,scale:1}})).data,'base64');let at=8,type=0;const data=[];while(at<png.length){const length=png.readUInt32BE(at),kind=png.toString('ascii',at+4,at+8);if(kind==='IHDR')type=png[at+17];if(kind==='IDAT')data.push(png.subarray(at+8,at+8+length));at+=12+length;}const raw=inflateSync(Buffer.concat(data));if(raw[0]>4||![2,6].includes(type))throw Error('Unexpected PNG layout');return[raw[1],raw[2],raw[3]];};
  const close=(a,b,tolerance=4)=>a.every((v,i)=>Math.abs(v-b[i])<=tolerance);
  // Label floated: the label box sits on the input's top border instead of inside the text area.
  const floated=id=>evaluate(`(()=>{const i=document.getElementById(${JSON.stringify(id)}),l=document.querySelector('label[for='+${JSON.stringify(id)}+']'),a=i.getBoundingClientRect(),b=l.getBoundingClientRect();return b.top<a.top+2&&b.bottom<=a.top+14})()`);
  const nodeFor=async selector=>{const {root}=await call('DOM.getDocument');return (await call('DOM.querySelector',{nodeId:root.nodeId,selector})).nodeId;};
  await call('DOM.enable');await call('CSS.enable');
  const results=[];
  for(const width of [320,390,1440])for(const theme of ['light','dark']) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<768});
    await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme},{name:'prefers-reduced-motion',value:'reduce'}]});
    await evaluate('renderLogin(false)');await wait("!!document.querySelector('.login-remember input')",'login');
    // Reset through the real checkbox before testing label and keyboard activation.
    if(await evaluate("document.querySelector('.login-remember input').checked"))await click('.login-remember input');
    const row=await evaluate("(()=>{const r=document.querySelector('.login-remember').getBoundingClientRect(),i=document.querySelector('.login-remember input');return{height:r.height,width:i.getBoundingClientRect().width,appearance:getComputedStyle(i).appearance}})()");
    check(row.height>=48&&row.width===20&&row.appearance==='none','checkbox geometry '+width+' '+theme);
    await screenshot(`login-unchecked-${width}-${theme}`);
    await click('.login-remember span');check(await evaluate("document.querySelector('.login-remember input').checked"),'label click checks once');
    await key('Tab','Tab',9);await evaluate("document.querySelector('.login-remember input').focus()");await key(' ','Space',32);check(await evaluate("!document.querySelector('.login-remember input').checked"),'keyboard Space toggles');
    await key(' ','Space',32);await screenshot(`login-checked-${width}-${theme}`);
    await evaluate('renderLogin(true)');await wait("document.querySelector('.login-remember input').disabled",'busy checkbox');await click('.login-remember span');check(await evaluate("document.querySelector('.login-remember input').checked"),'busy checkbox retains selection');
    check(await evaluate('document.documentElement.scrollWidth<=innerWidth'),'login fits viewport');
    // WEB-LOGIN-01 autofill. A fresh form: empty labels rest inside their fields.
    await evaluate('signIns.length=0');await evaluate('renderAccount()');await evaluate('renderLogin(false)');await wait("!!document.getElementById('login-email')&&!document.getElementById('login-email').disabled",'fresh login');
    check(!(await floated('login-email'))&&!(await floated('login-password')),'empty labels rest inside '+width+' '+theme);
    // Genuine Chromium autofill (address profile, synthetic email) through the Autofill domain. Not a password manager.
    const email=await call('DOM.describeNode',{nodeId:await nodeFor('#login-email')});
    await call('Autofill.trigger',{fieldId:email.node.backendNodeId,address:{fields:[{name:'EMAIL_ADDRESS',value:'persona@example.test'},{name:'NAME_FULL',value:'Persona Sintetica'}]}});
    await wait("document.getElementById('login-email').matches(':autofill')",'real Chromium autofill');
    const fill=await evaluate("(()=>{const i=document.getElementById('login-email'),s=getComputedStyle(i),probe=document.createElement('div');probe.style.background='color-mix(in srgb, var(--color-surface) 52%, var(--color-background))';document.body.append(probe);const expected=getComputedStyle(probe).backgroundColor,text=getComputedStyle(document.body).getPropertyValue('--color-on-surface');probe.style.background=text;const onSurface=getComputedStyle(probe).backgroundColor;probe.remove();const r=i.getBoundingClientRect();return{value:i.value,shadow:s.boxShadow,expected,textFill:s.webkitTextFillColor,onSurface,x:r.left+r.width-12,y:r.top+r.height/2}})()");
    check(fill.value==='persona@example.test'&&await floated('login-email'),'real autofill floats the email label');
    check(fill.shadow.includes('inset')&&fill.textFill===fill.onSurface,'autofill keeps theme text colour');
    const channels=fill.expected.match(/[\d.]+/g).slice(0,3).map(Number),rgb=fill.expected.startsWith('color(')?channels.map(v=>Math.round(v*255)):channels,painted=await pixel(fill.x,fill.y);
    check(close(painted,rgb)&&!close(painted,[232,240,254],8),'autofill background integrated '+painted.join(',')+' vs '+rgb.join(','));
    await screenshot(`login-autofill-real-${width}-${theme}`);
    await click('#login-email');check(await evaluate("document.activeElement.id==='login-email'&&document.activeElement.matches(':autofill')")&&await floated('login-email'),'focused autofill keeps label floated');
    await screenshot(`login-autofill-focused-${width}-${theme}`);
    await button('Ingresar');check(await evaluate("signIns.length===1&&signIns[0].email==='persona@example.test'&&signIns[0].passwordLength===0"),'submission receives the autofilled value');
    // Clearing removes the autofill state and returns the label inside the field.
    await click('#login-email');await call('Input.dispatchKeyEvent',{type:'keyDown',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:2,commands:['selectAll']});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:2});await key('Backspace','Backspace',8);
    await key('Tab','Tab',9);check(await evaluate("(()=>{const i=document.getElementById('login-email');return i.value===''&&!i.matches(':autofill')})()")&&!(await floated('login-email')),'cleared autofill returns label inside');
    // SIMULATED (forced :autofill on an empty field): Chromium paints saved credentials before exposing the value,
    // so :placeholder-shown still matches. CDP state emulation, not a password-manager fill.
    await evaluate('document.activeElement.blur()');const password=await nodeFor('#login-password');await call('CSS.forcePseudoState',{nodeId:password,forcedPseudoClasses:['autofill']});
    check(await evaluate("(()=>{const i=document.getElementById('login-password');return i.value===''&&i.matches(':placeholder-shown')})()")&&await floated('login-password'),'simulated unexposed autofill floats the password label');
    await screenshot(`login-autofill-simulated-${width}-${theme}`);
    await call('CSS.forcePseudoState',{nodeId:password,forcedPseudoClasses:[]});check(!(await floated('login-password')),'simulated autofill removal returns label');
    await evaluate('renderAccount()');await button('Cambiar contrase\u00f1a de Reals');await wait("!!document.querySelector('.password-dialog[open]')",'password modal');
    const geometry=await evaluate("(()=>{const d=document.querySelector('.password-dialog'),r=d.getBoundingClientRect(),title=d.querySelector('h2');return{width:r.width,left:r.left,right:r.right,scrollWidth:d.scrollWidth,clientWidth:d.clientWidth,font:getComputedStyle(title).fontFamily,buttons:Array.from(d.querySelectorAll('button')).map(n=>n.getBoundingClientRect().height),inputs:Array.from(d.querySelectorAll('input')).map(n=>({height:n.getBoundingClientRect().height,masked:n.type==='password'})),described:!!document.getElementById(d.getAttribute('aria-describedby')),focusInside:d.contains(document.activeElement)}})()");
    check(geometry.left>=0&&geometry.right<=width&&geometry.scrollWidth<=geometry.clientWidth,'modal fits viewport '+width+' '+theme);
    check(geometry.inputs.length===3&&geometry.inputs.every(i=>i.height>=56&&i.masked)&&geometry.buttons.every(h=>h>=48),'masked fields and action targets');
    check(geometry.described&&geometry.focusInside&&geometry.font.includes('serif'),'modal semantics and typography');
    // SIMULATED autofill of a dialog password field: label floats over the surface colour.
    const dialogField=await nodeFor('.password-fields .login-field:nth-child(1) input');await call('CSS.forcePseudoState',{nodeId:dialogField,forcedPseudoClasses:['autofill']});
    check(await evaluate("(()=>{const i=document.querySelector('.password-fields .login-field:nth-child(1) input'),l=i.nextElementSibling,a=i.getBoundingClientRect(),b=l.getBoundingClientRect(),d=getComputedStyle(document.querySelector('.password-dialog')).backgroundColor;return b.top<a.top+2&&getComputedStyle(l).backgroundColor===d&&getComputedStyle(i).boxShadow.includes(d)})()"),'simulated dialog autofill floats label on surface');
    await call('CSS.forcePseudoState',{nodeId:dialogField,forcedPseudoClasses:[]});
    await screenshot(`password-empty-${width}-${theme}`);
    await button('Guardar contrase\u00f1a');await wait("!!document.querySelector('.password-dialog [role=alert]')",'validation feedback');check(await evaluate('passwordWrites===0'),'invalid form performs no write');await screenshot(`password-error-${width}-${theme}`);
    for(let i=0;i<3;i++){await click(`.password-fields .login-field:nth-child(${i+1}) input`);await call('Input.insertText',{text:i?'New-synthetic-password':'Current-synthetic-password'});}
    await screenshot(`password-filled-${width}-${theme}`);
    await button('Guardar contrase\u00f1a');await wait("document.querySelector('.password-dialog form').getAttribute('aria-busy')==='true'",'pending form');
    check(await evaluate("passwordWrites===1&&Array.from(document.querySelectorAll('.password-dialog input,.password-dialog button')).every(n=>n.disabled)"),'pending controls blocked');
    await key('Escape','Escape',27);check(await evaluate("!!document.querySelector('.password-dialog[open]')"),'pending Escape stays guarded');
    await evaluate('finishPassword()');await wait("!document.querySelector('.password-dialog')",'successful write closes modal');
    await button('Cambiar contrase\u00f1a de Reals');await wait("!!document.querySelector('.password-dialog[open]')",'reopen');check(await evaluate("Array.from(document.querySelectorAll('.password-dialog input')).every(n=>n.value==='')"),'reopen clears passwords');
    await key('Escape','Escape',27);await wait("!document.querySelector('.password-dialog')",'idle Escape closes');
    const support = await evaluate(`(()=>{const s=document.querySelector('.account-support');if(!s)return null;const h=s.querySelector('h3'),p=s.querySelector('p'),a=s.querySelector('a'),sr=s.getBoundingClientRect(),ar=a.getBoundingClientRect();return {fits:Math.abs(ar.left-sr.left)<=1&&Math.abs(ar.right-sr.right)<=1,compact:Math.abs(p.getBoundingClientRect().top-h.getBoundingClientRect().bottom-8)<=1&&Math.abs(ar.top-p.getBoundingClientRect().bottom-8)<=1,height:ar.height}})()`);
    if(support) { check(support.fits&&support.compact&&support.height>=48,'compact Cafecito spacing '+width+' '+theme);await screenshot(`cafecito-${width}-${theme}`); }
    await evaluate('renderRecovery()');await wait("!!document.querySelector('.session-recovery-panel > .login-error')",'synthetic backend failure');
    const recovery=await evaluate(`(()=>{const s=document.querySelector('.session-recovery-panel'),p=s.querySelector('.login-error'),a=s.querySelector(':scope > button'),b=s.querySelector(':scope > .session-actions > button'),r=s.getBoundingClientRect(),pr=p.getBoundingClientRect(),ar=a.getBoundingClientRect(),br=b.getBoundingClientRect();return {aligned:[ar,br].every(x=>Math.abs(x.left-r.left)<=1&&Math.abs(x.right-r.right)<=1&&x.height>=48),gaps:Math.abs(ar.top-pr.bottom-12)<=1&&Math.abs(br.top-ar.bottom-12)<=1,fits:r.left>=0&&r.right<=innerWidth}})()`);
    check(recovery.aligned&&recovery.gaps&&recovery.fits,'recovery actions aligned '+width+' '+theme);
    await screenshot(`backend-recovery-${width}-${theme}`);
    results.push({width,theme,row,geometry,support,recovery,passed:true});
    // OperationalApp is a different mount; discard it before returning to Login.
    await evaluate('renderAccount()');
    // Switch away from Account before the next login render.
    await evaluate('renderLogin(false)');
  }
  await call('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'}]});await wait("!!document.querySelector('.login-remember input')",'forced colors');check(await evaluate("getComputedStyle(document.querySelector('.login-remember input')).appearance==='auto'"),'forced colors uses native checkbox');
  await writeFile('artifacts/auth-controls/results.json',JSON.stringify(results,null,2));
} finally {
  ws?.close();chrome.kill();await new Promise(r=>setTimeout(r,500));
  if(!resolve(dir).startsWith(resolve(tmpdir())+sep)||!dir.includes('reals-auth-controls-'))throw Error('Unsafe temporary directory');
  await rm(dir,{recursive:true,force:true,maxRetries:5});
}
