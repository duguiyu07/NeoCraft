const MB=1024*1024;

export async function animatedUpload(file:File){
  const bytes=new Uint8Array(await file.slice(0,21).arrayBuffer());
  const tag=(offset:number)=>String.fromCharCode(...bytes.slice(offset,offset+4));
  if(tag(0)==='\x89PNG'){
    // APNG places acTL before the first image data chunk, sometimes after a large color profile.
    for(let offset=8;offset+8<=file.size;){
      const header=new DataView(await file.slice(offset,offset+8).arrayBuffer());
      const type=header.getUint32(4);
      if(type===0x6163544c)return true; // acTL
      if(type===0x49444154||type===0x49454e44)return false; // IDAT / IEND
      offset+=header.getUint32(0)+12;
    }
  }
  return tag(0).startsWith('GIF') || (tag(8)==='WEBP' && tag(12)==='VP8X' && Boolean(bytes[20]&2));
}

// Avoid sending the original large camera file. Animated formats must never pass through a still canvas.
export async function prepareImage(file:File){
  if(file.size<=8*MB)return file;
  if(await animatedUpload(file)){
    if(file.size>32*MB)throw Error('动图不能超过 32 MB，请缩短动画');
    return file;
  }
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))return file;
  const image=await createImageBitmap(file);
  try{
    const scale=Math.min(1,1440/Math.max(image.width,image.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.width*scale));
    canvas.height=Math.max(1,Math.round(image.height*scale));
    const ctx=canvas.getContext('2d');
    if(!ctx)throw Error('无法压缩图片，请更换浏览器重试');
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/webp',.9));
    if(!blob)throw Error('图片压缩失败，请重试');
    return new File([blob],blob.type==='image/webp'?'image.webp':'image.png',{type:blob.type});
  }finally{image.close();}
}
