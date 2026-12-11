package com.marketai.importexport;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

@Entity
@Table(name = "import_jobs")
@Getter
@Setter
public class ImportJob {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "file_name", nullable = false)
    private String fileName;
    @Column(name = "import_type", nullable = false)
    private String importType;
    @Column(nullable = false)
    private String status;
    @Column(name = "total_rows", nullable = false)
    private int totalRows;
    @Column(name = "imported_rows", nullable = false)
    private int importedRows;
    @Column(name = "error_rows", nullable = false)
    private int errorRows;
    @Column(name = "result_json")
    private String resultJson;
    @Column(name = "user_id")
    private Long userId;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();
}
