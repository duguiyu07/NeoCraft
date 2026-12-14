package cn.neocraft.content;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.regex.Pattern;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.api.ApiErrors.missing;
import static cn.neocraft.content.ContentData.VersionFile;

@Component
public class ContentStorage {
    private static final Pattern ASSET = Pattern.compile("(?:[a-zA-Z0-9][a-zA-Z0-9_.-]*/)*[a-zA-Z0-9][a-zA-Z0-9_.-]*\\.(?:jpg|jpeg|png|webp|svg|gif)");
    private final Path root;

    public ContentStorage(@Value("${site.content-root}") String root) {
        this.root = Path.of(root).toAbsolutePath().normalize();
    }

    static String asset(String src) {
        String prefix = "/api/media/";
        if (src == null || !src.startsWith(prefix)) throw bad("配图须使用媒体库地址");
        String path = src.substring(prefix.length());
        if (path.length() > 240 || !ASSET.matcher(path).matches()) throw bad("媒体地址无效");
        return path;
    }

    static String filename(String type, String slug, String revision) {
        MarkdownFiles.checkAddress(type, slug);
        if (revision == null || !revision.matches("[a-z0-9][a-z0-9-]{0,47}")) throw bad("版本编号无效");
        return type + "/" + slug + "/" + revision + ".md";
    }

    VersionFile save(String relative, byte[] bytes) throws IOException {
        String hash = hash(bytes);
        put(relative, bytes, hash);
        return new VersionFile(relative, hash);
    }

    void put(String relative, byte[] bytes, String expected) throws IOException {
        if (!hash(bytes).equals(expected)) throw new IOException("Source checksum mismatch: " + relative);
        Path destination = resolve(relative);
        Files.createDirectories(destination.getParent());
        if (Files.exists(destination)) {
            verified(relative, expected);
            return;
        }
        Path tmp = Files.createTempFile(destination.getParent(), ".saving-", ".tmp");
        try {
            try (FileChannel stream = FileChannel.open(tmp, StandardOpenOption.WRITE)) {
                ByteBuffer buffer = ByteBuffer.wrap(bytes);
                while (buffer.hasRemaining()) stream.write(buffer);
                stream.force(true);
            }
            if (!hash(Files.readAllBytes(tmp)).equals(expected)) throw new IOException("Incomplete content write");
            try {
                Files.move(tmp, destination, StandardCopyOption.ATOMIC_MOVE);
            } catch (java.nio.file.FileAlreadyExistsException concurrentWrite) {
                verified(relative, expected);
            }
        } finally {
            Files.deleteIfExists(tmp);
        }
    }

    byte[] verified(String relative, String expected) throws IOException {
        Path path = resolve(relative);
        if (!Files.isRegularFile(path) || Files.size(path) > 12 * 1024 * 1024) {
            throw new IOException("Content file unavailable: " + relative);
        }
        byte[] bytes = Files.readAllBytes(path);
        if (!hash(bytes).equals(expected)) throw new IOException("Content checksum mismatch: " + relative);
        return bytes;
    }

    FileSystemResource media(String asset) {
        String path = asset("/api/media/" + asset);
        Path target = resolve("media/" + path);
        if (!Files.isRegularFile(target)) throw missing();
        return new FileSystemResource(target);
    }

    List<String> mediaLibrary() throws IOException {
        Path media = resolve("media");
        if (!Files.exists(media)) return List.of();
        try (var files = Files.walk(media)) {
            return files.filter(Files::isRegularFile).map(media::relativize)
                    .map(path -> path.toString().replace('\\', '/')).filter(path -> ASSET.matcher(path).matches())
                    .map(path -> "/api/media/" + path).sorted().toList();
        }
    }

    String upload(MultipartFile file) throws IOException {
        if (file.isEmpty()) throw bad("请选择图片");
        byte[] bytes = UploadImage.encode(file);
        String hash = hash(bytes);
        String path = "uploads/" + hash + ".webp";
        put("media/" + path, bytes, hash);
        return "/api/media/" + path;
    }

    Path resolve(String relative) {
        Path path = root.resolve(relative).normalize();
        if (!path.startsWith(root)) throw bad("文件地址无效");
        return path;
    }

    static String hash(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }
}

