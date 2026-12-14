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
