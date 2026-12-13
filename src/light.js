(() => {
  'use strict';
  const clamp=(x,low=0,high=1)=>Math.max(low,Math.min(x,high));
  function ramp(a,b,x) {
    const v=clamp((x-a)/(b-a));
    return v*v*(3-2*v);
  }
  function analyze(frame) {
    const src=frame.data,w=frame.width,h=frame.height;
    const luma=new Float32Array(w*h), hist=new Int32Array(256);
    let edge=0,white=0,dr=0,dg=0,db=0;
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      const i=y*w+x,p=4*i;
      const r=src[p],g=src[p+1],b=src[p+2];
      const v=luma[i]=r*.213+g*.715+b*.072;
      if(x<.06*w||x>.94*w||y<.06*h||y>.94*h) {
        edge++;
        if(v>142 && v<247 && Math.max(r,g,b)-Math.min(r,g,b)<31){
          hist[v|0]++;white++;dr+=r-v;dg+=g-v;db+=b-v;
        }
      }
    }
    const evidence=ramp(.07,.27,white/edge);
    const cast=[dr,dg,db].map(c=>evidence*clamp(c/Math.max(1,white),-13,13));
    let whitePoint=205;
    if(white) {
      let count=0;
      for(let i=0;i<256;i++) if((count+=hist[i])>=.88*white){whitePoint=i;break;}
    }
    // Estimate broad light and texture without spatially averaging any output detail.
    const stride=w+1, sum=new Float64Array((w+1)*(h+1)),power=new Float64Array(sum.length);
    for(let y=0;y<h;y++){
      let row=0,rowPower=0;
      for(let x=0;x<w;x++){
        const v=luma[y*w+x],p=(y+1)*stride+x+1;
        sum[p]=sum[p-stride]+(row+=v);
        power[p]=power[p-stride]+(rowPower+=v*v);
      }
    }
    const r1=Math.max(2,Math.round(Math.min(w,h)*.008)), r2=r1*4;
    const offset=new Uint8ClampedArray(src.length);
    function avg(x,y,r,field){
      const l=Math.max(0,x-r),t=Math.max(0,y-r),right=Math.min(w,x+r+1),bottom=Math.min(h,y+r+1);
      return (field[bottom*stride+right]-field[bottom*stride+l]-field[t*stride+right]+field[t*stride+l])/((right-l)*(bottom-t));
    }
    // A highlight on pebbled leather is easy to mistake for white paper.
    // Check for a continuous, smooth area around it, including at the silhouette.
    const flat=new Float64Array(sum.length),guide=new Float32Array(w*h);
    // Derive the fill range from this photo's bright border. Preserve deep
    // contact shadows, then roll off the lift toward the lit tabletop.
    const floor=whitePoint*.14, shoulder=whitePoint*.42;
    const target=clamp(whitePoint+6,170,235);
    for(let y=0;y<h;y++){
      let row=0;
      for(let x=0;x<w;x++){
        const local=avg(x,y,r1,sum),q=(y+1)*stride+x+1;
        const variation=Math.sqrt(Math.max(0,avg(x,y,r1,power)-local*local));
        const p=4*(y*w+x),r=src[p],g=src[p+1],b=src[p+2];
        // Use smooth luminance for the amount of fill, but stop averaging
        // across object boundaries to avoid bright outlines and halos.
        guide[y*w+x]=local+(luma[y*w+x]-local)*ramp(5,22,variation);
        row+=ramp(floor,shoulder,local)*(1-ramp(3,9,variation))*(1-ramp(20,40,Math.max(r,g,b)-Math.min(r,g,b)));
        flat[q]=flat[q-stride]+row;
      }
    }
    // Start the fill only from well-lit, smooth areas at the frame edge.
    const table=new Uint8Array(w*h),queue=new Int32Array(w*h);
    let length=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x;
      if(guide[i]<floor||avg(x,y,r2,flat)<.055) continue;
      if((!x||!y||x===w-1||y===h-1)&&luma[i]>whitePoint*.66){
        table[i]=2;queue[length++]=i;
      }else table[i]=1;
    }
    const visit=i=>{if(table[i]===1){table[i]=2;queue[length++]=i;}};
    for(let n=0;n<length;n++){
      const i=queue[n];
      if(i%w)visit(i-1);
      if(i%w!==w-1)visit(i+1);
      if(i>=w)visit(i-w);
      if(i<w*(h-1))visit(i+w);
    }
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      const i=y*w+x,p=i*4;
      const v=luma[i], r=src[p],g=src[p+1],b=src[p+2];
      const broad=avg(x,y,r2,sum);
      const chroma=Math.max(r,g,b)-Math.min(r,g,b);
      const neutral=1-ramp(14,48,chroma);
      const key=guide[i];
      const surface=table[i]===2 ? evidence*ramp(floor,shoulder,key)
        *(1-ramp(22,48,chroma))
        *ramp(.055,.30,avg(x,y,r2,flat)) : 0;
      const fill=4+.98*v*Math.exp(-v/37);
      const bright=ramp(110,244,v);
      const sheen=bright*clamp((v-broad)/105)*neutral;
      const chromaShield=.56+.44*neutral;
      const adjusted=v+fill*chromaShield-14*bright-35*sheen;
      const ambient=target+.38*(key-whitePoint);
      const background=v+clamp(ambient-key,-14,65);
      const result=adjusted+surface*(background-adjusted);
      // Apply the estimated white balance only to likely neutral background.
      const factor=.5*surface*neutral*ramp(25,175,v);
      const delta=clamp(result-v,-Math.min(r,g,b),255-Math.max(r,g,b));
      // Encode a signed change centered on 128 in an opaque image. Only
      // this light field is scaled up, never the material or print.
      for(let k=0;k<3;k++)offset[p+k]=128+clamp(delta-cast[k]*factor,-src[p+k],255-src[p+k]);
      offset[p+3]=255;
    }
    return new ImageData(offset,w,h);
  }

  function field(source) {
    const scale=Math.min(1,1100/Math.max(source.width,source.height));
    const map=document.createElement('canvas');
    const w=map.width=Math.max(1,Math.round(source.width*scale));
    const h=map.height=Math.max(1,Math.round(source.height*scale));
    const ctx=map.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(source,0,0,w,h);
    ctx.putImageData(analyze(ctx.getImageData(0,0,w,h)),0,0);
    return map;
  }

  // Modify a fresh copy of the source before applying the cutout. Read back
  // only a short strip at a time to keep large camera exports practical.
  function apply(canvas,map,strength) {
    const {width:w,height:h}=canvas;
    const strip=document.createElement('canvas');
    const rows=Math.min(h,Math.max(1,Math.floor(524288/w)));
    strip.width=w;
    strip.height=rows;
    const sample=strip.getContext('2d',{willReadFrequently:true});
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const amount=strength/100;
    for(let y=0;y<h;y+=rows) {
      const n=Math.min(rows,h-y);
      sample.drawImage(map,0,-y,w,h);
      const offsets=sample.getImageData(0,0,w,n).data;
      const frame=ctx.getImageData(0,y,w,n),data=frame.data;
      for(let p=0;p<data.length;p+=4) {
        data[p]+=(offsets[p]-128)*amount;
        data[p+1]+=(offsets[p+1]-128)*amount;
        data[p+2]+=(offsets[p+2]-128)*amount;
      }
      ctx.putImageData(frame,0,y);
    }
    strip.width=strip.height=0;
  }

  window.naturalLight={field,apply};
})();
