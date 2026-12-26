package cn.neocraft.content;

import com.drew.imaging.jpeg.JpegMetadataReader;
import com.drew.imaging.jpeg.JpegProcessingException;
import com.drew.metadata.exif.ExifIFD0Directory;
import com.luciad.imageio.webp.WebPReadParam;
import org.springframework.http.HttpStatus;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

import static cn.neocraft.api.ApiErrors.bad;

public final class UploadImage {
    private UploadImage() {}
    private static final int MAX_EDGE = 1920;
    private static final Semaphore SLOT = new Semaphore(1, true);

    public static byte[] encode(MultipartFile file) throws IOException {
        try {
            if (!SLOT.tryAcquire(5, TimeUnit.SECONDS))
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "正在处理其他图片，请稍后重试");
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new IOException(interrupted);
        }
        try {
            if (file.getSize() > 32L * 1024 * 1024) throw bad("原图不能超过 32 MB");
            byte[] animation = AnimatedWebp.convert(file);
            if (animation != null) return animation;
            BufferedImage image = decode(file);
            // Bound storage even for small, high-entropy images with a large encoded size.
            while (true) {
                byte[] bytes = webp(image);
                if (bytes.length <= 1024 * 1024) return bytes;
                image = resize(image, Math.max(1, image.getWidth()*4/5), Math.max(1, image.getHeight()*4/5), 1);
            }
        } finally {
            SLOT.release();
        }
    }

    private static BufferedImage decode(MultipartFile file) throws IOException {
        try (var input = file.getInputStream(); var stream = new MemoryCacheImageInputStream(input)) {
            var readers = ImageIO.getImageReaders(stream);
            if (!readers.hasNext()) throw bad("请上传 JPEG、PNG、GIF 或 WebP 图片");
            var reader = readers.next();
            try {
                reader.setInput(stream, true, true);
                String format = reader.getFormatName().toLowerCase(Locale.ROOT);
                int w = reader.getWidth(0), h = reader.getHeight(0);
                if (!Set.of("jpeg", "png", "gif", "webp").contains(format) || w < 1 || h < 1
                        || Math.max(w, h) > 32768 || (long) w * h > 30_000_000) throw bad("图片格式或尺寸无效");
                int limit = file.getSize() > 2 * 1024 * 1024 ? 1440 : MAX_EDGE;
                double scale = Math.min(1, (double) limit / Math.max(w, h));
                int width = Math.max(1, (int) Math.round(w * scale));
                int height = Math.max(1, (int) Math.round(h * scale));
                var param = reader.getDefaultReadParam();
                if (param instanceof WebPReadParam webp) {
                    webp.setUseScaling(scale < 1);
                    webp.setScaledWidth(width);
                    webp.setScaledHeight(height);
                } else {
                    int step = Math.max(1, Math.max(w, h) / MAX_EDGE);
                    param.setSourceSubsampling(step, step, 0, 0);
                }
                // Animated inputs were handled before this static path.
                var image = reader.read(0, param);
                return resize(image, width, height, format.equals("jpeg") ? orientation(file) : 1);
            } finally {
                reader.dispose();
            }
        } catch (IOException | IllegalArgumentException | IndexOutOfBoundsException error) {
            throw bad("图片文件损坏或格式不受支持");
        }
    }

    private static int orientation(MultipartFile file) throws IOException {
        try (var in = file.getInputStream()) {
            var exif = JpegMetadataReader.readMetadata(in).getFirstDirectoryOfType(ExifIFD0Directory.class);
            Integer value = exif == null ? null : exif.getInteger(ExifIFD0Directory.TAG_ORIENTATION);
            return value != null && value >= 1 && value <= 8 ? value : 1;
        } catch (JpegProcessingException ignored) {
            return 1;
        }
    }

    private static BufferedImage resize(BufferedImage src, int w, int h, int orientation) {
        var target = new BufferedImage(orientation >= 5 ? h : w, orientation >= 5 ? w : h,
                src.getColorModel().hasAlpha() ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        var graphics = target.createGraphics();
        try {
            graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            graphics.setTransform(switch (orientation) {
                case 2 -> new AffineTransform(-1, 0, 0, 1, w, 0);
                case 3 -> new AffineTransform(-1, 0, 0, -1, w, h);
                case 4 -> new AffineTransform(1, 0, 0, -1, 0, h);
                case 5 -> new AffineTransform(0, 1, 1, 0, 0, 0);
                case 6 -> new AffineTransform(0, 1, -1, 0, h, 0);
                case 7 -> new AffineTransform(0, -1, -1, 0, h, w);
                case 8 -> new AffineTransform(0, -1, 1, 0, 0, w);
                default -> new AffineTransform();
            });
            graphics.drawImage(src, 0, 0, w, h, null);
        } finally {
            graphics.dispose();
            src.flush();
        }
        return target;
    }

    static byte[] webp(BufferedImage image) throws IOException {
        var writer = ImageIO.getImageWritersByFormatName("webp").next();
        var bytes = new ByteArrayOutputStream();
        try (var output = new MemoryCacheImageOutputStream(bytes)) {
            var param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionType(param.getCompressionTypes()[0]);
            param.setCompressionQuality(0.82f);
            writer.setOutput(output);
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();

        }
        return bytes.toByteArray();
    }
}
