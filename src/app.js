(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const icon = name => '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const pause = () => new Promise(resolve => setTimeout(resolve, 0));
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const colors = [
    ['White','#ffffff'], ['Transparent',null], ['Ivory','#faf7ee'], ['Sand','#ecdfcf'],
    ['Stone','#dedfe3'], ['Charcoal','#353941'], ['Blush','#fadce1'], ['Peach','#f8dec8'],
    ['Mint','#cfebe0'], ['Sky','#d4e5fd'], ['Lilac','#e2dcfa']
  ].map(([name,value])=>({name,value}));
  const custom = {name:'Custom',value:'#c5d6ff'};
  const stage = $('stage'), sheet = $('sheet'), original = $('before'), output = $('output');
  const photos = [];
  const defaults={bg:colors[0],removeBg:true,light:false,strength:85};
  let active, loaded, currentMask, settings=defaults, queue=Promise.resolve();
  let previewField, previewLit, previewStrength, sliderFrame;
  let viewId=0, timer, zoom=1, dx=0, dy=0, exporting=false;
  let editor, drag, pendingFrame, mode='erase';

  function toast(message) {
    $('toast').textContent=message;
    $('toast').hidden=false;
    clearTimeout(timer);
    timer=setTimeout(()=>{ $('toast').hidden=true; }, 3900);
  }
  function newCanvas(width,height) {
    const canvas=document.createElement('canvas');
    canvas.width=width;
    canvas.height=height;
    return canvas;
  }
  function free(canvas) {
    if(canvas) canvas.width=canvas.height=0;
  }
  function resize(canvas,w,h) {
    if (canvas.width!==w) canvas.width=w;
    if (canvas.height!==h) canvas.height=h;
  }
  function copyPhoto(image,target,w,h) {
    resize(target,w,h);
    const ctx=target.getContext('2d',{willReadFrequently:true});
    ctx.clearRect(0,0,w,h);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,0,0,w,h);
  }
  async function decode(src) {
    const img=new Image();
    const url=URL.createObjectURL(src);
    try {
      img.src=url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // On a neutral backdrop a single vivid item may cast a stronger outline
  // than its own thin straps. Only trust color if the model and scene agree.
  function refineColor(d,w,h,alpha) {
    if(w<64 || h<64) return alpha;
    const step=Math.max(1,Math.floor(Math.sqrt(w*h/40000)));
    let bg=0,brightness=0,neutral=0,light=0,chroma=0,fg=0,vivid=0,xx=0,yy=0;
    for(let y=0;y<h;y+=step) for(let x=0;x<w;x+=step) {
      const i=y*w+x,r=d[i*4],g=d[i*4+1],b=d[i*4+2];
      const high=Math.max(r,g,b),c=high-Math.min(r,g,b);
      if(alpha[i]<40) {
        bg++; brightness+=high;
        if(c<=34) { neutral++; chroma+=c; }
        if(high>110) light++;
      } else if(alpha[i]>215) {
        fg++;
        if(c>35 && c>high*.38) {
          // A circular mean of hue rejects multi-color prints of any hue.
          const u=2*r-g-b,v=Math.sqrt(3)*(g-b),length=Math.sqrt(u*u+v*v);
          xx+=u/length; yy+=v/length; vivid++;
        }
      }
    }
    const coherence=Math.hypot(xx,yy);
    if(!fg || !bg || fg<bg*.05 || bg<fg*.25 || neutral<bg*.96 || light<bg*.65 ||
      vivid<fg*.82 || coherence<vivid*.985) return alpha;

    const limit=10+.46*chroma/neutral;
    function score(i) {
      const r=d[4*i],g=d[4*i+1],b=d[4*i+2];
      const high=Math.max(r,g,b);
      return high-Math.min(r,g,b)-.13*high-limit;
    }
    // Cap connected-component work for large camera photos. Sample the full
    // resolution image again at the actual edges after choosing components.
    const block=Math.ceil(Math.sqrt(w*h/2000000)),cols=Math.ceil(w/block);
    const n=cols*Math.ceil(h/block),mid=block>>1;
    const map=new Uint8Array(n),queue=new Int32Array(n);
    function pixel(i) {
      if(block===1) return i;
      const x=Math.min(w-1,(i%cols)*block+mid);
      const y=Math.min(h-1,Math.floor(i/cols)*block+mid);
      return y*w+x;
    }
    for(let i=0;i<n;i++) map[i]=+(score(pixel(i))>0);
    // Keep colored regions connected to the subject. Preserve highlights
    // and print inside the material, including shiny hardware.
    for(let seed=0;seed<n;seed++) {
      if(map[seed]>1) continue;
      const color=map[seed];
      let total=0,support=0,edge=false,solid=0;
      function push(i) {
        if(map[i]!==color) return;
        map[i]=2;
        queue[total++]=i;
        const p=pixel(i);
        support+=alpha[p];
        if(color && score(p)>12) solid++;
      }
      push(seed);
      for(let j=0;j<total;j++) {
        const i=queue[j],x=i%cols;
        if(!x||x===cols-1||i<cols||i>=n-cols) edge=true;
        if(x) push(i-1);
        if(x<cols-1) push(i+1);
        if(i>=cols) push(i-cols);
        if(i<n-cols) push(i+cols);
      }
      const keep=color?(total>3 && support>28*total && solid>total*.1):(!edge && (total<n*.00005||support>225*total));
      if(keep) for(let j=0;j<total;j++) map[queue[j]]=3;
    }
    let add=0,remove=0,mass=0,nonShadow=0;
    const surface=brightness/bg;
    for(let i=0;i<n;i++) {
      map[i]-=2;
      const p=pixel(i);
      if(alpha[p]>128) {
        mass++;
        if(!map[i]) {
          remove++;
          const high=Math.max(d[p*4],d[p*4+1],d[p*4+2]);
          if(high>surface*.96 || high<surface*.12) nonShadow++;
        }
      } else if(map[i]) add++;
    }
    // Stay with the original segmentation if little is recovered or if
    // switching to color would substantially change the subject.
    if(!mass || add>mass*.18 || remove>mass*.17 || add<mass*.005 || nonShadow>mass*.015) return alpha;
    function row(i,left,right) {
      return +(score(i-left)>0)+2*(score(i)>0)+(score(i+right)>0);
    }
    for(let i=0;i<n;i++) {
      const col=i%cols,l=+(col>0),r=+(col<cols-1);
      const t=i<cols?i:i-cols,b=i>=n-cols?i:i+cols;
      const vote=map[t-l]+2*map[t]+map[t+r]+2*map[i-l]+4*map[i]+2*map[i+r]+map[b-l]+2*map[b]+map[b+r];
      const y0=Math.floor(i/cols)*block,x0=col*block;
      for(let y=y0;y<Math.min(y0+block,h);y++) {
        const end=y*w+Math.min(x0+block,w);
        for(let p=y*w+x0;p<end;p++) {
          if(vote===0||vote===16) { alpha[p]=map[i]*255; continue; }
          let count=vote;
          if(block>1) {
            const left=+(p%w>0),right=+(p%w<w-1);
            count=row(y?p-w:p,left,right)+2*row(p,left,right)+row(y<h-1?p+w:p,left,right);
          }
          alpha[p]=127.5+19*(count-8)+Math.max(-55,Math.min(55,score(p)*4));
        }
      }
    }
    return alpha;
  }

  // The model supplies only opacity. Source RGB comes directly from the decoded photo.
  async function findSubject(canvas,photo) {
    const {width:w,height:h}=canvas;
    const read=()=>canvas.getContext('2d').getImageData(0,0,w,h).data;
    let pixels=read();
    let clear=0;
    photo.transparent=false;
    for(let i=3;i<pixels.length;i+=4) {
      if(pixels[i]!==255) photo.transparent=true;
      if(!pixels[i]) clear++;
    }
    if(clear>w*h*0.025) return new Uint8ClampedArray(w*h).fill(255);
    const mask=window.woodMask(pixels,w,h);
    if(mask) return mask;
    if (!window.segmentItem && document.readyState!=='complete') {
      await new Promise(resolve=>window.addEventListener('load',resolve,{once:true}));
    }
    // Do not retain two full-resolution RGB buffers during inference.
    if(w*h>2000000) pixels=null;
    const alpha=await window.segmentItem(canvas);
    return photo.transparent ? alpha : refineColor(pixels ?? read(),w,h,alpha);
  }
  function brushPath(canvas,stroke,from=0) {
    const ctx=canvas.getContext('2d');
    const {points,width,tool}=stroke;
    ctx.save();
    ctx.globalCompositeOperation=tool==='restore'?'source-over':'destination-out';
    ctx.lineWidth=width; ctx.lineCap=ctx.lineJoin='round';
    ctx.beginPath();
    if(points.length===1) {
      ctx.arc(...points[0],width/2,0,Math.PI*2);
      ctx.fill();
    } else {
      ctx.moveTo(...points[from]);
      for (let i=from+1;i<points.length;i++) ctx.lineTo(...points[i]);
      ctx.stroke();
    }
    ctx.restore();
  }
  function makeMask(photo,strokes=photo.strokes) {
    const {w,h,alpha}=photo, canvas=newCanvas(w,h);
    const ctx=canvas.getContext('2d');
    const rows=Math.min(h,Math.max(1,Math.floor(524288/w)));
    const mask=ctx.createImageData(w,rows);
    for(let y=0;y<h;y+=rows) {
      const count=Math.min(rows,h-y)*w;
      for(let i=0;i<count;i++) mask.data[i*4+3]=alpha[y*w+i];
      ctx.putImageData(mask,0,y);
    }
    for(const stroke of strokes) brushPath(canvas,stroke);
    return canvas;
  }
  function paintBackground(ctx,bg,w,h) {
    if(bg.image) {
      const image=bg.image, scale=Math.max(w/image.width,h/image.height);
      const width=image.width*scale,height=image.height*scale;
      ctx.drawImage(image,(w-width)/2,(h-height)/2,width,height);
    } else if(bg.value) {
      ctx.fillStyle=bg.value;
      ctx.fillRect(0,0,w,h);
    }
  }
  function transparent(photo) {
    return photo.removeBg ? photo.bg.name==='Transparent' : photo.transparent;
  }
  function composite(canvas,source,mask,photo,field) {
    const w=canvas.width,h=canvas.height,ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.save();
    ctx.clearRect(0,0,w,h);
    ctx.drawImage(source,0,0,w,h);
    if(field) window.naturalLight.apply(canvas,field,photo.strength);
    if(photo.removeBg && mask) {
      ctx.globalCompositeOperation='destination-in';
      ctx.drawImage(mask,0,0,w,h);
      ctx.globalCompositeOperation='destination-over';
      paintBackground(ctx,photo.bg,w,h);
    }
    ctx.restore();
  }
  function resetLighting() {
    free(previewField);
    free(previewLit);
    previewField=previewLit=previewStrength=null;
  }
  function paintPreview() {
    if(loaded!==active || !active || !currentMask) return;
    let source=original;
    if(active.light && active.strength) {
      previewField ??= window.naturalLight.field(original);
      // Reusing the lit source keeps brush strokes and palette changes instant.
      if(previewStrength!==active.strength) {
        previewLit ??= newCanvas(original.width,original.height);
        copyPhoto(original,previewLit,original.width,original.height);
        window.naturalLight.apply(previewLit,previewField,active.strength);
        previewStrength=active.strength;
      }
      source=previewLit;
    }
    composite(output,source,currentMask,active);
  }
  function updateThumbnail(photo,img,mask) {
    const scale=Math.min(1,180/Math.max(photo.w,photo.h));
    const w=Math.max(1,Math.round(photo.w*scale)),h=Math.max(1,Math.round(photo.h*scale));
    copyPhoto(img,photo.mini,w,h);
    photo.miniMask ??= newCanvas(w,h);
    copyPhoto(mask,photo.miniMask,w,h);
    resize(photo.tile.querySelector('canvas'),w,h);
    drawThumbnail(photo);
  }
  function drawThumbnail(photo) {
    const dest=photo.tile.querySelector('canvas');
    dest.classList.toggle('checks',!!transparent(photo));
    const lit=photo.light && photo.strength;
    if(lit) photo.miniField ??= window.naturalLight.field(photo.mini);
    composite(dest,photo.mini,photo.miniMask,photo,lit && photo.miniField);
  }
  function showPhoto(photo,img) {
    free(currentMask);
    currentMask=makeMask(photo);
    loaded=photo;
    const {w,h}=photo;
    // Only the on-screen view is bounded. The mask and export retain every source pixel.
    const scale=Math.min(1,1920/Math.max(w,h));
    const pw=Math.max(1,Math.round(w*scale)),ph=Math.max(1,Math.round(h*scale));
    copyPhoto(img,original,pw,ph);
    resize(output,pw,ph);
    paintPreview();
    $('dims').textContent=w+' × '+h+' px';
    sheet.hidden=false;
    fit();
    update();
  }
  async function processPhoto(photo) {
    let source;
    try {
      if(!photos.includes(photo)) return;
      const image=await decode(photo.file);
      if(!photos.includes(photo)) return;
      const w=photo.w=image.naturalWidth,h=photo.h=image.naturalHeight;
      if(w*h>33554432 || Math.max(w,h)>16384) throw new RangeError();
      source=newCanvas(w,h);
      copyPhoto(image,source,w,h);
      try {
        photo.alpha=await findSubject(source,photo);
      } catch(error) {
        console.warn('Automatic cutout unavailable',error);
        photo.alpha=new Uint8ClampedArray(w*h).fill(255);
        photo.warning=true;
      }
      if(!photos.includes(photo)) return;
      if(active===photo) {
        showPhoto(photo,source);
        updateThumbnail(photo,source,currentMask);
      } else {
        const mask=makeMask(photo);
        updateThumbnail(photo,source,mask);
        free(mask);
      }
      photo.tile.querySelector('.spinner').remove();
    } catch(error) {
      if(photos.includes(photo)) {
        removePhoto(photo);
        toast(error instanceof RangeError ? 'Photo too large. Try a smaller copy.' : 'Unable to open this photo. Try a JPG, PNG or WebP file.');
      }
    } finally {
      free(source);
      update();
      await pause();
    }
  }
  function makeTile(photo) {
    const container=document.createElement('div');
    container.className='tile';
    container.innerHTML='<button class="thumb"><canvas></canvas><span class="spinner"></span></button><button class="x">'+icon('X')+'</button>';
    const thumb=container.querySelector('.thumb');
    thumb.onclick=()=>selectPhoto(photo);
    container.querySelector('.x').onclick=()=>removePhoto(photo);
    photo.tile=container;
    $('strip').insertBefore(container,more);
  }
  const more=document.createElement('button');
  more.className='more'; more.title='Add photos'; more.setAttribute('aria-label','Add photos');
  more.innerHTML=icon('Plus');
  $('strip').append(more);

  function addPhotos(files) {
    const batch=Array.from(files).filter(f=>f?.type?.startsWith('image/') && f.type!=='image/svg+xml');
    if(!batch.length) return toast('Choose a JPG, PNG or WebP photo.');
    if(editor) finishEdit(true);
    const start=photos.length;
    for(const file of batch) {
      const photo={file,...($('all').checked ? settings : defaults),strokes:[],mini:newCanvas(1,1)};
      photos.push(photo);
      makeTile(photo);
      queue=queue.then(()=>processPhoto(photo));
    }
    selectPhoto(photos[start]);
  }
  async function selectPhoto(photo) {
    if(!photo || editor || !photos.includes(photo)) return;
    const token=++viewId;
    resetLighting();
    active=photo;
    loaded=null;
    drag=null;
    resetZoom();
    compare(false);
    sheet.hidden=true;
    $('dims').textContent='';
    update();
    const tile=photo.tile,strip=$('strip');
    const bounds=tile.getBoundingClientRect(),outer=strip.getBoundingClientRect();
    if(bounds.left<outer.left+4) strip.scrollLeft-=outer.left-bounds.left+6;
    if(bounds.right>outer.right-4) strip.scrollLeft+=bounds.right-outer.right+6;
    if(!photo.alpha) return;
    try {
      const img=await decode(photo.file);
      if(token===viewId) showPhoto(photo,img);
    } catch {
      if(token===viewId) { removePhoto(photo); toast('Unable to open this photo.'); }
    }
  }
  function removePhoto(photo) {
    const i=photos.indexOf(photo);
    if((editor && photo===active) || i<0) return;
    photos.splice(i,1);
    photo.tile.remove();
    if(!photos.length) clearAll();
    else if(photo===active) selectPhoto(photos[Math.min(i,photos.length-1)]);
    else update();
  }
  function clearAll() {
    viewId++;
    for(const photo of photos) photo.tile.remove();
    photos.length=0;
    active=loaded=null;
    preferredFormat='png';
    settings=defaults;
    resetLighting();
    $('all').checked=true;
    $('format').value='png';
    free(currentMask);free(original);free(output);
    currentMask=null;
    expand(false);
    update();
  }
  function step(direction) {
    if(!photos.length || editor) return;
    selectPhoto(photos[(photos.indexOf(active)+direction+photos.length)%photos.length]);
  }
  function update() {
    const n=photos.length, ready=active && loaded===active;
    $('workspace').hidden=!n;
    $('empty').hidden=!!n;
    $('add').disabled=!!editor;
    $('strip').inert=!!editor;
    $('clear').disabled=!!editor;
    if(!active) return;
    $('controls').hidden=!!editor;
    $('brushes').hidden=!editor;
    $('prev').hidden=$('next').hidden=n<2||!!editor||zoom>1;
    $('compare').disabled=!ready;
    $('refine').disabled=!ready||!active.removeBg;
    $('remove-bg').checked=active.removeBg;
    $('bg-options').hidden=!active.removeBg;
    $('light').checked=active.light;
    $('brightness').hidden=!active.light;
    $('strength').value=active.strength;
    $('strength-label').textContent=active.strength+'%';
    $('processing').hidden=!!ready;
    $('warning').hidden=!active.removeBg||!active.warning||!ready||!!editor;
    $('download').disabled=!ready||exporting;
    $('batch').disabled=exporting||photos.some(p=>!p.alpha);
    $('batch').hidden=n<=1;
    if(!exporting) $('batch').querySelector('span').textContent='Download all ('+n+')';
    photos.forEach((photo,i)=>{
      const thumb=photo.tile.querySelector('.thumb');
      thumb.setAttribute('aria-current',photo===active);
      thumb.setAttribute('aria-label','Photo '+(i+1));
      photo.tile.querySelector('.x').setAttribute('aria-label','Remove photo '+(i+1));
    });
    const png=transparent(active);
    $('format').disabled=!!png;
    $('format').value=png?'png':preferredFormat;
    $('png-note').hidden=!photos.some(transparent);
    $('selection').textContent=active.removeBg?active.bg.name:'Original';
    document.querySelectorAll('.swatch').forEach(el=>el.setAttribute('aria-pressed',el.dataset.name===active.bg.name));
    if(active.bg.name==='Custom') $('custom').value=active.bg.value;
    $('upload').classList.toggle('chosen',!!active.bg.image);
    if(editor) {
      $('undo').disabled=!editor.undo.length;
      $('redo').disabled=!editor.redo.length;
      $('reset').disabled=!editor.paths.length;
    }
  }
  let preferredFormat='png';
  $('format').onchange=()=>{ preferredFormat=$('format').value; };
  function applySettings(changes,sliding=false) {
    if(!active || editor) return;
    const applyAll=$('all').checked;
    if(applyAll) settings={...settings,...changes};
    const targets=applyAll?photos:[active];
    for(const p of targets) Object.assign(p,changes);
    const render=()=>{
      sliderFrame=null;
      paintPreview();
      for(const p of targets) if(p.alpha) drawThumbnail(p);
    };
    if(sliding) {
      $('strength-label').textContent=active.strength+'%';
      if(!sliderFrame) sliderFrame=requestAnimationFrame(render);
    } else {
      if(sliderFrame) cancelAnimationFrame(sliderFrame);
      render();
      update();
    }
  }
  function chooseBackground(bg) { applySettings({bg}); }
  $('light').onchange=e=>applySettings({light:e.target.checked});
  $('remove-bg').onchange=e=>applySettings({removeBg:e.target.checked});
  $('strength').oninput=e=>applySettings({strength:+e.target.value},true);
  for(const color of [...colors,custom]) {
    const customColor=color===custom;
    const swatch=document.createElement(customColor?'label':'button');
    swatch.className='swatch';
    swatch.title=color.name;
    swatch.dataset.name=color.name;
    swatch.setAttribute('aria-label',color.name);
    if(customColor) {
      swatch.classList.add('spectrum');
      swatch.innerHTML=icon('Pipette')+'<input type="color" aria-label="Custom color" id="custom" value="'+custom.value+'">';
      const picker=swatch.querySelector('input');
      picker.oninput=picker.onchange=()=>chooseBackground({name:'Custom',value:picker.value});
    } else {
      if(color.value) swatch.style.backgroundColor=color.value;
      else swatch.classList.add('checks');
      swatch.innerHTML=icon('Check');
      if(color.name==='Charcoal') swatch.firstChild.style.color='white';
      swatch.onclick=()=>chooseBackground(color);
    }
    $('palette').append(swatch);
  }
  $('all').onchange=()=>{
    if($('all').checked && active) {
      const {bg,removeBg,light,strength}=active;
      applySettings({bg,removeBg,light,strength});
    }
  };
  $('upload').onclick=()=>$('backdrop').click();
  $('backdrop').onchange=async e=>{
    const file=e.target.files[0];
    e.target.value='';
    if(!file) return;
    try {
      if(file.type==='image/svg+xml') throw new Error();
      const image=await decode(file);
      chooseBackground({name:'Photo',image});
    } catch {toast('Choose a JPG, PNG or WebP background.');}
  };

  // Canvas sizing is independent of the exported dimensions.
  function fit() {
    if(!active?.w || !stage.clientWidth) return;
    const air=parseFloat(getComputedStyle(stage).getPropertyValue('--air'));
    const w=stage.clientWidth,h=stage.clientHeight;
    const ratio=Math.min((w-2*air)/active.w,(h-2*air)/active.h)*zoom;
    const width=ratio*active.w,height=ratio*active.h;
    const border=zoom>1 ? 50 : 0;
    const mx=Math.max(0,(width-w)/2+border),my=Math.max(0,(height-h)/2+border);
    dx=clamp(dx,-mx,mx); dy=clamp(dy,-my,my);
    Object.assign(sheet.style,{
      width:width+'px',height:height+'px',
      left:(w/2+dx)+'px',top:(h/2+dy)+'px'
    });
    $('scale').textContent=Math.round(zoom*100)+'%';
    $('minus').disabled=zoom<=0.5;
    $('plus').disabled=zoom>=6;
    const drawing=editor&&mode!=='move'&&$('comparison').hidden;
    stage.classList.toggle('draw',!!drawing);
    stage.classList.toggle('pan',!drawing&&zoom>1&&$('comparison').hidden);
    $('prev').hidden=$('next').hidden=photos.length===1||!!editor||zoom>1;
  }
  new ResizeObserver(fit).observe(stage);
  function resetZoom() { zoom=1; dx=dy=0; fit(); }
  function changeZoom(delta) {
    const next=clamp(zoom+delta,0.5,6);
    dx*=next/zoom; dy*=next/zoom; zoom=next;
    fit();
  }
  $('plus').onclick=()=>changeZoom(zoom<2?0.25:0.5);
  $('minus').onclick=()=>changeZoom(zoom<=2?-0.25:-0.5);
  $('scale').onclick=resetZoom;
  function expand(on) {
    stage.classList.toggle('expanded',on);
    const btn=$('expand');
    btn.title=on?'Exit full screen':'Expand preview';
    btn.setAttribute('aria-label',btn.title);
    btn.innerHTML=icon(on?'Minimize':'Maximize');
    $('controls').inert=on||exporting;
    $('brushes').inert=on;
    document.querySelector('.head').inert=document.querySelector('.titlebar').inert=on;
    document.querySelector('.film').inert=on;
    resetZoom();
  }
  $('expand').onclick=()=>expand(!stage.classList.contains('expanded'));
  function compare(on) {
    $('comparison').hidden=!on;
    $('compare').setAttribute('aria-pressed',String(on));
    $('split').value=50;
    $('comparison').style.setProperty('--split','50%');
    if(on) resetZoom();
    fit();
  }
  $('split').oninput=e=>$('comparison').style.setProperty('--split',e.target.value+'%');
  $('compare').onclick=()=>compare($('comparison').hidden);
  $('next').onclick=()=>step(1);
  $('prev').onclick=()=>step(-1);

  // Edits are saved as brush paths in source coordinates for lossless undo and export.
  function setTool(tool) {
    mode=tool;
    document.querySelectorAll('[data-tool]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tool===tool)));
    $('cursor').hidden=true;
    fit();
  }
  document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));
  $('refine').onclick=()=>{
    editor={paths:active.strokes.slice(),undo:[],redo:[]};
    compare(false);
    setTool('erase');
    update();
    if(window.innerWidth<=860) stage.scrollIntoView({block:'start'});
  };
  function redrawMask() {
    free(currentMask);
    currentMask=makeMask(active,editor?.paths);
    paintPreview();
    update();
  }
  function finishEdit(save) {
    if(!editor) return;
    if(save) {
      active.strokes=editor.paths;
      if(active.strokes.length) active.warning=false;
      updateThumbnail(active,original,currentMask);
    }
    editor=drag=null;
    $('cursor').hidden=true;
    compare(false);
    resetZoom();
    redrawMask();
  }
  $('cancel').onclick=()=>finishEdit(false);
  $('done').onclick=()=>finishEdit(true);
  $('size').oninput=e=>$('size-label').textContent=e.target.value+' px';
  function remember() {
    editor.undo.push(editor.paths.slice());
    editor.redo=[];
  }
  function rewind(previous,next) {
    if(!editor?.[previous].length || drag) return;
    editor[next].push(editor.paths);
    editor.paths=editor[previous].pop().slice();
    redrawMask();
  }
  $('undo').onclick=()=>rewind('undo','redo');
  $('redo').onclick=()=>rewind('redo','undo');
  $('reset').onclick=()=>{remember();editor.paths=[];redrawMask();};
  function position(e) {
    const r=sheet.getBoundingClientRect();
    const x=e.clientX-r.left,y=e.clientY-r.top;
    const cursor=$('cursor');
    cursor.hidden=e.pointerType==='touch';
    Object.assign(cursor.style,{left:x+'px',top:y+'px',width:$('size').value+'px',height:$('size').value+'px'});
    return [x*active.w/r.width,y*active.h/r.height];
  }
  sheet.onpointerdown=e=>{
    if(!active||!$('comparison').hidden||drag||e.button!==0) return;
    const pointer=e.pointerId;
    if(stage.classList.contains('draw')) {
      remember();
      const stroke={tool:mode,width:+$('size').value*active.w/sheet.getBoundingClientRect().width,points:[position(e)]};
      editor.paths.push(stroke);
      drag={pointer,stroke};
      brushPath(currentMask,stroke);
      paintPreview();
    } else if(zoom>1) drag={pointer,x:e.clientX-dx,y:e.clientY-dy};
    else return;
    sheet.setPointerCapture(pointer);
  };
  sheet.onpointermove=e=>{
    if(drag && drag.pointer!==e.pointerId) return;
    if(stage.classList.contains('draw')) {
      const point=position(e);
      if(!drag?.stroke) return;
      const stroke=drag.stroke;
      stroke.points.push(point);
      brushPath(currentMask,stroke,stroke.points.length-2);
      if(!pendingFrame) pendingFrame=requestAnimationFrame(()=>{pendingFrame=null;paintPreview();});
    } else if(drag && !drag.stroke) {
      dx=e.clientX-drag.x; dy=e.clientY-drag.y; fit();
    }
  };
  sheet.onpointerup=sheet.onpointercancel=sheet.onlostpointercapture=e=>{
    if(drag?.pointer===e.pointerId) {
      const drawing=drag.stroke;
      drag=null;
      if(drawing) redrawMask();
    }
  };
  sheet.onpointerleave=()=>{ $('cursor').hidden=true; };

  // Downloads are created locally. ZIP entries are already compressed PNG or JPEG files.
  function encode(canvas,type) {
    return new Promise((resolve,reject)=>canvas.toBlob(
      blob=>blob?resolve(blob):reject(new Error('Image export failed')),
      type==='jpg'?'image/jpeg':'image/png',0.98
    ));
  }
  async function renderFile(photo,index) {
    const img=await decode(photo.file);
    const mask=photo.removeBg?makeMask(photo):null, final=newCanvas(photo.w,photo.h);
    const type=transparent(photo)?'png':preferredFormat;
    let field;
    try {
      if(photo.light && photo.strength) field=window.naturalLight.field(img);
      composite(final,img,mask,photo,field);
      const blob=await encode(final,type);
      return {blob,name:'photo-'+String(index+1).padStart(2,'0')+'.'+type};
    } finally { free(field);free(mask);free(final); }
  }
  function save(blob,name) {
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download=name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  }
  async function download(batch) {
    if(exporting || editor || !active) return;
    exporting=true;
    const entries=(batch?photos:[active]).map(p=>({...p,index:photos.indexOf(p)}));
    update();
    $('controls').inert=true;
    try {
      if(batch) {
        const archive=new JSZip();
        for(const entry of entries) {
          $('batch').querySelector('span').textContent='Preparing '+(entry.index+1)+' of '+entries.length+'…';
          const {blob,name}=await renderFile(entry,entry.index);
          archive.file(name,blob);
        }
        const file=await archive.generateAsync({type:'blob'});
        save(file,'Peel-photos.zip');
      } else {
        const {blob,name}=await renderFile(entries[0],entries[0].index);
        save(blob,name);
      }
    } catch {toast('Could not save this download. Try fewer photos or download one at a time.');}
    finally {exporting=false;$('controls').inert=stage.classList.contains('expanded');update();}
  }
  $('download').onclick=()=>download(false);
  $('batch').onclick=()=>download(true);
  $('add').onclick=$('choose').onclick=more.onclick=()=>$('files').click();
  $('files').onchange=e=>{
    if(e.target.files.length) addPhotos(e.target.files);
    e.target.value='';
  };
  $('help').onclick=()=>$('instructions').showModal();
  $('clear').onclick=()=>$('confirm').showModal();
  $('confirm-clear').onclick=()=>{ $('confirm').close(); clearAll(); };
  for(const button of document.querySelectorAll('.close')) button.onclick=()=>button.closest('dialog').close();
  document.addEventListener('keydown',e=>{
    if(document.querySelector('dialog[open]')) return;
    if(e.key==='Escape') {
      if(stage.classList.contains('expanded')) expand(false);
      else if(!$('comparison').hidden) compare(false);
      else if(editor) finishEdit(false);
    }
    if(!active || e.target.matches('input,select')) return;
    if(editor && (e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='z') {
      e.preventDefault();
      $(e.shiftKey?'redo':'undo').click();
    }
    if(e.key==='ArrowRight') step(1);
    if(e.key==='ArrowLeft') step(-1);
  });
  const hasFiles=e=>e.dataTransfer.types.includes('Files');
  document.addEventListener('dragover',e=>{
    if(!hasFiles(e)) return;
    e.preventDefault();
    $('drop').hidden=false;
  });
  document.addEventListener('dragleave',e=>{ if(!e.relatedTarget) $('drop').hidden=true; });
  document.addEventListener('drop',e=>{
    if(!hasFiles(e)) return;
    e.preventDefault();$('drop').hidden=true;
    if(!document.querySelector('dialog[open]')) addPhotos(e.dataTransfer.files);
  });
  document.addEventListener('paste',e=>{
    if(e.clipboardData.files.length && !document.querySelector('dialog[open]')) addPhotos(e.clipboardData.files);
  });
  document.addEventListener('peel-demo',e=>addPhotos([e.detail]));
  update();
})();
