import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

const root = path.resolve(import.meta.dirname,'..');
const dry = process.argv.includes('--dry-run');
const smoke = process.argv.includes('--smoke');
const output = path.join(root,'verification/output');
await fs.mkdir(output,{recursive:true});
const scenes = smoke ? [{name:'startup',code:'void 0',wait:"document.readyState==='complete'"}] : JSON.parse(await fs.readFile(path.join(root,'verification/assets/scenes.json'),'utf8'));
const mock = smoke ? '' : await fs.readFile(path.join(root,'verification/assets/mock-cloud.js'),'utf8');
const snapshot = await fs.readFile(path.join(root,'verification/assets/snapshot.js'),'utf8');
const html = await fs.readFile(path.join(root,'app/src/main/assets/index.html'));
const server = http.createServer(async (request,response) => {
  if (request.url === '/index.html') { response.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}); response.end(html); return; }
  if (/^\/fonts\/[A-Za-z0-9_.-]+$/.test(request.url || '')) {
    try { response.end(await fs.readFile(path.join(output,request.url.slice(1)))); return; } catch {}
  }
  response.writeHead(404);response.end();
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const url = `http://127.0.0.1:${server.address().port}/index.html`;
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
const reports = [];
let profiles = dry ? ['dry-run'] : (await fs.readdir(path.join(output,'device'))).filter(name=>!name.startsWith('.'));
const fonts = [];
for (const [file,weight] of [['Roboto-Regular.ttf',400],['Roboto-Medium.ttf',500],['Roboto-Bold.ttf',700],['NotoSansCJK-Regular.ttc',400]]) {
  try { await fs.access(path.join(output,'fonts',file)); fonts.push(`@font-face{font-family:'${file.startsWith('Roboto')?'AndroidRoboto':'AndroidCJK'}';src:url('/fonts/${file}');font-weight:${weight};font-display:block}`); } catch {}
}
if(fonts.length) fonts.push('body#badmintonApp{--font-ui:AndroidRoboto,AndroidCJK,sans-serif}');

try {
  for (const profile of profiles) {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(),'sjhy-apk-reference-'));
    const chrome = spawn(process.env.CHROME_PATH || (process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':'google-chrome'),[
      '--headless=new','--no-sandbox','--no-first-run','--disable-dev-shm-usage','--remote-debugging-port=0',
      '--use-angle=swiftshader','--enable-unsafe-swiftshader',`--user-data-dir=${path.join(temp,'profile')}`,'about:blank'
    ],{stdio:'ignore',windowsHide:true});
    let socket;
    const errors = [];
    try {
      let port;
      for(let attempt=0;attempt<180;attempt++) {
        try { port=(await fs.readFile(path.join(temp,'profile/DevToolsActivePort'),'utf8')).split('\n')[0];break; }
        catch {await delay(100);}
      }
      assert(port,'Chrome reference launched');
      const tabs=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      socket=new WebSocket(tabs.find(tab=>tab.type==='page').webSocketDebuggerUrl);
      await once(socket,'open');
      const pending=new Map();let sequence=0;
      socket.addEventListener('message',event=>{
        const message=JSON.parse(event.data);
        if(smoke && message.method==='Fetch.requestPaused') {
          const request=message.params;
          const allowed=request.request.url.startsWith(`http://127.0.0.1:${server.address().port}/`) || /^(data|blob):/.test(request.request.url);
          rpc(allowed?'Fetch.continueRequest':'Fetch.failRequest',
            {requestId:request.requestId,...(allowed?{}:{errorReason:'BlockedByClient'})}).catch(error=>errors.push(String(error)));
        }
        if(message.method==='Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
        if(message.id) {const task=pending.get(message.id);pending.delete(message.id);message.error?task.reject(new Error(message.error.message)):task.resolve(message.result);}
      });
      function rpc(method,params={}) {return new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});}
      async function evaluate(expression) {
        const result=await rpc('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
        if(result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
        return result.result.value;
      }
      async function until(expression) {
        for(let attempt=0;attempt<450;attempt++) {if(await evaluate(expression)) return;await delay(100);}
        throw new Error('Timed out: '+expression);
      }
      await rpc('Runtime.enable');await rpc('Page.enable');
      if(smoke) await rpc('Emulation.setTimezoneOverride',{timezoneId:'Asia/Shanghai'});
      if(smoke) await rpc('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});
      await rpc('Page.addScriptToEvaluateOnNewDocument',{source:mock+'\n'+snapshot});
      const directory=path.join(output,'reference',profile);await fs.mkdir(directory,{recursive:true});
      const comparisons=[];
      for(const [index,scene] of scenes.entries()) {
        const android=dry?null:JSON.parse(await fs.readFile(path.join(output,'device',profile,scene.name+'.json'),'utf8'));
        const metrics=android || {width:390,height:900,dpr:1};
        await rpc('Emulation.setDeviceMetricsOverride',{width:metrics.width,height:metrics.height,deviceScaleFactor:metrics.dpr,mobile:metrics.width<600});
        if(index===0) {
          await rpc('Page.navigate',{url});
          await until("typeof currentRole!=='undefined' && Boolean(document.querySelector('#total')?.textContent)");
          if(fonts.length) await evaluate(`(()=>{const s=document.createElement('style');s.textContent=${JSON.stringify(fonts.join('\n'))};document.head.append(s);return document.fonts.ready.then(()=>true)})()`);
        }
        await evaluate(scene.code);
        await until(scene.wait);
        await delay(scene.name.includes('stadium')?1800:300);
        const actual=await evaluate('layoutSnapshot()');
        assert(actual.scrollWidth<=actual.width+1,scene.name+' has no horizontal page overflow');
        assert(actual.tableAlignment,scene.name+' has aligned table columns');
        const shot=await rpc('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
        await fs.writeFile(path.join(directory,scene.name+'-html.png'),Buffer.from(shot.data,'base64'));
        await fs.writeFile(path.join(directory,scene.name+'.json'),JSON.stringify(actual,null,2));
        const differences=[];
        if(android) {
          assert.equal(actual.role,android.role,scene.name+' role');
          assert.equal(actual.version,android.version,scene.name+' version');
          for(const [selector,box] of Object.entries(android.boxes)) {
            if(!actual.boxes[selector]) {differences.push({selector,missing:true});continue;}
            const other=actual.boxes[selector];
            differences.push({selector,widthDelta:Math.abs(other.width-box.width),xDelta:Math.abs(other.x-box.x),
              yDelta:Math.abs(other.y-box.y),heightDelta:Math.abs(other.height-box.height)});
          }
          for(const selector of ['main','.user-bar','#courtText','#calendarGrid','#attendanceTable','#statsFeeTable']) {
            const difference=differences.find(item=>item.selector===selector);
            if(difference) assert(!difference.missing && difference.widthDelta<=2,`${scene.name} ${selector} width differs: ${JSON.stringify(difference)}`);
          }
          for(const selector of ['#today','#clearInput','#importCourts']) {
            if(android.boxes[selector] && actual.boxes[selector]) {
              assert(Math.abs(android.boxes[selector].height-actual.boxes[selector].height)<=1,`${selector} standard button height`);
              assert.equal(actual.boxes[selector].fontSize,android.boxes[selector].fontSize,`${selector} font size`);
            }
          }
        }
        comparisons.push({name:scene.name,width:actual.width,height:actual.height,differences});
        console.log(JSON.stringify({profile,scene:scene.name,result:'PASS'}));
      }
      assert.deepEqual(errors,[],'No uncaught reference errors');
      reports.push({profile,result:'PASS',comparisons});
    } finally {
      socket?.close();chrome.kill();await delay(500);
      assert(path.resolve(temp).startsWith(path.resolve(os.tmpdir())+path.sep));
      await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:300}).catch(()=>{});
    }
  }
  await fs.writeFile(path.join(output,'layout-comparison.json'),JSON.stringify({result:'PASS',dryRun:dry,reports},null,2));
  const gallery=`<!doctype html><meta charset="utf-8"><title>四季挥羽 v2.7 APK 布局核验</title><style>body{font:15px system-ui;background:#f3f6f3;color:#174f3b;margin:24px}section{background:white;padding:18px;margin:18px 0;border-radius:14px}figure{display:inline-block;vertical-align:top;width:44%;margin:2%}img{width:100%;border:1px solid #dce6df}summary{cursor:pointer;font-weight:600}</style><h1>四季挥羽 v2.7 APK 布局核验</h1><p>左侧为签名 APK 在 Android 模拟器内的页面，右侧为相同视口下的原版 HTML。截图使用虚拟数据，未修改真实云端记录。</p>`+
    reports.map(report=>`<h2>${report.profile}</h2>`+report.comparisons.map(scene=>`<section><details><summary>${scene.name} · ${scene.width} × ${scene.height}</summary><figure><figcaption>Android APK</figcaption><img loading="lazy" src="device/${report.profile}/${scene.name}-android.png"></figure><figure><figcaption>原版 HTML</figcaption><img loading="lazy" src="reference/${report.profile}/${scene.name}-html.png"></figure></details></section>`).join('')).join('');
  await fs.writeFile(path.join(output,'layout-review.html'),gallery);
} finally {server.close();}
