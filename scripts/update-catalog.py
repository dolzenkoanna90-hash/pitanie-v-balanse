import json
from html import unescape
import math
import os
from pathlib import Path
import re
import time
from urllib import parse, request
from urllib.error import HTTPError, URLError

ENDPOINT = "https://search.openfoodfacts.org/search"
FIELDS = "code,product_name,product_name_ru,brands,nutriments"
NUTRIENTS = ("energy-kcal_100g", "proteins_100g", "fat_100g", "carbohydrates_100g")
MAX_VALUES = (1000, 100, 100, 100)
PAGE_SIZE = 500
MAX_PAGES = 20
REQUEST_INTERVAL = 6.1
_last_request = None
LOCAL_FILTERS = ('lang:ru', 'countries:"en:russia"')
COMMON_QUERIES = (
    "борщ", "солянка", "окрошка", "пельмени", "вареники", "сырники",
    "гречка", "макароны", "рис", "овсянка", "творог", "кефир", "йогурт",
    "молоко", "хлеб", "курица", "тунец", "котлеты", "шоколад", "нутелла",
    "Nutella", "Простоквашино", "Савушкин", "ВкусВилл",
)


def search(query, size, page=1):
    global _last_request
    url = ENDPOINT + "?" + parse.urlencode(dict(q=query, page_size=size, page=page, fields=FIELDS))
    req = request.Request(url, headers={
        "Accept": "application/json",
        "User-Agent": "PitanieVBalance/1.6 (https://github.com/dolzenkoanna90-hash/pitanie-v-balanse)",
    })
    for attempt in range(3):
        if _last_request is not None:
            time.sleep(max(0, REQUEST_INTERVAL - (time.monotonic() - _last_request)))
        _last_request = time.monotonic()
        try:
            with request.urlopen(req, timeout=45) as response:
                hits = json.load(response)["hits"]
                if not isinstance(hits, list):
                    raise ValueError("Expected a list of products")
                return hits
        except HTTPError as error:
            detail = error.read(2048).decode("utf-8", errors="replace")
            print(f"HTTP {error.code} ({query!r}, page {page}): {detail!r}", flush=True)
            if attempt == 2 or (400 <= error.code < 500 and error.code not in (408, 429)):
                raise
            delay = 2 ** attempt
            if error.code == 429:
                retry_after = error.headers.get("Retry-After", "")
                delay = max(60, delay)
                if retry_after.isdigit():
                    delay = max(delay, int(retry_after))
                if delay > 300:
                    raise
            time.sleep(delay)
        except (URLError, TimeoutError, ValueError, KeyError) as error:
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def product_from_hit(hit):
    code = str(hit.get("code") or "")
    name = str(hit.get("product_name_ru") or hit.get("product_name") or "").strip()
    brand = hit.get("brands") or ""
    if isinstance(brand, list):
        brand = ", ".join(str(item) for item in brand)
    if not re.fullmatch(r"\d{5,18}", code) or not name:
        return
    nutrients = hit.get("nutriments") or {}
    stats = []
    for key, limit in zip(NUTRIENTS, MAX_VALUES):
        try:
            value = float(nutrients[key])
        except (TypeError, ValueError, KeyError):
            return
        if not math.isfinite(value) or not 0 <= value <= limit:
            return
        stats.append(round(value, 2))
    return [code, unescape(name)[:120], unescape(str(brand)).strip()[:120], stats]


def load_catalog():
    catalog = {}

    def add_page(query, size, page):
        try:
            hits = search(query, size, page)
        except (HTTPError, URLError, TimeoutError, ValueError, KeyError) as error:
            print(f"{(query, size, page)}: {error}", flush=True)
            return None
        for hit in hits:
            product = product_from_hit(hit)
            if product:
                catalog.setdefault(product[0], product)
        print(f"{query!r} page {page}: {len(hits)} hits; {len(catalog)} valid unique products", flush=True)
        return len(hits)

    for query in COMMON_QUERIES:
        add_page(query, 60, 1)
    for query in LOCAL_FILTERS:
        for page in range(1, MAX_PAGES + 1):
            count = add_page(query, PAGE_SIZE, page)
            if count is None or count < PAGE_SIZE:
                break
    return catalog


def validated_catalog(rows, source):
    if not isinstance(rows, list):
        raise ValueError(f"{source}: expected a list of products")
    result = {}
    for row in rows:
        if not isinstance(row, list) or len(row) != 4:
            raise ValueError(f"{source}: invalid product row")
        code, name, brand, stats = row
        if (not isinstance(code, str) or not re.fullmatch(r"\d{5,18}", code)
                or not isinstance(name, str) or not name.strip()
                or not isinstance(brand, str)
                or not isinstance(stats, list) or len(stats) != len(MAX_VALUES)):
            raise ValueError(f"{source}: invalid product fields")
        if any(type(value) not in (int, float) or not math.isfinite(value)
               or not 0 <= value <= limit for value, limit in zip(stats, MAX_VALUES)):
            raise ValueError(f"{source}: invalid nutrient values")
        result[code] = row
    if len(result) < 500:
        raise ValueError(f"{source}: fewer than 500 valid unique products")
    return result


def published_catalog(url):
    # Retrieve the last deployed catalog, not just the original seed in Git.
    req = request.Request(url, headers={
        "Accept": "application/json",
        "Cache-Control": "no-cache",
        "User-Agent": "PitanieVBalance/1.6 (https://github.com/dolzenkoanna90-hash/pitanie-v-balanse)",
    })
    for attempt in range(3):
        try:
            with request.urlopen(req, timeout=30) as response:
                return validated_catalog(json.load(response), "published catalog")
        except (HTTPError, URLError, TimeoutError, ValueError) as error:
            if attempt == 2:
                raise RuntimeError("Cannot verify the last published catalog; refusing to replace it") from error
            time.sleep(2 ** attempt)


def main():
    destination = Path(os.getenv("CATALOG_OUTPUT", "web/products.json"))
    catalog = {}
    if destination.is_file():
        catalog.update(validated_catalog(json.loads(destination.read_text(encoding="utf-8")), "bundled catalog"))
    previous_url = os.getenv("CATALOG_PREVIOUS_URL")
    if previous_url:
        previous = published_catalog(previous_url)
        catalog.update(previous)
        print(f"Restored published catalog: {len(previous)} unique products", flush=True)

    original_codes = set(catalog)
    if os.getenv("CATALOG_REFRESH", "true").lower() == "true":
        products = load_catalog()
        if not products:
            print("::warning::Open Food Facts returned no valid products; preserving existing catalog", flush=True)
        else:
            minimum = max(500, int(len(original_codes) * 0.8))
            if len(products) < minimum:
                print(f"::warning::Partial refresh ({len(products)} valid products; expected {minimum}); merging without removing existing entries", flush=True)
            catalog.update(products)
        print(f"Open Food Facts refresh: {len(products)} valid unique products, {len(set(catalog) - original_codes)} new", flush=True)
    else:
        print("Preserving existing catalog; network refresh runs on schedule or manual dispatch", flush=True)

    if len(catalog) < 500 or not original_codes.issubset(catalog):
        raise SystemExit("Catalog integrity check failed; refusing to publish")
    temp = destination.with_suffix(".tmp")
    temp.write_text(json.dumps(list(catalog.values()), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temp.replace(destination)
    print(f"Open Food Facts catalog: {len(catalog)} products; no previously known codes removed", flush=True)


if __name__ == "__main__":
    main()
