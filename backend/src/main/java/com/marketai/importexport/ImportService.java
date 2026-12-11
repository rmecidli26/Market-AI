package com.marketai.importexport;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.marketai.audit.AuditService;
import com.marketai.boycott.BoycottMatcher;
import com.marketai.boycott.BoycottMatchingService;
import com.marketai.boycott.BoycottStatus;
import com.marketai.catalog.CatalogService;
import com.marketai.catalog.Category;
import com.marketai.common.ApiException;
import com.marketai.common.TextNormalizer;
import com.marketai.competitor.CompetitorPriceProvider;
import com.marketai.competitor.CompetitorService;
import com.marketai.inventory.InventoryService;
import com.marketai.inventory.InventoryTransaction;
import com.marketai.ml.MlClient;
import com.marketai.notification.Notification;
import com.marketai.notification.NotificationService;
import com.marketai.product.Product;
import com.marketai.product.ProductRepository;
import com.marketai.product.ProductRequest;
import com.marketai.product.ProductService;
import com.marketai.security.CurrentUser;
import com.marketai.settings.SettingsService;
import com.marketai.user.RoleName;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.*;

/**
 * Excel import: file-level parsing/validation happens in the ML service (OpenPyXL); everything
 * that needs the database (categories, duplicates, boycott matching, persistence) happens here.
 */
@Service
public class ImportService {
    private final MlClient ml;
    private final CatalogService catalog;
    private final ProductRepository products;
    private final ProductService productService;
    private final InventoryService inventory;
    private final BoycottMatchingService boycott;
    private final CompetitorService competitors;
    private final SettingsService settings;
    private final NotificationService notifications;
    private final ImportJobRepository jobs;
    private final AuditService audit;
    private final ObjectMapper mapper;

    public ImportService(MlClient ml, CatalogService catalog, ProductRepository products, ProductService productService,
                         InventoryService inventory, BoycottMatchingService boycott, CompetitorService competitors,
                         SettingsService settings, NotificationService notifications, ImportJobRepository jobs,
                         AuditService audit, ObjectMapper mapper) {
        this.ml = ml;
        this.catalog = catalog;
        this.products = products;
        this.productService = productService;
        this.inventory = inventory;
        this.boycott = boycott;
        this.competitors = competitors;
        this.settings = settings;
        this.notifications = notifications;
        this.jobs = jobs;
        this.audit = audit;
        this.mapper = mapper;
    }

    public record RowResult(int row, boolean valid, String action, Map<String, Object> data,
                            List<Map<String, Object>> errors, List<Map<String, Object>> warnings,
                            Map<String, Object> boycott) {
    }

    public record ImportResult(String fileName, boolean validStructure, List<String> missingColumns,
                               List<String> unknownColumns, int totalRows, int validRows, int errorRows,
                               int created, int updated, boolean committed, List<RowResult> rows) {
    }

    static byte[] readXlsx(MultipartFile file) {
        String name = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase(Locale.ROOT);
        if (file.isEmpty()) throw ApiException.badRequest("EMPTY_FILE", "The file is empty");
        if (!name.endsWith(".xlsx")) throw ApiException.badRequest("NOT_XLSX", "Only .xlsx files are accepted");
        try {
            byte[] bytes = file.getBytes();
            if (bytes.length < 4 || bytes[0] != 'P' || bytes[1] != 'K') {
                throw ApiException.badRequest("NOT_XLSX", "The file is not a valid .xlsx workbook");
            }
            return bytes;
        } catch (IOException e) {
            throw ApiException.badRequest("UNREADABLE_XLSX", "Could not read the file");
        }
    }

    private static List<Map<String, Object>> list(JsonNode n, ObjectMapper m) {
        List<Map<String, Object>> out = new ArrayList<>();
        n.forEach(x -> out.add(m.convertValue(x, Map.class)));
        return out;
    }

    private static List<String> strings(JsonNode n) {
        List<String> out = new ArrayList<>();
        n.forEach(x -> out.add(x.asText()));
        return out;
    }

    private static Map<String, Object> err(String field, String code) {
        return new LinkedHashMap<>(Map.of("field", field, "code", code));
    }

    // ------------------------------------------------------------------ products
    @Transactional
    public ImportResult importProducts(MultipartFile file, boolean commit) {
        byte[] bytes = readXlsx(file);
        JsonNode parsed = ml.parseExcel("products", bytes, file.getOriginalFilename());
        String fileName = file.getOriginalFilename();
        if (!parsed.path("valid_structure").asBoolean()) {
            return new ImportResult(fileName, false, strings(parsed.path("missing_columns")),
                    strings(parsed.path("unknown_columns")), 0, 0, 0, 0, 0, false, List.of());
        }
        BoycottMatcher matcher = boycott.matcher();
        boolean blockUnderReview = settings.getBool("boycott.block_under_review");
        List<RowResult> rows = new ArrayList<>();
        int created = 0, updated = 0, valid = 0;
        for (JsonNode r : parsed.path("rows")) {
            JsonNode d = r.path("data");
            List<Map<String, Object>> errors = list(r.path("errors"), mapper);
            List<Map<String, Object>> warnings = list(r.path("warnings"), mapper);
            Optional<Category> category = catalog.findCategory(d.path("category").asText(null));
            if (category.isEmpty() && !d.path("category").isNull()) errors.add(err("category", "UNKNOWN_CATEGORY"));

            String barcode = d.path("barcode").isTextual() ? d.path("barcode").asText() : null;
            String brand = d.path("brand").isTextual() ? d.path("brand").asText() : null;
            String name = d.path("name").asText("");
            Optional<Product> existing = barcode != null ? products.findByBarcode(barcode).filter(Product::isActive)
                    : (brand == null ? products.findFirstByNormalizedNameAndBrandIsNullAndActiveTrue(TextNormalizer.normalize(name))
                    : products.findFirstByNormalizedNameAndBrand_NormalizedNameAndActiveTrue(TextNormalizer.normalize(name),
                    TextNormalizer.normalize(brand)));
            String action = existing.isPresent() ? "UPDATE" : "CREATE";
            if (existing.isPresent()) warnings.add(err(barcode != null ? "barcode" : "name", "EXISTS_WILL_UPDATE"));

            BoycottMatcher.Result br = boycott.preview(matcher, brand, name, barcode);
            Map<String, Object> boycottInfo = new LinkedHashMap<>();
            boycottInfo.put("status", br.status().name());
            boycottInfo.put("reason", br.reason());
            boycottInfo.put("boycottBrand", br.match() == null ? null : br.match().entry().name());
            boycottInfo.put("category", br.match() == null ? null : br.match().entry().category().name());

            Map<String, Object> data = mapper.convertValue(d, Map.class);
            BigDecimal original = d.path("original_price").isNumber() ? d.path("original_price").decimalValue() : null;
            BigDecimal current = d.path("current_price").isNumber() ? d.path("current_price").decimalValue() : original;
            boolean priceBlocked = br.status() == BoycottStatus.RESTRICTED
                    || (br.status() == BoycottStatus.UNDER_REVIEW && blockUnderReview);
            if (priceBlocked && original != null && current != null && current.compareTo(original) < 0) {
                current = original;
                data.put("current_price", original);
                warnings.add(err("current_price", "DISCOUNT_REMOVED_BOYCOTT"));
            }
            boolean ok = errors.isEmpty();
            if (ok) valid++;
            if (commit && ok) {
                LocalDate exp = d.path("expiration_date").isTextual() ? LocalDate.parse(d.path("expiration_date").asText()) : null;
                int qty = d.path("quantity").asInt(0);
                if (existing.isEmpty()) {
                    productService.create(new ProductRequest(name, brand, null, category.get().getId(),
                            text(d, "supplier"), barcode, text(d, "description"), dec(d, "package_size"),
                            text(d, "unit"), dec(d, "cost_price"), original, current, null, exp, text(d, "image_url"),
                            qty, d.path("reorder_level").isNumber() ? d.path("reorder_level").asInt() : null));
                    created++;
                } else {
                    Product p = existing.get();
                    productService.update(p.getId(), new ProductRequest(name, brand,
                            p.getBrand() == null ? null : p.getBrand().getParentCompany(), category.get().getId(),
                            text(d, "supplier") != null ? text(d, "supplier") : p.getSupplier() == null ? null : p.getSupplier().getName(),
                            barcode != null ? barcode : p.getBarcode(),
                            text(d, "description") != null ? text(d, "description") : p.getDescription(),
                            dec(d, "package_size") != null ? dec(d, "package_size") : p.getPackageSize(),
                            text(d, "unit") != null ? text(d, "unit") : p.getUnit(), dec(d, "cost_price"), original,
                            current, p.getMinPrice(), exp != null ? exp : p.getExpirationDate(),
                            text(d, "image_url") != null ? text(d, "image_url") : p.getImageUrl(), null,
                            d.path("reorder_level").isNumber() ? d.path("reorder_level").asInt() : null));
                    if (qty > 0) {
                        inventory.change(p.getId(), InventoryTransaction.Type.IMPORT, qty, dec(d, "cost_price"),
                                "IMPORT:" + fileName, "Excel import");
                    }
                    updated++;
                }
            }
            rows.add(new RowResult(r.path("row").asInt(), ok, action, data, errors, warnings, boycottInfo));
        }
        int errorRows = rows.size() - valid;
        ImportResult result = new ImportResult(fileName, true, List.of(), strings(parsed.path("unknown_columns")),
                rows.size(), valid, errorRows, created, updated, commit, rows);
        if (commit) {
            saveJob(fileName, "PRODUCTS", result);
            if (errorRows > 0) {
                notifications.notify(Notification.Type.IMPORT_ERROR, Notification.Severity.WARNING, RoleName.MANAGER,
                        null, new NotificationService.Message("Import finished with errors: " + fileName,
                                "İdxal xətalarla başa çatdı: " + fileName,
                                errorRows + " of " + rows.size() + " rows were rejected; " + (created + updated) + " saved.",
                                rows.size() + " sətirdən " + errorRows + " rədd edildi; " + (created + updated) + " yadda saxlanıldı."),
                        null);
            }
            audit.log("PRODUCTS_IMPORTED", "IMPORT", fileName, Map.of("created", created, "updated", updated,
                    "errors", errorRows));
        }
        return result;
    }

    // ------------------------------------------------------------------ competitor prices
    @Transactional
    public ImportResult importCompetitors(MultipartFile file, boolean commit) {
        byte[] bytes = readXlsx(file);
        JsonNode parsed = ml.parseExcel("competitors", bytes, file.getOriginalFilename());
        String fileName = file.getOriginalFilename();
        if (!parsed.path("valid_structure").asBoolean()) {
            return new ImportResult(fileName, false, strings(parsed.path("missing_columns")),
                    strings(parsed.path("unknown_columns")), 0, 0, 0, 0, 0, false, List.of());
        }
        List<RowResult> rows = new ArrayList<>();
        int valid = 0, created = 0;
        ZoneId zone = ZoneId.systemDefault();
        for (JsonNode r : parsed.path("rows")) {
            JsonNode d = r.path("data");
            List<Map<String, Object>> errors = list(r.path("errors"), mapper);
            List<Map<String, Object>> warnings = list(r.path("warnings"), mapper);
            Map<String, Object> data = mapper.convertValue(d, Map.class);
            boolean ok = errors.isEmpty();
            if (ok) {
                valid++;
                LocalDate checked = LocalDate.parse(d.path("checked_at").asText());
                var rec = new CompetitorPriceProvider.Record(d.path("retailer_name").asText(),
                        d.path("product_name").asText(), text(d, "brand"), text(d, "barcode"),
                        d.path("price").decimalValue(), d.path("currency").asText("AZN"), dec(d, "package_size"),
                        text(d, "unit"), d.path("source_url").asText(),
                        checked.atTime(LocalTime.NOON).atZone(zone).toInstant());
                if (commit) {
                    var saved = competitors.save(rec, "MANUAL_EXCEL", false);
                    data.put("matchedProductId", saved.getProductId());
                    created++;
                }
                if (!commit || data.get("matchedProductId") == null) {
                    if (commit) warnings.add(err("product_name", "NO_MATCHING_PRODUCT"));
                }
            }
            rows.add(new RowResult(r.path("row").asInt(), ok, "CREATE", data, errors, warnings, Map.of()));
        }
        ImportResult result = new ImportResult(fileName, true, List.of(), strings(parsed.path("unknown_columns")),
                rows.size(), valid, rows.size() - valid, created, 0, commit, rows);
        if (commit) {
            saveJob(fileName, "COMPETITOR_PRICES", result);
            audit.log("COMPETITOR_PRICES_IMPORTED", "IMPORT", fileName, Map.of("saved", created));
        }
        return result;
    }

    private void saveJob(String fileName, String type, ImportResult result) {
        ImportJob j = new ImportJob();
        j.setFileName(fileName == null ? "upload.xlsx" : fileName);
        j.setImportType(type);
        j.setStatus("COMPLETED");
        j.setTotalRows(result.totalRows());
        j.setImportedRows(result.created() + result.updated());
        j.setErrorRows(result.errorRows());
        j.setUserId(CurrentUser.idOrNull());
        try {
            j.setResultJson(mapper.writeValueAsString(result.rows().stream().filter(x -> !x.valid()).limit(500).toList()));
        } catch (Exception e) {
            j.setResultJson("[]");
        }
        jobs.save(j);
    }

    private static String text(JsonNode d, String f) {
        return d.path(f).isTextual() && !d.path(f).asText().isBlank() ? d.path(f).asText() : null;
    }

    private static BigDecimal dec(JsonNode d, String f) {
        return d.path(f).isNumber() ? d.path(f).decimalValue() : null;
    }
}
