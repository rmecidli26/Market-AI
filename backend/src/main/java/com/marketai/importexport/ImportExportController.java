package com.marketai.importexport;

import com.marketai.ml.MlClient;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api")
public class ImportExportController {
    private static final MediaType XLSX =
            MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    private final ImportService imports;
    private final ExportService exports;
    private final ImportJobRepository jobs;
    private final MlClient ml;

    public ImportExportController(ImportService imports, ExportService exports, ImportJobRepository jobs, MlClient ml) {
        this.imports = imports;
        this.exports = exports;
        this.jobs = jobs;
        this.ml = ml;
    }

    static ResponseEntity<byte[]> file(byte[] data, String name) {
        return ResponseEntity.ok().contentType(XLSX)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name).build().toString())
                .body(data);
    }

    @PostMapping(value = "/import/products", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public ImportService.ImportResult importProducts(@RequestParam("file") MultipartFile file,
                                                     @RequestParam(defaultValue = "false") boolean commit) {
        return imports.importProducts(file, commit);
    }

    @PostMapping(value = "/import/competitor-prices", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public ImportService.ImportResult importCompetitors(@RequestParam("file") MultipartFile file,
                                                        @RequestParam(defaultValue = "false") boolean commit) {
        return imports.importCompetitors(file, commit);
    }

    @GetMapping("/import/jobs")
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public List<ImportJob> jobs() {
        return jobs.findTop50ByOrderByCreatedAtDesc();
    }

    @GetMapping("/import/templates/{kind}")
    public ResponseEntity<byte[]> template(@PathVariable String kind) {
        if (!kind.equals("products") && !kind.equals("competitors")) throw new IllegalArgumentException("kind");
        return file(ml.template(kind), "market-ai-" + kind + "-template.xlsx");
    }

    @GetMapping("/export/{kind}")
    @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public ResponseEntity<byte[]> export(@PathVariable String kind, @RequestParam(defaultValue = "en") String lang,
                                         @RequestParam(required = false) LocalDate from,
                                         @RequestParam(required = false) LocalDate to) {
        String l = "az".equals(lang) ? "az" : "en";
        byte[] data = switch (kind) {
            case "inventory" -> exports.inventory(l);
            case "sales" -> exports.sales(l, from == null ? LocalDate.now().minusDays(90) : from,
                    to == null ? LocalDate.now() : to);
            case "predictions" -> exports.predictions(l);
            case "boycott" -> exports.boycott(l);
            default -> throw new IllegalArgumentException("unknown export");
        };
        return file(data, "market-ai-" + kind + "-" + LocalDate.now() + ".xlsx");
    }
}
