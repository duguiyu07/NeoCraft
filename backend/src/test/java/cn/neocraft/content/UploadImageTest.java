package cn.neocraft.content;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;

class UploadImageTest {
    @Test
    void keepsAnimationTimingAndLoopsAcrossUploads() throws Exception {
        // Two 8x6 frames, red then blue. GIF stores repeats, WebP stores plays.
        for (String fixture : new String[]{
                "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAYAAAD+Bd/7AAAACGFjVEwAAAACAAAAA2qEwsoAAAAaZmNUTAAAAAAAAAAIAAAABgAAAAAAAAAAAAsAZAAAF8RcnAAAABJJREFUeJxj+M/A8B8fZhgKCgD9wl+hZQjrVAAAABpmY1RMAAAAAQAAAAgAAAAGAAAAAAAAAAAAFwBkAAApp8zLAAAAFWZkQVQAAAACeJxjYGD4/x8/HgIKAJ4iX6EIWa1TAAAAAElFTkSuQmCC",
                "R0lGODlhCAAGAIAAAExpcf8AACH/C05FVFNDQVBFMi4wAwECAAAh+QQFCwAAACwAAAAACAAGAAACCgSCaanHsV5kMxUAIfkEBRcAAAAsAgAAAAYABgCATGlxAAD/AgWMj6nLBQA7",
                "UklGRpAAAABXRUJQVlA4WAoAAAASAAAABwAABQAAQU5JTQYAAAD/////AwBBTk1GLgAAAAAAAAAAAAcAAAUAAG4AAAJWUDhMFgAAAC8HQAEQDxDzH/MfDKBA/J17SUT0PwRBTk1GLgAAAAAAAAAAAAcAAAUAAOYAAAJWUDhMFgAAAC8HQAEQDxAx//MfDKBA/J17SUT0PwQ="}) {
            byte[] bytes = java.util.Base64.getDecoder().decode(fixture);
            for(int pass=0;pass<2;pass++){
                bytes = UploadImage.encode(new MockMultipartFile("file", bytes));
                var in = java.nio.ByteBuffer.wrap(bytes).order(java.nio.ByteOrder.LITTLE_ENDIAN);
                assertEquals(3,in.getShort(42));
                int pos=44;
                for(int delay:new int[]{110,230}){
                    assertEquals("ANMF",new String(bytes,pos,4,java.nio.charset.StandardCharsets.US_ASCII));
                    assertEquals(delay,in.getInt(pos+20)&0xffffff);
                    pos+=8+in.getInt(pos+4);
                }
                assertEquals(bytes.length,pos);
            }
        }
    }

    @Test
    void shrinksHighEntropyPhotosByEncodedSize() throws Exception {
        var source=new BufferedImage(1600,1500,BufferedImage.TYPE_INT_RGB);
        var random=new java.util.Random(5);
        for(int y=0;y<source.getHeight();y++)
            for(int x=0;x<source.getWidth();x++)source.setRGB(x,y,random.nextInt());
        var out=new ByteArrayOutputStream();
        ImageIO.write(source,"png",out);
        byte[] data=UploadImage.encode(new MockMultipartFile("file",out.toByteArray()));
        assertTrue(data.length<=1024*1024);
        assertTrue(ImageIO.read(new ByteArrayInputStream(data)).getWidth()<1600);
    }

    @Test
    void convertsBeforeHashingAndPreservesAspectAndAlpha(@TempDir Path root) throws Exception {
        var storage = new ContentStorage(root.toString());
        for (String format : new String[]{"png", "jpeg", "gif", "webp"}) {
            boolean alpha = format.equals("png");
            var source = new BufferedImage(4000, 1000, alpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
            var buffer = new ByteArrayOutputStream();
            assertTrue(ImageIO.write(source, format, buffer));
            var upload = new MockMultipartFile("file", buffer.toByteArray());
            String path = storage.upload(upload);
            byte[] bytes = Files.readAllBytes(storage.media(ContentStorage.asset(path)).getFile().toPath());
            assertEquals("/api/media/uploads/" + ContentStorage.hash(bytes) + ".webp", path);
            assertEquals(path, storage.upload(upload));
            var result = ImageIO.read(new ByteArrayInputStream(bytes));
            assertEquals(1920, result.getWidth());
            assertEquals(480, result.getHeight());
            if (alpha) assertEquals(0, result.getRGB(0, 0) >>> 24);
        }
        assertThrows(ResponseStatusException.class, () -> storage.upload(new MockMultipartFile("file", new byte[]{1, 2})));
    }
}
