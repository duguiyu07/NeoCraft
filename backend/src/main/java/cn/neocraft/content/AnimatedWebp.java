package cn.neocraft.content;

import org.springframework.web.multipart.MultipartFile;
import org.w3c.dom.Node;

import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.metadata.IIOMetadataNode;
import javax.imageio.stream.MemoryCacheImageInputStream;
import java.awt.AlphaComposite;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

import static cn.neocraft.api.ApiErrors.bad;

/** Composite partial frames onto a bounded canvas. Encode independent frames using the static WebP codec. */
final class AnimatedWebp {
    private static final int MAX_FRAMES = 400;
    private static final int MAX_BYTES = 8 * 1024 * 1024;
    private final BufferedImage canvas;
    private final ByteArrayOutputStream chunks = new ByteArrayOutputStream();
    private final double scale;
    private int frames;

    static byte[] convert(MultipartFile file) throws IOException {
        try (var input = file.getInputStream()) {
            byte[] header = input.readNBytes(21);
            if (header.length < 21) return null;
            if (ByteBuffer.wrap(header).getLong() == 0x89504e470d0a1a0aL)
                return png(file.getBytes());
            if (tag(header, 0).startsWith("GIF")) {
                // Use a fresh stream: the signature probe already consumed the header.
                try (var gif = file.getInputStream(); var data = new MemoryCacheImageInputStream(gif)) {
                    var reader = ImageIO.getImageReadersByFormatName("gif").next();
                    try {
                        reader.setInput(data);
                        return reader.getNumImages(true) > 1 ? gif(reader, file.getSize()) : null;
                    } finally { reader.dispose(); }
                }
            }
            if (tag(header,0).equals("RIFF") && tag(header,8).equals("WEBP")
                    && tag(header,12).equals("VP8X") && (header[20] & 2) != 0)
                return webp(file.getBytes());
            return null;
        } catch (IOException | IllegalArgumentException | IndexOutOfBoundsException | java.nio.BufferUnderflowException ex) {
            throw bad("动图损坏或格式不受支持");
        }
    }

    private AnimatedWebp(int w, int h, int loop, long size) {
        if (w < 1 || h < 1 || Math.max(w,h) > 16384 || (long) w*h > 16_000_000)
            throw bad("动图尺寸过大");
        scale = Math.min(1, (size > 2 * 1024 * 1024 ? 720.0 : 1080.0) / Math.max(w,h));
        canvas = new BufferedImage(Math.max(1,scaled(w)),Math.max(1,scaled(h)),BufferedImage.TYPE_INT_ARGB);
        var extended = buffer(10).putInt(0x12);
        put24(extended,canvas.getWidth()-1);
        put24(extended,canvas.getHeight()-1);
        chunk(chunks,"VP8X",extended.array());
        chunk(chunks,"ANIM",buffer(6).putInt(0).putShort((short)loop).array());
    }

    private int scaled(int n) { return (int)Math.round(n*scale); }

    private void frame(BufferedImage image,int x,int y,int delay,boolean replace,boolean clear,boolean restore) throws IOException {
        if (++frames > MAX_FRAMES || (long)frames*canvas.getWidth()*canvas.getHeight()>60_000_000)
            throw bad("动图帧数或总像素过多，请缩短动画");
        var g=canvas.createGraphics();
        var prior=restore ? canvas.copyData(null) : null;
        int left=scaled(x),top=scaled(y),w=scaled(x+image.getWidth())-left,h=scaled(y+image.getHeight())-top;
        try {
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION,RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            if(replace)g.setComposite(AlphaComposite.Src);
            g.drawImage(image,left,top,w,h,null);
            byte[] still=UploadImage.webp(canvas);
            // ANMF embeds ALPH/VP8/VP8L subchunks, without the outer RIFF or VP8X headers.
            int offset=tag(still,12).equals("VP8X")?30:12;
            var payload=buffer(16+still.length-offset);
            payload.position(6);
            put24(payload,canvas.getWidth()-1);
            put24(payload,canvas.getHeight()-1);
            put24(payload,delay);
            payload.put((byte)2).put(still,offset,still.length-offset);
            chunk(chunks,"ANMF",payload.array());
            if(chunks.size()>MAX_BYTES)throw bad("动图压缩后仍超过 8 MB，请缩短动画");
            if(restore)canvas.setData(prior);
            else if(clear){g.setComposite(AlphaComposite.Clear);g.fillRect(left,top,w,h);}
        } finally {g.dispose();}
    }

    private static byte[] gif(ImageReader reader,long size) throws IOException {
        var screen=node(reader.getStreamMetadata().getAsTree("javax_imageio_gif_stream_1.0"),"LogicalScreenDescriptor");
        int w=number(screen,"logicalScreenWidth"),h=number(screen,"logicalScreenHeight");
        int count=reader.getNumImages(true);
        if(count>MAX_FRAMES || (long)w*h*count>150_000_000L)throw bad("动图帧数或总像素过多");
        AnimatedWebp out=null;
        for(int i=0;i<count;i++){
            var meta=reader.getImageMetadata(i).getAsTree("javax_imageio_gif_image_1.0");
            if(i==0){
                int loop=1;
                var extensions=node(meta,"ApplicationExtensions");
                for(Node n=extensions==null?null:extensions.getFirstChild();n!=null;n=n.getNextSibling()){
                    var app=(IIOMetadataNode)n;
                    if("NETSCAPE".equals(app.getAttribute("applicationID")) && app.getUserObject() instanceof byte[] b && b.length>=3){
                        int repeats=(b[1]&255)|((b[2]&255)<<8);
                        loop=repeats==0?0:Math.min(65535,repeats+1);
                    }
                }
                out=new AnimatedWebp(w,h,loop,size);
            }
            var descriptor=node(meta,"ImageDescriptor");
            int x=number(descriptor,"imageLeftPosition"),y=number(descriptor,"imageTopPosition");
            if(x+reader.getWidth(i)>w||y+reader.getHeight(i)>h)throw bad("动图帧超出画布");
            var control=node(meta,"GraphicControlExtension");
            String disposal=control==null?"":control.getAttribute("disposalMethod");
            out.frame(reader.read(i),x,y,control==null?0:number(control,"delayTime")*10,false,
                    "restoreToBackgroundColor".equals(disposal),"restoreToPrevious".equals(disposal));
        }
        return riff(out.chunks);
    }

    // Rebuild each APNG subframe as a standalone PNG so ImageIO can decode its pixels.
    // Only palette and transparency are needed from the shared ancillary chunks.
    private static byte[] png(byte[] data) throws IOException {
        var in = ByteBuffer.wrap(data);
        in.position(8);
        var palette = new ByteArrayOutputStream();
        var part = new ByteArrayOutputStream();
        AnimatedWebp out = null;
        int w=0, h=0, x=0, y=0, delay=0, dispose=0, blend=0, expected=0, sequence=0;
        boolean started = false;
        while (in.remaining() >= 12) {
            int length = in.getInt();
            String type = tag(data, in.position());
            in.position(in.position()+4);
            if (length < 0 || length > in.remaining()-4) throw bad("PNG 数据不完整");
            int pos = in.position();
            if (started && (type.equals("fcTL") || type.equals("IEND"))) {
                pngChunk(part, "IEND", new byte[0], 0, 0);
                var image = ImageIO.read(new ByteArrayInputStream(part.toByteArray()));
                if (image == null) throw bad("动图帧无效");
                out.frame(image, x, y, delay, blend == 0, dispose == 1, dispose == 2);
                part.reset();
            }
            switch (type) {
                case "IHDR" -> {
                    if (pos != 16 || length != 13) throw bad("PNG 文件头无效");
                    w = in.getInt();
                    h = in.getInt();
                }
                case "acTL" -> {
                    if (length != 8 || out != null) throw bad("动图头无效");
                    expected = in.getInt();
                    int plays = in.getInt();
                    if (expected < 1 || expected > MAX_FRAMES || (long)w*h*expected > 150_000_000L)
                        throw bad("动图帧数或总像素过多");
                    out = new AnimatedWebp(w,h,(int)Math.min(Integer.toUnsignedLong(plays),65535),data.length);
                }
                case "PLTE", "tRNS" -> {
                    if (palette.size()+length > 1100 || started) throw bad("PNG 调色板无效");
                    pngChunk(palette,type,data,pos,length);
                }
                case "fcTL" -> {
                    if (out == null || length != 26 || in.getInt() != sequence++ || out.frames >= expected)
                        throw bad("动图帧顺序无效");
                    int fw = in.getInt(), fh = in.getInt();
                    x = in.getInt();
                    y = in.getInt();
                    if (fw < 1 || fh < 1 || x < 0 || y < 0 || x > w-fw || y > h-fh)
                        throw bad("动图帧超出画布");
                    int numerator = in.getShort() & 65535, denominator = in.getShort() & 65535;
                    delay = (int)Math.min(0xffffff, Math.round(1000.0*numerator/(denominator == 0 ? 100 : denominator)));
                    dispose = in.get() & 255;
                    blend = in.get() & 255;
                    if (dispose > 2 || blend > 1) throw bad("动图合成方式无效");
                    part.write(data,0,8);
                    byte[] header = ByteBuffer.allocate(13).putInt(fw).putInt(fh).put(data,24,5).array();
                    pngChunk(part,"IHDR",header,0,13);
                    palette.writeTo(part);
                    started = true;
                }
                case "IDAT" -> {
                    if (out == null) return null; // Ordinary still PNG.
                    if (started) pngChunk(part,"IDAT",data,pos,length);
                }
                case "fdAT" -> {
                    if (!started || length < 4 || in.getInt() != sequence++) throw bad("动图数据顺序无效");
                    pngChunk(part,"IDAT",data,pos+4,length-4);
                }
                case "IEND" -> {
                    if (out == null || expected != out.frames) throw bad("动图缺少帧");
                    return riff(out.chunks);
                }
            }
            in.position(pos+length+4);
        }
        throw bad("PNG 数据不完整");
    }

    private static void pngChunk(ByteArrayOutputStream out, String name, byte[] bytes, int start, int length) {
        byte[] type = name.getBytes(StandardCharsets.US_ASCII);
        var crc = new java.util.zip.CRC32();
        crc.update(type);
        crc.update(bytes,start,length);
        out.writeBytes(ByteBuffer.allocate(4).putInt(length).array());
        out.writeBytes(type);
        out.write(bytes,start,length);
        out.writeBytes(ByteBuffer.allocate(4).putInt((int)crc.getValue()).array());
    }

    private static byte[] webp(byte[] data) throws IOException {
        var in=ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
        if(in.getInt(4)!=data.length-8 || in.getInt(16)!=10)throw bad("动图头无效");
        in.position(24);
        int width=get24(in)+1,height=get24(in)+1;
        AnimatedWebp out=null;
        long pixels=0;
        while(in.remaining()>=8){
            String kind=tag(data,in.position());
            in.position(in.position()+4);
            int length=in.getInt();
            if(length<0||length>in.remaining())throw bad("动图块大小无效");
            int end=in.position()+length;
            if(kind.equals("ANIM")){
                if(length!=6||out!=null)throw bad("动图信息无效");
                out=new AnimatedWebp(width,height,in.getShort(in.position()+4)&65535,data.length);
            } else if(kind.equals("ANMF")){
                if(length<24||out==null)throw bad("动图帧无效");
                int x=2*get24(in),y=2*get24(in),w=get24(in)+1,h=get24(in)+1,delay=get24(in);
                int flags=in.get()&255;
                pixels+=(long)w*h;
                if(x+w>width||y+h>height||pixels>150_000_000L)throw bad("动图帧尺寸过大");
                var still=new ByteArrayOutputStream();
                if(tag(data,in.position()).equals("ALPH")){
                    var ext=buffer(10).putInt(0x10);
                    put24(ext,w-1);put24(ext,h-1);
                    chunk(still,"VP8X",ext.array());
                }
                still.write(data,in.position(),end-in.position());
                try(var stream=new MemoryCacheImageInputStream(new ByteArrayInputStream(riff(still)))){
                    var reader=ImageIO.getImageReadersByFormatName("webp").next();
                    try{
                        reader.setInput(stream);
                        if(reader.getWidth(0)!=w||reader.getHeight(0)!=h)throw bad("动图帧尺寸不匹配");
                        out.frame(reader.read(0),x,y,delay,(flags&2)!=0,(flags&1)!=0,false);
                    }finally{reader.dispose();}
                }
            }
            in.position(end+(length&1));
        }
        if(out==null||out.frames==0||in.hasRemaining())throw bad("缺少有效的动画帧");
        return riff(out.chunks);
    }

    private static IIOMetadataNode node(Node n,String name){
        for(Node c=n.getFirstChild();c!=null;c=c.getNextSibling())
            if(name.equals(c.getNodeName()))return (IIOMetadataNode)c;
        return null;
    }
    private static int number(IIOMetadataNode node,String key){
        if(node==null)throw bad("缺少动图尺寸");
        return Integer.parseInt(node.getAttribute(key));
    }
    private static ByteBuffer buffer(int n){return ByteBuffer.allocate(n).order(ByteOrder.LITTLE_ENDIAN);}
    private static int get24(ByteBuffer b){return (b.getShort()&65535)|((b.get()&255)<<16);}
    private static void put24(ByteBuffer b,int n){b.putShort((short)n).put((byte)(n>>>16));}
    private static String tag(byte[] data,int offset){return new String(data,offset,4,StandardCharsets.US_ASCII);}
    private static void chunk(ByteArrayOutputStream out,String tag,byte[] payload){
        out.writeBytes(tag.getBytes(StandardCharsets.US_ASCII));
        out.writeBytes(buffer(4).putInt(payload.length).array());
        out.writeBytes(payload);
        if(payload.length%2!=0)out.write(0);
    }
    private static byte[] riff(ByteArrayOutputStream chunks){
        var out=buffer(12+chunks.size());
        out.putInt(0x46464952).putInt(chunks.size()+4).putInt(0x50424557).put(chunks.toByteArray());
        return out.array();
    }
}
