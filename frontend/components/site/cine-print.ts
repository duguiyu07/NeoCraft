export type Craft = {name:string; english:string; region:string; explanation:string;
  longitude:number; latitude:number; sources:string[]};
export type Card = {title:string; reason:string; edition:number; crafts:Craft[];
  credits:{name:string; role:string; englishRole:string; caption:string; picture:boolean}[]};
export type Listing = {id:string; title:string; authors:string[]; crafts:Craft[]; publishedAt:number};

const ink='#173854', paper='#fffaf0', rust='#963b27';
export async function drawCard(card:Card,urls:string[]) {
  const images = await Promise.all(card.credits.map(async (credit,i)=>{
    if (!credit.picture) return null;
    const image = new Image();
    image.src=urls[i];
    await image.decode();
    return image;
  }));
  const canvas=document.createElement('canvas');
  canvas.width=1600;
  const ctx=canvas.getContext('2d')!;
  const family='"Microsoft YaHei","PingFang SC",sans-serif';
  function text(value:string,x:number,y:number,width:number,size:number,color=ink,bold=false) {
    ctx.font=(bold?'bold ':'')+size+'px '+family;
    ctx.fillStyle=color;
    let line='';
    const step=Math.round(size*1.52);
    for (const token of value.replace(/\s+/g,' ').match(/[a-zA-Z0-9]+\s?|./gu)??[]) {
      for (const word of ctx.measureText(token).width>width ? Array.from(token) : [token]) {
        if (line && ctx.measureText(line+word).width>width) {
          ctx.fillText(line,x,y);y+=step;line='';
        }
        line+=word;
      }
    }
    ctx.fillText(line,x,y);
    return y+step;
  }
  // Measure first so a long contribution never runs into the footer.
  function paint() {
    ctx.textBaseline='top';
    ctx.fillStyle=paper;ctx.fillRect(0,0,1600,canvas.height);
    ctx.fillStyle=ink;ctx.fillRect(0,0,1600,310);
    ctx.save();ctx.beginPath();ctx.rect(1200,0,400,310);ctx.clip();
    ctx.lineWidth=3;ctx.strokeStyle='#d6be8780';
    for(let row=0;row<6;row++) for(let col=0;col<5;col++) for(let r=9;r<=60;r+=10) {
      ctx.beginPath();ctx.arc(1200+col*120+row%2*60,70*row,r,Math.PI,2*Math.PI);ctx.stroke();
    }
    ctx.restore();
    text('NEOCRAFT     /     CINE                                    工艺对读     ·     TEXTILE STUDIES',80,42,1120,25,'#eac994',true);
    text(card.title,80,112,1440,62,paper,true);
    text(card.crafts.map(c=>c.english).join('   ×   '),80,220,1400,34,paper);
    let y=text(card.reason,80,360,1440,36,ink,true)+15;
    y=Math.max(...card.crafts.map((craft,i)=>{
      const w=card.crafts.length===1?1440:684;
      const x=80+i*756;
      const top=text(craft.region+'   /   '+craft.english,x,y,w,26,rust,true);
      return text(craft.explanation,x,top+8,w,29);
    }))+42;
    ctx.fillStyle='#d1c5b2';ctx.fillRect(80,y,1440,2);
    y=text('共同创作    /    CO-CREATED BY',80,y+38,1440,26,rust,true)+18;
    const bottom=Math.max(...card.credits.map((author,i)=>{
      const x=80+i*756;
      let top=text(author.name,x,y,684,39,ink,true);
      top=text(author.role,x,top,684,27);
      top=text(author.englishRole,x,top,684,26,rust)+18;
      const pic=images[i];
      if(pic){
        const scale=Math.min(684/pic.width,420/pic.height);
        ctx.drawImage(pic,x,top,pic.width*scale,pic.height*scale);
        top+=pic.height*scale+22;
      }
      return text(author.caption,x,top,684,31);
    }));
    ctx.fillStyle='#d1c5b2';ctx.fillRect(80,bottom+25,1440,2);
    const sources=card.crafts.flatMap(c=>c.sources.map(url=>new URL(url).hostname.replace(/^www\./,'')));
    const end=text('资料来源    /    SOURCES     '+[...new Set(sources)].join('    ·    '),80,bottom+60,1190,23);
    text('版次   '+card.edition,1340,bottom+60,180,24,rust,true);
    return end+50;
  }
  canvas.height=paint();
  paint();
  return canvas;
}

function encode(canvas:HTMLCanvasElement,type:string) {
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('无法生成文件')),type,.96));
}

// Single-page PDF with an embedded sRGB JPEG. All offsets are bytes, not JS string lengths.
export async function exportCard(canvas:HTMLCanvasElement,format:'PNG'|'PDF') {
  if(format==='PNG') return encode(canvas,'image/png');
  const jpeg=await encode(canvas,'image/jpeg');
  const h=Math.round(600*canvas.height/canvas.width);
  const stream='q\n600 0 0 '+h+' 0 0 cm\n/Artwork Do\nQ\n';
  const chunks:Blob[]=[];
  const offsets:number[]=[];
  let size=0;
  function add(data:string|Blob){
    const chunk=new Blob([data]);chunks.push(chunk);size+=chunk.size;
  }
  function object(n:number,body:string) {
    offsets.push(size);add(n+' 0 obj\n'+body+'\nendobj\n');
  }
  add('%PDF-1.4\n%âãÏÓ\n');
  object(1,'<< /Type /Catalog /Pages 2 0 R >>');
  object(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 '+h+'] /Resources << /XObject << /Artwork 4 0 R >> >> /Contents 5 0 R >>');
  offsets.push(size);
  add('4 0 obj\n<< /Type /XObject /Subtype /Image /Width '+canvas.width+' /Height '+canvas.height+
    ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.size+' >>\nstream\n');
  add(jpeg);add('\nendstream\nendobj\n');
  object(5,'<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
  const start=size;
  add('xref\n0 6\n0000000000 65535 f \n');
  for(const offset of offsets) add(String(offset).padStart(10,'0')+' 00000 n \n');
  add('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
  return new Blob(chunks,{type:'application/pdf'});
}
