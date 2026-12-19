// Owned WKWebView UI journey. Native smoke mode uses an isolated, nonpersistent store.
// Synthetic strokes exercise the DOM event handlers; OS pointer capture is checked manually.
const el=id=>document.getElementById(id), checks=[];
const runtimeErrors=[];window.addEventListener('error',e=>runtimeErrors.push(e.message+' '+(e.error?.stack||'')+' '+e.filename+':'+e.lineno));window.addEventListener('unhandledrejection',e=>runtimeErrors.push(String(e.reason)));
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function idle(){for(let n=0;n<400;n++){await pause(20);if(!document.body.hasAttribute('aria-busy'))return;}throw Error('操作超时');}
async function waitFor(predicate,message){for(let n=0;n<400;n++){if(predicate())return;await pause(20);}throw Error(message);}
function assert(value,message){if(!value)throw Error(message);}
async function check(name,fn){try{const detail=await fn();checks.push({name,passed:true,detail:detail??null});}catch(error){checks.push({name,passed:false,error:error.message});for(const d of document.querySelectorAll('dialog[open]'))d.close();await idle();}}
function visible(node){return node?.getClientRects().length>0;}
async function click(id){assert(el(id),'找不到 '+id);el(id).click();await idle();}
async function choice(id,value){await click(id+'-choose');assert(el('choice-dialog').open,'图卡没有打开');const b=[...el('choice-grid').querySelectorAll('button')].find(b=>b.dataset.value===value);assert(b,'找不到选项 '+value);b.click();await idle();assert(el(id).value===value,'选项未生效 '+id);}
function paint(x,y,brush='crayon',color='#d9715f'){
  document.querySelector(`.brush-card[data-brush="${brush}"]`).click();document.querySelector(`[data-color="${color}"]`).click();
  const canvas=el('painting'),box=canvas.getBoundingClientRect(),capture=canvas.setPointerCapture;
  canvas.setPointerCapture=()=>{};
  try{for(let n=0;n<15;n++){const end=n===14;canvas.dispatchEvent(new PointerEvent(n===0?'pointerdown':end?'pointerup':'pointermove',{bubbles:true,pointerId:71,pointerType:'mouse',button:0,buttons:end?0:1,clientX:box.x+box.width*(x+n*.007),clientY:box.y+box.height*(y+Math.sin(n/14*Math.PI*2)*.018)}));}}
  finally{canvas.setPointerCapture=capture;}
}
function regionPixels(x,y){const c=el('painting');return new Uint8ClampedArray(c.getContext('2d').getImageData(Math.round(c.width*x),Math.round(c.height*(y-.03)),Math.round(c.width*.13),Math.round(c.height*.06)).data);}
async function project(){const flushed=await window.LUOYEFlushBeforeClose();if(flushed?.project)return flushed.project;return new Promise((resolve,reject)=>{const request=indexedDB.open('luoye-studio');request.onsuccess=()=>{const db=request.result,r=db.transaction('drafts').objectStore('drafts').get('current');r.onsuccess=()=>{db.close();resolve(r.result.project);};r.onerror=()=>reject(r.error);};request.onerror=()=>reject(request.error);});}
function pixels(){return new Uint8ClampedArray(el('painting').getContext('2d').getImageData(0,0,el('painting').width,el('painting').height).data);}
function different(a,b){let n=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i])n++;return n;}
function rect(node){const r=node.getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)};}
function layout(){
 const viewport=el('viewport').getBoundingClientRect(),parameters=document.querySelector('.classic-parameters');
 assert(viewport.width>200&&viewport.height>=100,'画纸工作区被挤没了');assert(parameters.scrollWidth<=parameters.clientWidth+2,'画笔参数溢出');
 const mobileControls=[...document.querySelectorAll('.mobile-command')].filter(visible);
 for(const control of mobileControls){const r=control.getBoundingClientRect();assert(r.x>=0&&r.x+r.width<=innerWidth+2,'小屏抽屉入口超出左右边界 '+control.dataset.mobilePanel);assert(r.y>=0&&r.y+r.height<=innerHeight+2,'小屏抽屉入口超出上下边界 '+control.dataset.mobilePanel);}
 const minTarget=matchMedia('(max-width: 640px), (max-height: 500px)').matches?30:43.5;
 const small=[...document.querySelectorAll('.header-actions button,.tool-button,.brush-card,.swatch,.left-actions button')].filter(visible).filter(b=>{const r=b.getBoundingClientRect();return r.width<minTarget||r.height<minTarget;});assert(!small.length,'点击区域过小 '+small.map(b=>b.id||b.textContent));
 return {width:innerWidth,height:innerHeight,scale:document.body.style.getPropertyValue('--u'),controls:mobileControls.map(node=>node.dataset.mobilePanel)};
}
async function openPanel(panel){
 const button=document.querySelector(`.mobile-command[data-mobile-panel="${panel}"]`);
 if(button){if(document.body.dataset.mobilePanel!==panel){button.click();await pause(100);}return true;}
 return false;
}
async function closePanel(){
 const button=document.querySelector('.mobile-command[data-mobile-panel="focus"]');
 if(button&&document.body.dataset.mobilePanel!=='focus'){button.click();await pause(100);return;}
 const legacy=el('settings-done');if(legacy)await click('settings-done');
}
async function openOptions(){if(await openPanel('options'))return;await click('tool-settings-open');}
async function closeOptions(){await closePanel();}
async function openLibrary(){if(await openPanel('library'))return;await click('mode-library');}
async function closeLibrary(){await closePanel();}

await check('初始布局与点击区域',()=>layout());
await check('舒适、大按钮、特大按钮都可返回画画',async()=>{for(const size of ['large','largest','auto']){await click('display-open');document.querySelector(`[data-ui-size="${size}"]`).click();await pause(80);await click('display-close');layout();}return document.body.dataset.uiSize;});
await check('所有选择器使用图卡',()=>{const raw=[...document.querySelectorAll('select')].filter(visible);assert(!raw.length,'仍有默认下拉框');return document.querySelectorAll('.choice-button').length;});
await check('颜色芯片、选中状态与画笔颜色同步',()=>{const swatch=document.querySelector('[data-color="#d9715f"]');swatch.click();assert(el('color').value==='#d9715f','画笔颜色没改变');assert(el('foreground-palette').style.backgroundColor===swatch.style.backgroundColor,'左侧调色板颜色没更新');assert(swatch.getAttribute('aria-pressed')==='true','色块没有选中');});
await check('2K 新画纸与画法图卡',async()=>{await click('paper-size-open');await choice('preset','2560,1440');el('new-dialog').querySelector('[value="create"]').click();await idle();assert(el('painting').width===2560&&el('painting').height===1440,'画纸尺寸错误：'+el('painting').width+'x'+el('painting').height+'，选择值 '+el('preset').value);const free=document.querySelector('[data-stroke-mode="free"]'),line=document.querySelector('[data-stroke-mode="line"]');assert(free&&line,'缺少自由绘制／直线图标按钮');line.click();assert(line.getAttribute('aria-pressed')==='true'&&free.getAttribute('aria-pressed')==='false','画法按钮没有互斥');free.click();assert(free.getAttribute('aria-pressed')==='true'&&el('stroke-mode').value==='free','自由绘制没有生效');});
await check('画笔盒里的每种笔都能实际作画',async()=>{
  const brushes=document.querySelectorAll('.brush-card[data-brush]');
  assert(brushes.length===el('brush').options.length,'画笔盒与画笔列表不一致');
  for(const [i,button] of brushes.entries()){
    const before=pixels();
    paint(.13+(i%3)*.25,.12+Math.floor(i/3)*.15,button.dataset.brush,['#d9715f','#285b49','#7694b9'][i%3]);
    await pause(30);
    assert(different(before,pixels())>20,button.dataset.brush+' 没画出来');
  }
  return brushes.length;
});
await check('纸纹及图片颜料可画、可撤销、可重做',async()=>{await openOptions();await choice('paper-grain','grain-0');await choice('paint-source','texture-0');await closeOptions();const before=pixels();paint(.15,.68);await pause(50);const after=pixels();assert(different(before,after)>20,'纸纹笔没画出来');await click('undo');assert(different(before,pixels())===0,'撤销没有回到原画');await click('redo');assert(different(after,pixels())===0,'重做发生像素漂移');await openOptions();await choice('paper-grain','none');await choice('paint-source','color');await closeOptions();});
await check('点亮星星不落图，收藏的贴纸能从最近使用里找回',async()=>{
  await openLibrary();
  document.querySelector('[data-category="sticker"]').click();
  await pause(40);
  const grid=el('asset-grid');
  const first=()=>grid.querySelector('[data-asset-id]');
  const id=first().dataset.assetId;
  const star=grid.querySelector('.asset-favorite');
  const count=el('layer-count').textContent;
  const shelf=key=>el('library-pagination').querySelector('[data-shelf="'+key+'"]').click();
  star.click();
  await idle();
  assert(star.getAttribute('aria-pressed')==='true','没点亮星星');
  assert(el('layer-count').textContent===count,'点星星不应添加贴纸');
  shelf('favorites');
  assert(first()?.dataset.assetId===id,'找不到收藏的贴纸');
  first().click();
  await idle();
  assert(el('layer-count').textContent!==count,'收藏的贴纸没有放上画纸');
  shelf('recent');
  assert(first()?.dataset.assetId===id,'刚放下的贴纸没有出现在最前面');
  grid.querySelector('.asset-favorite').click();
  shelf('favorites');
  assert(!first(),'取消后仍显示收藏');
  shelf('favorites');
  return id;
});
await check('加入小伙伴后，继续在空白处画画',async()=>{
  assert(document.body.classList.contains('library-open'),'选择后应保留底部素材栏');const tray=document.querySelector('.right-panel').getBoundingClientRect(),paperBox=el('viewport').getBoundingClientRect();assert(tray.left>=0&&tray.right<=innerWidth+1&&tray.bottom<=innerHeight+1,'素材栏超出窗口');if(!matchMedia('(max-width: 860px), (max-height: 600px)').matches)assert(tray.top>=paperBox.bottom-1,'素材遮挡画纸');await closeLibrary();const before=regionPixels(.7,.85);paint(.7,.85,'marker');await pause(50);assert(different(before,regionPixels(.7,.85))>100,'选中小伙伴后，空白处无法画画');assert(el('mode-library').getAttribute('aria-pressed')==='false','回到画笔后应显示笔迹和宽窄');});
await check('文字、字体和样式可以放进画里',async()=>{
  const button=document.querySelector('[data-tool="text"]');
  if(!button)await click('tool-page');
  document.querySelector('[data-tool="text"]').click();
  [...document.querySelectorAll('.subtool-box button')].find(b=>b.textContent==='写几个字').click();
  await pause(40);
  const title='小熊的彩虹';
  el('text-content').value=title;
  el('text-content').dispatchEvent(new Event('input',{bubbles:true}));
  await choice('text-font','Kaiti SC');
  el('text-shadow').click();
  el('text-gradient').click();
  await click('text-add');
  assert(!el('text-dialog').open,'文字没有放入');
  assert((await project()).layers.some(layer=>layer.name===title),'文字图层丢失');
});
await check('动画小伙伴后可继续作画',async()=>{await openLibrary();document.querySelector('[data-category="animation"]').click();await pause(40);el('asset-grid').querySelector('[data-asset-id]').click();await idle();await closeLibrary();const before=regionPixels(.72,.72);paint(.72,.72,'tube');await pause(40);assert(different(before,regionPixels(.72,.72))>100,'加入动画后没有画出笔迹');});
await check('工具分页及更多玩法均可达',async()=>{let count=0;const toolPage=el('tool-page'),pages=toolPage?.hidden?1:2;for(const page of Array.from({length:pages},(_,i)=>i)){if(pages>1&&((toolPage.textContent.includes('1 / 2')?0:1)!==page))await click('tool-page');const ids=[...el('tools').children].map(b=>b.dataset.tool);for(const id of ids){document.querySelector(`[data-tool="${id}"]`).click();await idle();if(document.body.classList.contains('library-open'))await closeLibrary();await openOptions();const parameters=document.querySelector('.classic-parameters');assert(parameters&&!([...parameters.querySelectorAll('select')].some(visible)),'更多玩法有默认下拉框');await closeOptions();count++;}}return count;});
await check('我的图层能找到并选择绘画层',async()=>{await click('layer-menu');assert(visible(el('layer-list')),'图层列表不可见');const target=[...el('layer-list').querySelectorAll('.layer-name')].find(b=>b.textContent.includes('画笔'));assert(target,'画笔图层丢失');target.click();assert(target.getAttribute('aria-pressed')==='true'||el('current-layer-name').textContent.includes('画笔'),'图层没有选中');el('layer-opacity').value=50;el('layer-opacity').dispatchEvent(new Event('input',{bubbles:true}));el('layer-opacity').dispatchEvent(new Event('change',{bubbles:true}));await idle();const other=[...el('layer-list').querySelectorAll('.layer-name')].find(b=>b.textContent.includes('小熊'));other.click();assert(Number(el('layer-opacity').value)===100,'切换图层后透明度没有同步');[...el('layer-list').querySelectorAll('.layer-name')].find(b=>b.textContent.includes('画笔')).click();assert(Number(el('layer-opacity').value)===50,'画笔图层透明度没有恢复显示');el('layer-opacity').value=100;el('layer-opacity').dispatchEvent(new Event('input',{bubbles:true}));el('layer-opacity').dispatchEvent(new Event('change',{bubbles:true}));await idle();const closer=el('layer-dialog').querySelector('[data-close="layer-dialog"]');assert(closer,'图层无关闭按钮');closer.click();});
await check('画夹保存、新画、重新打开像素不丢失',async()=>{await click('gallery');el('gallery-folder').value='iOS烟测';await click('gallery-save');await click('gallery-close');const readSaved=()=>new Promise((resolve,reject)=>{const request=indexedDB.open('luoye-studio');request.onsuccess=()=>{const db=request.result,read=db.transaction('gallery').objectStore('gallery').getAll();read.onsuccess=()=>{db.close();const items=read.result.filter(item=>item.folder==='iOS烟测'&&!item.deletedAt).sort((a,b)=>b.updatedAt-a.updatedAt);resolve(items.at(0)?.project);};read.onerror=()=>reject(read.error);};request.onerror=()=>reject(request.error);});const before=await readSaved();assert(before,'画夹工程没有写入');await click('new');await click('gallery');const card=[...el('gallery-items').children].find(c=>c.textContent.includes('iOS烟测'));assert(card,'画夹没有本次烟测作品');[...card.querySelectorAll('button')].find(b=>b.textContent==='打开').click();await idle();const after=await project();const summary=v=>({width:v.width,height:v.height,title:v.title,layers:v.layers.map(l=>({name:l.name,width:l.width,height:l.height,x:l.x,y:l.y,scale:l.scale,rotation:l.rotation,opacity:l.opacity,visible:l.visible,sourceId:l.sourceId,role:l.role,flipX:l.flipX,flipY:l.flipY,frames:l.frames?.length,sprites:l.sprites?.length,spriteGroups:l.spriteGroups?.map(g=>g.frames.length),image:l.image,eraseMask:l.eraseMask}))});const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;const beforeSummary=summary(before),afterSummary=summary(after);assert(JSON.stringify(stable(beforeSummary))===JSON.stringify(stable(afterSummary)),`重新打开后图层像素或工程属性不同：保存 ${beforeSummary.width}x${beforeSummary.height}/${beforeSummary.layers.length} 层，打开 ${afterSummary.width}x${afterSummary.height}/${afterSummary.layers.length} 层`);});
await check('退出前能保存完整草稿',async()=>{assert(await window.LUOYEFlushBeforeClose(),'草稿保存失败');return {width:el('painting').width,height:el('painting').height,layers:Number(el('layer-count').textContent)};});
if(typeof fileChecks!=='undefined'&&fileChecks)await check('原生文件桥保存工程、PNG 与 JPEG',async()=>{await click('save');await waitFor(()=>el('tool-hint').textContent==='文件已保存','工程未保存');for(const format of ['png','jpeg']){await click('export');await choice('export-format',format);el('export-dialog').querySelector('[value="export"]').click();await idle();await waitFor(()=>el('tool-hint').textContent==='文件已保存',format+' 未保存');}return '原生文件桥和原子写入；烟测使用独立输出路径，不弹出系统保存面板';});
await check('全程无未处理运行错误',()=>{assert(!runtimeErrors.length,runtimeErrors.join('; '));});
document.querySelector('[data-brush="crayon"]').click();
return {listenerErrors:window.LUOYETestErrors||[],passed:checks.every(c=>c.passed),checks,viewport:{width:innerWidth,height:innerHeight},pointerMode:'synthetic DOM events; setPointerCapture replaced only during each test stroke'};
