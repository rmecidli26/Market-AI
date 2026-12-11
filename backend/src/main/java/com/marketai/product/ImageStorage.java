package com.marketai.product;

import com.marketai.common.ApiException;
import com.marketai.config.AppProperties;
import org.springframework.core.io.Resource;
import org.springframework.core.io.UrlResource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.net.MalformedURLException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

/**
 * Secure image storage: size limit, content sniffing (magic bytes, not the client's content type),
 * random file names and no path traversal.
 */

@RestController
public class ImageStorage {
    private static final long MAX_BYTES = 2 * 1024 * 1024;
    private static final java.util.regex.Pattern SAFE_NAME =
            java.util.regex.Pattern.compile("^[a-f0-9-]{36}\\.(png|jpg|webp)$");
    private final Path dir;

    public ImageStorage(AppProperties props) throws IOException {
        this.dir = Path.of(props.uploadsDir(), "products").toAbsolutePath().normalize();
        Files.createDirectories(dir);
    }

    static String sniff(byte[] h) {
        if (h.length >= 8 && h[0] == (byte) 0x89 && h[1] == 'P' && h[2] == 'N' && h[3] == 'G') return "png";
        if (h.length >= 3 && h[0] == (byte) 0xFF && h[1] == (byte) 0xD8 && h[2] == (byte) 0xFF) return "jpg";
        if (h.length >= 12 && h[0] == 'R' && h[1] == 'I' && h[2] == 'F' && h[3] == 'F'
                && h[8] == 'W' && h[9] == 'E' && h[10] == 'B' && h[11] == 'P') return "webp";
        return null;
    }

    public String store(MultipartFile file) {
        if (file.isEmpty() || file.getSize() > MAX_BYTES) {
            throw ApiException.badRequest("INVALID_IMAGE", "Image must be between 1 byte and 2 MB");
        }
        try (InputStream in = file.getInputStream()) {
            byte[] head = in.readNBytes(12);
            String ext = sniff(head);
            if (ext == null) throw ApiException.badRequest("INVALID_IMAGE", "Only PNG, JPEG or WEBP images are allowed");
            String name = UUID.randomUUID() + "." + ext;
            Path target = dir.resolve(name).normalize();
            if (!target.startsWith(dir)) throw ApiException.badRequest("INVALID_IMAGE", "Invalid file name");
            try (InputStream all = file.getInputStream()) {
                Files.copy(all, target, StandardCopyOption.REPLACE_EXISTING);
            }
            return "/api/files/products/" + name;
        } catch (IOException e) {
            throw ApiException.badRequest("INVALID_IMAGE", "Could not store image");
        }
    }

    @GetMapping("/api/files/products/{name}")
    public ResponseEntity<Resource> serve(@PathVariable String name) throws MalformedURLException {
        if (!SAFE_NAME.matcher(name).matches()) return ResponseEntity.notFound().build();
        Path p = dir.resolve(name).normalize();
        if (!p.startsWith(dir) || !Files.exists(p)) return ResponseEntity.notFound().build();
        MediaType type = name.endsWith(".png") ? MediaType.IMAGE_PNG
                : name.endsWith(".webp") ? MediaType.parseMediaType("image/webp") : MediaType.IMAGE_JPEG;
        return ResponseEntity.ok().contentType(type).cacheControl(CacheControl.maxAge(7, TimeUnit.DAYS))
                .header("X-Content-Type-Options", "nosniff").body(new UrlResource(p.toUri()));
    }

}
