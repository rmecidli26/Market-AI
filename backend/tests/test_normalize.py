from app.normalize import clean_display_name, normalize


def test_matches_sql_and_java_contract():
    # Same expectations are asserted in TextNormalizerTest (Java) and verified against market_normalize() in SQL.
    assert normalize("Ülker Çikolatalı") == "ulker cikolatali"
    assert normalize("McDonald's") == "mcdonalds"
    assert normalize("Coca-Cola") == "coca cola"
    assert normalize("RE/MAX") == "re max"
    assert normalize("Nestlé") == "nestle"
    assert normalize("ETİ") == "eti"
    assert normalize("Bağ Meyvə") == "bag meyve"
    assert normalize(None) == ""


def test_clean_display_name():
    assert clean_display_name("  Milk   1L ") == "Milk 1L"
