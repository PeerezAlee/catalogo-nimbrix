/* =====================================================================
   NIMBRIX — LÓGICA DEL CATÁLOGO (app.js)
   Cero handlers inline · CSP estricta · Solo HTTPS en imágenes · SW seguro
   ===================================================================== */
(() => {
  "use strict";

  /* =====================================================================
     CONFIGURACIÓN DE LA TIENDA
     ===================================================================== */
  const CONFIG = {
    nombreTienda: "Nimbrix",
    subtitulo: "Catálogo por encargo",
    whatsapp: "5493856162392",
    csvUrl: "https://docs.google.com/spreadsheets/d/e/2PACX-1vQAAHBxxez1y_o0_mRqxxMCpXUZmGX4RUTyejVy3KXkyfc7D-eYvTXWi76fxi_2rTAaxzky4BborLdG/pub?gid=2127525978&single=true&output=csv",
    fallbackJsonUrl: "fallback.json",
    instagramUrl: "https://www.instagram.com/Nimbrix_alemica/",
    instagramUsuario: "@Nimbrix_alemica",
    zona: "La Banda, Santiago del Estero Centro y Clodomira",
    cierrePedidos: "Consultanos la próxima fecha de cierre",
    productosPorPagina: 16,
    storageKey: "nimbrix_pedido_v1",
    customerKey: "nimbrix_cliente_v1",
    viewStateKey: "nimbrix_vista_v1",
    favoritesKey: "nimbrix_favoritos_v1",
    catalogCacheKey: "nimbrix_catalog_cache_v3",
    catalogCacheTtlMs: 7 * 24 * 60 * 60 * 1000,
    maxQtyPerItem: 50,
    maxDistinctCartItems: 150,
    maxVariantLen: 60,
    maxCustNameLen: 60,
    maxCustZoneLen: 80,
    maxCustNoteLen: 240,
    maxSearchLen: 80,
    refreshCooldownMs: 10000
  };

  /* Diccionario de sinónimos locales (AR) */
  const SYNONYMS = {
    bici: ["bicicleta"],
    bicis: ["bicicleta"],
    tele: ["tv", "televisor"],
    teles: ["tv", "televisor"],
    televisor: ["tv"],
    televisores: ["tv"],
    celu: ["celular"],
    celus: ["celular"],
    cel: ["celular"],
    hidro: ["hidrolavadora"],
    helad: ["heladera"],
    criquet: ["crique"],
    crique: ["criquet"],
    wafflera: ["waflera"],
    waflera: ["wafflera"],
    tupper: ["taper"],
    tuppers: ["taper"],
    taper: ["tupper"],
    tapers: ["tupper"],
    frezer: ["freezer"],
    freezer: ["frezer"],
    secarropa: ["secarropas"],
    lavarropa: ["lavarropas"],
    bafle: ["parlante", "torre"],
    auri: ["auricular"],
    auris: ["auricular"],
    micro: ["microfono"],
    powerbank: ["power", "bank"],
    pile: ["pileta"]
  };

  const KNOWN_COLORS = [
    "rosa barbie", "verde agua", "azul marino", "gris oscuro", "blanco mate",
    "negro", "negra", "blanco", "blanca", "chocolate", "coral", "celeste",
    "turquesa", "rosa", "rojo", "roja", "azul", "verde", "amarillo", "amarilla",
    "gris", "beige", "crema", "marron", "violeta", "lila", "plateado", "dorado",
    "naranja"
  ];

  const VALID_SORTS = new Set(["orden", "precio-asc", "precio-desc", "nombre-asc", "nombre-desc"]);
  const VALID_PRICE_RANGES = new Set([
    "",
    "0-20000",
    "20000-50000",
    "50000-150000",
    "150000-500000",
    "500000+"
  ]);

  const PLACEHOLDER_IMG = "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
      <rect width="400" height="400" fill="#f8fafc"/>
      <g fill="none" stroke="#94a3b8" stroke-width="8" stroke-linecap="round" stroke-linejoin="round">
        <rect x="110" y="120" width="180" height="140" rx="16"/>
        <circle cx="160" cy="170" r="14"/>
        <path d="M120 245l45-45 35 35 35-40 45 50"/>
      </g>
      <text x="200" y="302" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#64748b">Sin foto disponible</text>
    </svg>`
  );

  /* =====================================================================
     ESTADO DE LA APP
     ===================================================================== */
  let allProducts = [];
  let filteredProducts = [];
  let currentCategory = "Todas";
  let currentTagFilter = "";
  let currentSearch = "";
  let currentSort = "orden";
  let onlyAvailable = false;
  let onlyFavorites = false;
  let includeDescriptions = false;
  let currentPriceRange = "";
  let favorites = loadFavorites();
  let galleryImages = [];
  let galleryIndex = 0;
  let visibleCount = CONFIG.productosPorPagina;
  let activeProduct = null;
  let pendingModalVariant = "";
  let hashHandled = false;
  let pendingProductId = "";
  let pendingCategoryParam = "";
  let activeLoadId = 0;
  let lastManualRefreshAt = 0;
  let refreshCooldownTimer = null;
  let lastUpdatedAt = null;
  let exactTitleWordIndex = new Set();
  const priceChanges = new Map();
  let cart = loadCart();

  /* =====================================================================
     UTILIDADES DE SEGURIDAD, FORMATO Y TEXTO
     ===================================================================== */
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isSafeKey(key) {
    return (
      typeof key === "string" &&
      key.length > 0 &&
      key.length <= 60 &&
      key !== "__proto__" &&
      key !== "constructor" &&
      key !== "prototype"
    );
  }

  function normalizeText(str) {
    return String(str ?? "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function isHttpsUrl(url) {
    return /^https:\/\//i.test(String(url ?? "").trim());
  }

  function safeImageUrl(url) {
    const clean = String(url ?? "").trim();
    return isHttpsUrl(clean) ? clean : PLACEHOLDER_IMG;
  }

  function sanitizeText(raw, maxLen) {
    return String(raw ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").slice(0, maxLen);
  }

  function sanitizeQty(raw) {
    const q = parseInt(raw, 10);
    if (!Number.isFinite(q) || q <= 0) return 0;
    return Math.min(CONFIG.maxQtyPerItem, q);
  }

  function cssEscapeSafe(val) {
    if (window.CSS && typeof CSS.escape === "function") return CSS.escape(String(val));
    return String(val).replace(/["\\]/g, "\\$&");
  }

  function setVisible(el, visible) {
    if (!el) return;
    el.classList.toggle("is-hidden", !visible);
  }

  function syncBodyScroll() {
    const anyOpen =
      document.getElementById("product-overlay")?.classList.contains("open") ||
      document.getElementById("info-overlay")?.classList.contains("open") ||
      document.getElementById("cart-overlay")?.classList.contains("open");
    document.body.classList.toggle("no-scroll", Boolean(anyOpen));
  }

  function formatPrice(num) {
    if (!Number.isFinite(num) || num <= 0) return "Consultar";
    const hasDecimals = Math.abs(num - Math.round(num)) > 0.001;
    return new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency: "ARS",
      minimumFractionDigits: hasDecimals ? 2 : 0,
      maximumFractionDigits: hasDecimals ? 2 : 0
    }).format(num);
  }

  function cleanDescription(text) {
    return String(text ?? "")
      .replace(/\*\*(.*?)\*\*/g, "$1")
      .replace(/\\\./g, ".")
      .trim();
  }

  function parsePrice(raw) {
    if (raw == null) return 0;
    let s = String(raw).replace(/[^\d.,-]/g, "").replace(/(?!^)-/g, "").trim();
    if (!s || s === "-") return 0;
    const lastComma = s.lastIndexOf(",");
    const lastDot = s.lastIndexOf(".");
    if (lastComma > -1 && lastDot > -1) {
      if (lastComma > lastDot) {
        s = s.replace(/\./g, "").replace(",", ".");
      } else {
        s = s.replace(/,/g, "");
      }
    } else if (lastComma > -1) {
      const decPart = s.slice(lastComma + 1);
      s = decPart.length === 3 ? s.replace(/,/g, "") : s.replace(",", ".");
    } else if (lastDot > -1) {
      const parts = s.split(".");
      if (parts.length > 2 || parts[1].length === 3) {
        s = s.replace(/\./g, "");
      }
    }
    const n = parseFloat(s);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function parseStockState(raw) {
    const v = normalizeText(raw).trim();
    if (!v) return "available";
    if (["oculto", "ocultar", "no vuelve", "descontinuado", "discontinuado", "baja", "eliminado", "archivado", "hide"].includes(v)) {
      return "hidden";
    }
    if (["no", "false", "0", "agotado", "sin stock", "out of stock", "no disponible", "pausado", "temporal"].includes(v)) {
      return "temp_oos";
    }
    return "available";
  }

  function tokenizeText(str) {
    return normalizeText(str)
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  }

  function expandSynonyms(term) {
    const extra = SYNONYMS[term];
    return extra ? [term, ...extra] : [term];
  }

  function isExactWordOrPlural(word, term) {
    if (word === term) return true;
    if (term.length >= 3) {
      if (term === word + "s" || term === word + "es") return true;
      if (word === term + "s" || word === term + "es") return true;
      if (word.endsWith("z") && term === word.slice(0, -1) + "ces") return true;
      if (term.endsWith("z") && word === term.slice(0, -1) + "ces") return true;
    }
    return false;
  }

  function buildSearchData(id, nombre, categoria, descripcion) {
    const normId = normalizeText(id);
    const numMatch = normId.match(/(\d+)$/);
    const titleWords = tokenizeText(nombre);
    const categoryWords = tokenizeText(categoria);
    const descWords = tokenizeText(descripcion);
    return {
      searchId: normId,
      searchIdDigits: numMatch ? String(parseInt(numMatch[1], 10)) : "",
      searchTitleNorm: normalizeText(nombre),
      titleWords,
      categoryWords,
      searchTokens: new Set([...tokenizeText(id), ...titleWords, ...categoryWords, ...descWords])
    };
  }

  function rebuildExactWordIndex(products) {
    const idx = new Set();
    for (const p of products) {
      for (const w of p.titleWords) {
        idx.add(w);
      }
    }
    exactTitleWordIndex = idx;
  }

  function hasExactCatalogTitleMatch(expandedTerms) {
    for (const t of expandedTerms) {
      if (exactTitleWordIndex.has(t)) return true;
      if (t.length >= 3) {
        if (exactTitleWordIndex.has(t + "s") || exactTitleWordIndex.has(t + "es")) return true;
        if (t.endsWith("s") && exactTitleWordIndex.has(t.slice(0, -1))) return true;
        if (t.endsWith("es") && exactTitleWordIndex.has(t.slice(0, -2))) return true;
        if (t.endsWith("ces") && exactTitleWordIndex.has(t.slice(0, -3) + "z")) return true;
      }
    }
    return false;
  }

  /* Evalúa un término contra un producto devolviendo puntuación (0 = sin coincidencia) */
  function scoreTermForProduct(p, term) {
    const t = normalizeText(term).trim();
    if (!t) return 1;

    // 1. SKU exacto, prefijo "nim...", o solo dígitos ("042" → NIM042)
    if (p.searchId === t) return 100;
    if (/^\d{1,4}$/.test(t) && p.searchIdDigits && p.searchIdDigits === String(parseInt(t, 10))) {
      return 95;
    }
    if (t.startsWith("nim") && p.searchId.includes(t)) return 85;

    const expanded = expandSynonyms(t);
    const catalogHasExact = hasExactCatalogTitleMatch(expanded);

    // 2. Palabra exacta (o plural) en título
    for (const x of expanded) {
      if (p.titleWords.some(w => isExactWordOrPlural(w, x))) {
        return p.searchTitleNorm.startsWith(x) ? 70 : 60;
      }
    }

    // 3. Palabra exacta (o plural) en categoría
    for (const x of expanded) {
      if (p.categoryWords.some(w => isExactWordOrPlural(w, x))) {
        return 40;
      }
    }

    // 4. Si NO existe palabra exacta en ningún título (ej. "taladr", "helad", "parl"),
    //    permitir prefijo en título. Si SÍ existe (ej. "mesa", "bici", "tele"),
    //    evita falsos positivos como "mesada", "bicilíndrico" o "telescópica".
    if (!catalogHasExact) {
      for (const x of expanded) {
        if (p.titleWords.some(w => w.startsWith(x))) return 30;
      }
    }

    // 5. Descripción (solo si el usuario activó "Incluir descripciones")
    if (includeDescriptions) {
      for (const x of expanded) {
        if (p.searchTokens.has(x)) return 15;
        if (x.length >= 3) {
          for (const tok of p.searchTokens) {
            if (isExactWordOrPlural(tok, x)) return 15;
            if (!catalogHasExact && x.length >= 4 && tok.startsWith(x)) return 10;
          }
        }
      }
    }

    return 0;
  }

  function scoreProductForSearch(p, terms) {
    if (terms.length === 0) return 1;
    let total = 0;
    for (const t of terms) {
      const s = scoreTermForProduct(p, t);
      if (s === 0) return 0;
      total += s;
    }
    return total;
  }

  function matchesPriceRange(precio, range) {
    if (!range) return true;
    if (!Number.isFinite(precio) || precio <= 0) return false;
    if (range.endsWith("+")) {
      const min = parseFloat(range.slice(0, -1));
      return precio >= min;
    }
    const [minStr, maxStr] = range.split("-");
    const min = parseFloat(minStr) || 0;
    const max = parseFloat(maxStr) || Infinity;
    return precio >= min && precio <= max;
  }

  function parseExtraImages(raw, mainUrl) {
    const cleanMain = String(mainUrl ?? "").trim();
    const seen = new Set();
    if (isHttpsUrl(cleanMain)) seen.add(cleanMain);
    const extras = [];
    for (const part of String(raw ?? "").split(/[\s,;|]+/)) {
      const u = part.trim();
      if (!isHttpsUrl(u) || seen.has(u)) continue;
      seen.add(u);
      extras.push(u);
    }
    return extras;
  }

  function parseBadgeInfo(raw) {
    const text = String(raw ?? "").trim();
    if (!text) return null;
    const v = normalizeText(text);
    if (v.includes("inmediat") || v === "stock local" || v === "en mano") {
      return { text, key: "inmediata", cls: "badge-immediate" };
    }
    if (v.includes("oferta") || v.includes("promo") || v.includes("descuento") || v.includes("sale")) {
      return { text, key: "oferta", cls: "badge-offer" };
    }
    if (v.includes("nuevo") || v.includes("ingreso") || v.includes("novedad")) {
      return { text, key: "nuevo", cls: "badge-new" };
    }
    return { text, key: v, cls: "badge-custom" };
  }

  function buildBadgeHtml(prod, isStatic = false) {
    const staticCls = isStatic ? " badge-static" : "";
    if (!prod.disponible) {
      return `<span class="badge badge-oos${staticCls}">Sin stock temporal</span>`;
    }
    const info = parseBadgeInfo(prod.etiqueta);
    if (!info) return "";
    return `<span class="badge ${info.cls}${staticCls}">${escapeHtml(info.text)}</span>`;
  }

  function capitalizeLabel(str) {
    return str.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
  }

  function parseVariants(rawCol, nombre, descripcion) {
    // 1. Columna explícita en Google Sheets ("colores" / "variantes")
    const colStr = String(rawCol ?? "").trim();
    if (colStr) {
      const opts = colStr
        .split(/[,;|\/]+/)
        .map(s => sanitizeText(s.trim(), 32))
        .filter(Boolean);
      const unique = Array.from(new Set(opts)).slice(0, 10);
      if (unique.length > 0) return { options: unique, hasGenericNote: false };
    }

    // 2. Detección automática en título / descripción
    const combined = `${nombre ?? ""}\n${descripcion ?? ""}`;
    const hasGenericNote = /variedad de colores|varios colores|varios dise[nñ]os/i.test(combined);
    const matches = combined.match(/(?:colores?\s+disponibles?\s*:|disponible\s+en(?:\s+color)?|vienen?\s+en)\s*([^\n.!]+)/gi) || [];
    if (matches.length === 0) {
      return { options: [], hasGenericNote };
    }

    const found = [];
    const seen = new Set();
    for (const chunk of matches) {
      let normChunk = normalizeText(chunk);
      for (const color of KNOWN_COLORS) {
        const re = new RegExp(`\\b${color.replace(/\s+/g, "\\s+")}\\b`, "i");
        if (re.test(normChunk)) {
          const baseKey = color.replace(/^(rosa barbie)$/, "rosa barbie");
          if (!seen.has(baseKey)) {
            seen.add(baseKey);
            found.push(capitalizeLabel(color));
          }
          // Evita que "rosa barbie" vuelva a coincidir con "rosa"
          normChunk = normChunk.replace(new RegExp(color.replace(/\s+/g, "\\s+"), "gi"), " ");
        }
      }
    }
    return {
      options: found.length >= 2 ? found.slice(0, 8) : [],
      hasGenericNote: hasGenericNote || found.length >= 2
    };
  }

  /* =====================================================================
     PARSER CSV RFC-4180
     ===================================================================== */
  function detectDelimiter(text) {
    const firstLine = text.split(/\r?\n/).find(l => l.trim() !== "") || "";
    let inQ = false;
    let commas = 0;
    let semis = 0;
    for (let i = 0; i < firstLine.length; i++) {
      const ch = firstLine[i];
      if (ch === '"') inQ = !inQ;
      else if (!inQ && ch === ",") commas++;
      else if (!inQ && ch === ";") semis++;
    }
    return semis > commas ? ";" : ",";
  }

  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    const delim = detectDelimiter(text);
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delim) {
          row.push(field);
          field = "";
        } else if (ch === "\r" && next === "\n") {
          row.push(field);
          rows.push(row);
          row = [];
          field = "";
          i++;
        } else if (ch === "\n" || ch === "\r") {
          row.push(field);
          rows.push(row);
          row = [];
          field = "";
        } else {
          field += ch;
        }
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    return rows.filter(r => r.some(cell => String(cell).trim() !== ""));
  }

  function normalizeProductRecord(raw, idx) {
    const id = String(raw.id ?? `ITEM-${idx + 1}`).trim();
    const nombre = String(raw.nombre ?? "").trim();
    if (!nombre) return null;
    const stockState = raw.stockState === "hidden" || raw.stockState === "temp_oos"
      ? raw.stockState
      : parseStockState(raw.disponible ?? "SI");
    if (stockState === "hidden") return null;
    const categoria = String(raw.categoria ?? "General").trim() || "General";
    const precio = parsePrice(raw.precio);
    const descripcion = cleanDescription(raw.descripcion);
    const imagen_url = String(raw.imagen_url ?? "").trim();
    const extraRaw = Array.isArray(raw.imagenes_extra) ? raw.imagenes_extra.join("\n") : (raw.imagenes_extra ?? "");
    const imagenes_extra = parseExtraImages(extraRaw, imagen_url);
    const etiqueta = String(raw.etiqueta ?? "").trim();
    const variantRaw = Array.isArray(raw.variantes) ? raw.variantes.join(", ") : (raw.variantes ?? raw.colores ?? "");
    const variantInfo = parseVariants(variantRaw, nombre, descripcion);
    const disponible = stockState === "available" && raw.disponible !== false;
    const searchData = buildSearchData(id, nombre, categoria, descripcion);

    return {
      id,
      nombre,
      categoria,
      precio,
      descripcion,
      imagen_url,
      imagenes_extra,
      etiqueta,
      variantes: variantInfo.options,
      hasVariantNote: variantInfo.hasGenericNote,
      stockState: disponible ? "available" : "temp_oos",
      disponible,
      orderIndex: idx + 1,
      ...searchData
    };
  }

  function rowsToProducts(rows) {
    if (rows.length < 2) return [];
    const headers = rows[0].map(h =>
      normalizeText(String(h ?? "").replace(/\u200b/g, "")).trim().replace(/[\s\-]+/g, "_")
    );

    const findCol = (aliases) => {
      for (const a of aliases) {
        const idx = headers.indexOf(a);
        if (idx !== -1) return idx;
      }
      return -1;
    };

    const iId = findCol(["id", "sku", "codigo"]);
    const iNombre = findCol(["nombre", "title", "titulo", "producto"]);
    const iCat = findCol(["categoria", "category", "rubro", "conjunto"]);
    const iPrecio = findCol(["precio", "price", "valor"]);
    const iDesc = findCol(["descripcion", "description", "detalle"]);
    const iImg = findCol(["imagen_url", "image_link", "image_url", "imagen", "foto", "foto_url"]);
    const iDisp = findCol(["disponible", "availability", "stock", "estado"]);
    const iEtiqueta = findCol(["etiqueta", "tag", "badge", "sello", "promocion"]);
    const iImgExtra = findCol(["imagenes_extra", "imagen_extra", "fotos_extra", "galeria", "additional_image_link", "imagenes"]);
    const iVariantes = findCol(["variantes", "colores", "color", "opciones"]);

    if (iNombre === -1 || (iDesc === -1 && iImg === -1)) {
      throw new Error(`Los encabezados recibidos (${headers.join(", ")}) no coinciden con la pestaña 'Catalogo'. Verificá que no se haya publicado 'A_Revisar'.`);
    }

    const products = [];
    for (let r = 1; r < rows.length; r++) {
      const cols = rows[r];
      const nombre = String(iNombre >= 0 ? cols[iNombre] ?? "" : "").trim();
      if (!nombre) continue;
      const item = normalizeProductRecord({
        id: iId >= 0 ? cols[iId] : `ITEM-${r}`,
        nombre,
        categoria: iCat >= 0 ? cols[iCat] : "General",
        precio: iPrecio >= 0 ? cols[iPrecio] : 0,
        descripcion: iDesc >= 0 ? cols[iDesc] : "",
        imagen_url: iImg >= 0 ? cols[iImg] : "",
        disponible: iDisp >= 0 ? cols[iDisp] : "SI",
        etiqueta: iEtiqueta >= 0 ? cols[iEtiqueta] : "",
        imagenes_extra: iImgExtra >= 0 ? cols[iImgExtra] : "",
        variantes: iVariantes >= 0 ? cols[iVariantes] : ""
      }, r - 1);
      if (item) products.push(item);
    }
    return products;
  }

  /* =====================================================================
     TOAST & FOCO ACCESIBLE
     ===================================================================== */
  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2300);
  }

  function trapFocus(container, e) {
    if (e.key !== "Tab") return;
    const focusables = Array.from(container.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter(el => el.offsetParent !== null);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  /* =====================================================================
     PERSISTENCIA: CARRITO, CLIENTE, FAVORITOS, VISTA
     ===================================================================== */
  function loadCart() {
    const clean = Object.create(null);
    try {
      const raw = localStorage.getItem(CONFIG.storageKey);
      const parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return clean;

      let added = 0;
      for (const [id, val] of Object.entries(parsed)) {
        if (!isSafeKey(id) || added >= CONFIG.maxDistinctCartItems) continue;
        if (typeof val === "number" || typeof val === "string") {
          const qty = sanitizeQty(val);
          if (qty > 0) {
            clean[id] = { qty, variant: "", lastPrice: null };
            added++;
          }
        } else if (val && typeof val === "object" && !Array.isArray(val)) {
          const qty = sanitizeQty(val.qty);
          if (qty > 0) {
            const lp = Number(val.lastPrice);
            clean[id] = {
              qty,
              variant: sanitizeText(val.variant ?? "", CONFIG.maxVariantLen).trim(),
              lastPrice: Number.isFinite(lp) && lp > 0 ? lp : null
            };
            added++;
          }
        }
      }
    } catch {
      return Object.create(null);
    }
    return clean;
  }

  function saveCart() {
    try {
      const plain = {};
      for (const [id, entry] of Object.entries(cart)) {
        if (!isSafeKey(id) || !entry) continue;
        const qty = sanitizeQty(entry.qty);
        if (qty <= 0) continue;
        plain[id] = {
          qty,
          variant: sanitizeText(entry.variant ?? "", CONFIG.maxVariantLen).trim(),
          lastPrice: Number.isFinite(entry.lastPrice) && entry.lastPrice > 0 ? entry.lastPrice : null
        };
      }
      localStorage.setItem(CONFIG.storageKey, JSON.stringify(plain));
    } catch { /* modo incógnito restringido */ }
  }

  function loadCustomer() {
    try {
      const raw = localStorage.getItem(CONFIG.customerKey);
      const parsed = raw ? JSON.parse(raw) : {};
      return {
        name: typeof parsed.name === "string" ? sanitizeText(parsed.name, CONFIG.maxCustNameLen) : "",
        zone: typeof parsed.zone === "string" ? sanitizeText(parsed.zone, CONFIG.maxCustZoneLen) : ""
      };
    } catch {
      return { name: "", zone: "" };
    }
  }

  function saveCustomer(name, zone) {
    try {
      localStorage.setItem(CONFIG.customerKey, JSON.stringify({
        name: sanitizeText(name, CONFIG.maxCustNameLen),
        zone: sanitizeText(zone, CONFIG.maxCustZoneLen)
      }));
    } catch { /* modo incógnito restringido */ }
  }

  function loadFavorites() {
    try {
      const raw = localStorage.getItem(CONFIG.favoritesKey);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr.filter(x => isSafeKey(x)) : []);
    } catch {
      return new Set();
    }
  }

  function saveFavorites() {
    try {
      localStorage.setItem(CONFIG.favoritesKey, JSON.stringify(Array.from(favorites)));
    } catch { /* modo incógnito */ }
  }

  function loadViewState() {
    try {
      const raw = sessionStorage.getItem(CONFIG.viewStateKey);
      const p = raw ? JSON.parse(raw) : null;
      if (!p || typeof p !== "object") return null;
      return {
        category: typeof p.category === "string" && p.category ? p.category : "Todas",
        tagFilter: typeof p.tagFilter === "string" ? p.tagFilter : "",
        search: typeof p.search === "string" ? sanitizeText(p.search, CONFIG.maxSearchLen) : "",
        sort: VALID_SORTS.has(p.sort) ? p.sort : "orden",
        priceRange: typeof p.priceRange === "string" ? p.priceRange : "",
        onlyAvailable: Boolean(p.onlyAvailable),
        onlyFavorites: Boolean(p.onlyFavorites),
        includeDescriptions: Boolean(p.includeDescriptions),
        visibleCount: Math.max(CONFIG.productosPorPagina, parseInt(p.visibleCount, 10) || CONFIG.productosPorPagina),
        activeProductId: typeof p.activeProductId === "string" ? p.activeProductId : ""
      };
    } catch {
      return null;
    }
  }

  function saveViewState() {
    try {
      sessionStorage.setItem(CONFIG.viewStateKey, JSON.stringify({
        category: currentCategory,
        tagFilter: currentTagFilter,
        search: currentSearch,
        sort: currentSort,
        priceRange: currentPriceRange,
        onlyAvailable,
        onlyFavorites,
        includeDescriptions,
        visibleCount,
        activeProductId: activeProduct ? activeProduct.id : pendingProductId
      }));
    } catch { /* modo incógnito o almacenamiento restringido */ }
  }

  /* =====================================================================
     HELPERS DE PRODUCTOS, CARRITO Y CAMBIOS DE PRECIO
     ===================================================================== */
  function getProductById(id) {
    return allProducts.find(p => p.id === id);
  }

  function getCartEntry(id) {
    return Object.prototype.hasOwnProperty.call(cart, id) ? cart[id] : null;
  }

  function getCartQty(id) {
    const entry = getCartEntry(id);
    return entry ? sanitizeQty(entry.qty) : 0;
  }

  function formatCartTotal(total, hasConsultPrice) {
    if (total > 0 && hasConsultPrice) return `${formatPrice(total)} + a consultar`;
    if (total > 0) return formatPrice(total);
    return hasConsultPrice ? "A consultar" : "$ 0";
  }

  function detectCartPriceChanges(products) {
    const byId = new Map(products.map(p => [p.id, p]));
    let dirty = false;
    priceChanges.clear();

    for (const [id, entry] of Object.entries(cart)) {
      const prod = byId.get(id);
      if (!prod) continue;
      if (entry.lastPrice === null) {
        entry.lastPrice = prod.precio > 0 ? prod.precio : null;
        dirty = true;
      } else if (entry.lastPrice > 0 && prod.precio > 0 && Math.abs(entry.lastPrice - prod.precio) > 0.01) {
        priceChanges.set(id, {
          id,
          nombre: prod.nombre,
          oldPrice: entry.lastPrice,
          newPrice: prod.precio
        });
      }
    }
    if (dirty) saveCart();
  }

  function acknowledgePriceChanges() {
    for (const [id, ch] of priceChanges.entries()) {
      const entry = getCartEntry(id);
      if (entry) entry.lastPrice = ch.newPrice;
    }
    priceChanges.clear();
    saveCart();
    updateCartUI();
    showToast("Precios actualizados confirmados");
  }

  function getCartStats() {
    let count = 0;
    let total = 0;
    let hasOutOfStock = false;
    let hasConsultPrice = false;
    const items = [];

    for (const [id, entry] of Object.entries(cart)) {
      if (!isSafeKey(id) || !entry) continue;
      const q = sanitizeQty(entry.qty);
      if (q <= 0) continue;
      const prod = getProductById(id);
      if (!prod) continue;
      if (!prod.disponible) hasOutOfStock = true;
      else if (prod.precio > 0) total += prod.precio * q;
      else hasConsultPrice = true;
      count += q;
      items.push({
        prod,
        qty: q,
        variant: sanitizeText(entry.variant ?? "", CONFIG.maxVariantLen).trim(),
        priceChange: priceChanges.get(id) || null
      });
    }
    return { count, total, hasOutOfStock, hasConsultPrice, items };
  }

  function addToCart(id, delta = 1, explicitVariant = null) {
    if (!isSafeKey(id)) return;
    const prod = getProductById(id);
    if (!prod || !prod.disponible) return;
    const existing = getCartEntry(id);
    const currentQty = existing ? sanitizeQty(existing.qty) : 0;

    if (!existing && delta > 0 && Object.keys(cart).length >= CONFIG.maxDistinctCartItems) {
      showToast(`Llegaste al máximo de ${CONFIG.maxDistinctCartItems} productos distintos`);
      return;
    }

    const rawNext = currentQty + delta;
    if (rawNext > CONFIG.maxQtyPerItem) {
      showToast(`Máximo ${CONFIG.maxQtyPerItem} unidades por producto`);
      return;
    }

    if (rawNext <= 0) {
      delete cart[id];
      priceChanges.delete(id);
    } else {
      const nextVariant = explicitVariant !== null
        ? sanitizeText(explicitVariant, CONFIG.maxVariantLen).trim()
        : (existing ? existing.variant : "");
      cart[id] = {
        qty: rawNext,
        variant: nextVariant,
        lastPrice: prod.precio > 0 ? prod.precio : null
      };
      priceChanges.delete(id);
    }
    saveCart();
    updateCartUI();
    updateCardAction(id);
    if (activeProduct && activeProduct.id === id) renderModalPrimaryRow(prod);
    if (delta > 0 && rawNext === 1) showToast("Agregado a tu pedido");
  }

  function updateCartVariant(id, variantText) {
    const entry = getCartEntry(id);
    if (!entry) return;
    entry.variant = sanitizeText(variantText, CONFIG.maxVariantLen).trim();
    saveCart();
  }

  function removeFromCart(id) {
    delete cart[id];
    priceChanges.delete(id);
    saveCart();
    updateCartUI();
    updateCardAction(id);
    if (activeProduct && activeProduct.id === id) renderModalPrimaryRow(activeProduct);
  }

  function clearCart() {
    if (Object.keys(cart).length === 0) return;
    if (!confirm("¿Querés vaciar todo tu pedido?")) return;
    cart = Object.create(null);
    priceChanges.clear();
    saveCart();
    updateCartUI();
    renderCards();
    if (activeProduct) renderModalPrimaryRow(activeProduct);
    showToast("Pedido vaciado");
  }

  function addAllFavoritesToCart() {
    let added = 0;
    let skipped = 0;
    for (const id of favorites) {
      const prod = getProductById(id);
      if (!prod || !prod.disponible) {
        skipped++;
        continue;
      }
      if (getCartQty(id) === 0) {
        if (Object.keys(cart).length >= CONFIG.maxDistinctCartItems) break;
        cart[id] = {
          qty: 1,
          variant: "",
          lastPrice: prod.precio > 0 ? prod.precio : null
        };
        added++;
      }
    }
    saveCart();
    updateCartUI();
    renderCards();
    if (added > 0) {
      showToast(skipped > 0
        ? `Sumamos ${added} favorito(s) (${skipped} sin stock)`
        : `Sumamos ${added} favorito(s) a tu pedido`);
    } else {
      showToast(skipped > 0
        ? "Tus favoritos están sin stock temporal"
        : "Tus favoritos disponibles ya estaban en el pedido");
    }
  }

  /* =====================================================================
     FAVORITOS
     ===================================================================== */
  function updateCardFavButton(id) {
    const btn = document.querySelector(`[data-card-id="${cssEscapeSafe(id)}"] .fav-btn`);
    if (!btn) return;
    const isFav = favorites.has(id);
    btn.classList.toggle("active", isFav);
    btn.setAttribute("aria-pressed", String(isFav));
    btn.setAttribute("aria-label", isFav ? "Quitar de favoritos" : "Guardar en favoritos");
    btn.title = isFav ? "Quitar de favoritos" : "Guardar en favoritos";
    btn.textContent = isFav ? "♥" : "♡";
  }

  function updateModalFavButton(prod) {
    const btn = document.getElementById("modal-fav-btn");
    if (!btn || !prod) return;
    const isFav = favorites.has(prod.id);
    btn.classList.toggle("active", isFav);
    btn.setAttribute("aria-pressed", String(isFav));
    btn.textContent = isFav ? "♥ Guardado" : "♡ Guardar";
  }

  function toggleFavorite(id) {
    const prod = getProductById(id);
    if (!prod) return;
    if (favorites.has(id)) {
      favorites.delete(id);
      showToast("Quitado de favoritos");
    } else {
      favorites.add(id);
      showToast("Guardado en favoritos");
    }
    saveFavorites();
    updateCardFavButton(id);
    if (activeProduct && activeProduct.id === id) updateModalFavButton(prod);
    renderCategories();
    renderFavActionsBar();
    if (onlyFavorites || currentCategory === "__favs__") {
      applyFilters();
    }
  }

  /* =====================================================================
     MENSAJES DE WHATSAPP (solo dígitos y URL HTTPS segura)
     ===================================================================== */
  function buildWaUrl(message) {
    const digits = String(CONFIG.whatsapp).replace(/\D/g, "");
    const safeMsg = sanitizeText(message, 2500);
    return `https://wa.me/${digits}?text=${encodeURIComponent(safeMsg)}`;
  }

  function buildSingleMessage(prod, variant = "") {
    const estado = prod.disponible
      ? "consultar disponibilidad (por encargo)"
      : "consultar cuándo vuelve a entrar";
    const precioTxt = prod.precio > 0 ? ` — ${formatPrice(prod.precio)}` : "";
    const varTxt = variant ? ` (Opción: ${variant})` : "";
    return `Hola ${CONFIG.nombreTienda}! Quiero ${estado} de:\n\n• [${prod.id}] ${prod.nombre}${varTxt}${precioTxt}\n\n(Entiendo que se confirma stock antes de abonar.)`;
  }

  function buildFavoritesMessage() {
    const favProds = Array.from(favorites).map(id => getProductById(id)).filter(Boolean);
    const lines = [
      `Hola ${CONFIG.nombreTienda}! Quería consultar por mis productos favoritos:`,
      ""
    ];
    favProds.slice(0, 25).forEach(p => {
      const precioTxt = p.precio > 0 ? ` — ${formatPrice(p.precio)}` : " — (a consultar)";
      const oosTxt = p.disponible ? "" : " [sin stock temporal]";
      lines.push(`• [${p.id}] ${p.nombre}${precioTxt}${oosTxt}`);
    });
    if (favProds.length > 25) lines.push(`...y ${favProds.length - 25} producto(s) más.`);
    lines.push("", "(Entiendo que se confirma stock antes de abonar.)");
    return lines.join("\n");
  }

  function buildCartMessage() {
    const { items, total, hasConsultPrice } = getCartStats();
    const disponibles = items.filter(i => i.prod.disponible);
    const nombre = sanitizeText(document.getElementById("cust-name")?.value || "", CONFIG.maxCustNameLen).trim();
    const zona = sanitizeText(document.getElementById("cust-zone")?.value || "", CONFIG.maxCustZoneLen).trim();
    const nota = sanitizeText(document.getElementById("cust-note")?.value || "", CONFIG.maxCustNoteLen).trim();

    const lines = [
      `Hola ${CONFIG.nombreTienda}! Quiero consultar disponibilidad (por encargo) de:`,
      ""
    ];
    disponibles.forEach(({ prod, qty, variant }) => {
      const sub = prod.precio > 0
        ? ` — ${formatPrice(prod.precio * qty)}`
        : " — (precio a consultar)";
      const varTxt = variant ? ` (${variant})` : "";
      lines.push(`• ${qty}x [${prod.id}] ${prod.nombre}${varTxt}${sub}`);
    });
    if (total > 0) {
      lines.push("", `Total estimado: ${formatCartTotal(total, hasConsultPrice)}`);
    } else if (hasConsultPrice) {
      lines.push("", "Total estimado: A consultar");
    }
    if (nombre) lines.push(`Nombre: ${nombre}`);
    if (zona) lines.push(`Zona: ${zona}`);
    if (nota) lines.push(`Nota: ${nota}`);
    lines.push("", "(Entiendo que el stock se confirma antes de abonar.)");
    return lines.join("\n");
  }

  /* =====================================================================
     RENDERIZADO: SKELETON, TAGS, CATEGORÍAS, FAVORITOS, GRILLA
     ===================================================================== */
  function renderSkeletons(count = 8) {
    const grid = document.getElementById("grid");
    grid.innerHTML = Array.from({ length: count }).map(() => `
      <div class="skeleton-card" aria-hidden="true">
        <div class="skel-block skel-img"></div>
        <div class="skel-block skel-line short"></div>
        <div class="skel-block skel-line"></div>
        <div class="skel-block skel-line price"></div>
      </div>
    `).join("");
  }

  function renderError(message) {
    document.getElementById("results-count").textContent = "No pudimos cargar el catálogo";
    setVisible(document.getElementById("load-more-wrap"), false);
    document.getElementById("grid").innerHTML = `
      <div class="state-box">
        <h2>Hubo un problema al cargar los productos</h2>
        <p>${escapeHtml(message)}</p>
        <button type="button" class="btn btn-primary" data-ui-action="retry-load">Reintentar</button>
      </div>
    `;
  }

  function renderTagFilters() {
    const wrap = document.getElementById("tag-filters");
    if (!wrap) return;
    const tagMap = new Map();
    for (const p of allProducts) {
      const info = parseBadgeInfo(p.etiqueta);
      if (!info) continue;
      if (!tagMap.has(info.key)) {
        tagMap.set(info.key, { key: info.key, label: info.text, count: 0 });
      }
      tagMap.get(info.key).count++;
    }

    if (tagMap.size === 0) {
      currentTagFilter = "";
      wrap.innerHTML = "";
      setVisible(wrap, false);
      return;
    }

    if (currentTagFilter && !tagMap.has(currentTagFilter)) {
      currentTagFilter = "";
    }

    setVisible(wrap, true);
    wrap.innerHTML = Array.from(tagMap.values()).map(tag => {
      const isImm = tag.key === "inmediata";
      const activeCls = currentTagFilter === tag.key ? "active" : "";
      return `<button type="button" class="tag-chip ${isImm ? "tag-chip-immediate" : ""} ${activeCls}" data-tag-key="${escapeHtml(tag.key)}">${escapeHtml(tag.label)} (${tag.count})</button>`;
    }).join("");
  }

  function renderFavActionsBar() {
    const bar = document.getElementById("fav-actions-bar");
    if (!bar) return;
    const show = (currentCategory === "__favs__" || onlyFavorites) && favorites.size > 0;
    setVisible(bar, show);
    if (!show) {
      bar.innerHTML = "";
      return;
    }
    const favCount = Array.from(favorites).filter(id => Boolean(getProductById(id))).length;
    if (favCount === 0) {
      setVisible(bar, false);
      bar.innerHTML = "";
      return;
    }
    const waHref = escapeHtml(buildWaUrl(buildFavoritesMessage()));
    bar.innerHTML = `
      <span>Tenés <strong>${favCount}</strong> producto${favCount === 1 ? "" : "s"} en favoritos</span>
      <div class="fav-actions-btns">
        <button type="button" class="btn btn-primary btn-sm" data-fav-action="to-cart">Pasar favoritos al pedido</button>
        <a class="btn btn-wa-soft btn-sm" href="${waHref}" target="_blank" rel="noopener noreferrer">Consultar favoritos por WhatsApp</a>
      </div>
    `;
  }

  function renderCategories() {
    const counts = new Map();
    let favCount = 0;
    allProducts.forEach(p => {
      counts.set(p.categoria, (counts.get(p.categoria) || 0) + 1);
      if (favorites.has(p.id)) favCount++;
    });
    const sortedCats = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"));

    const container = document.getElementById("categories");
    const allBtn = `<button type="button" class="cat-chip ${currentCategory === "Todas" && !onlyFavorites ? "active" : ""}" data-cat="Todas">Todas <span class="cat-count">${allProducts.length}</span></button>`;
    const favBtn = (favCount > 0 || currentCategory === "__favs__" || onlyFavorites)
      ? `<button type="button" class="cat-chip cat-chip-fav ${currentCategory === "__favs__" ? "active" : ""}" data-cat="__favs__">♥ Favoritos <span class="cat-count">${favCount}</span></button>`
      : "";
    const catBtns = sortedCats.map(([cat, cnt]) => `
      <button type="button" class="cat-chip ${currentCategory === cat ? "active" : ""}" data-cat="${escapeHtml(cat)}">
        ${escapeHtml(cat)} <span class="cat-count">${cnt}</span>
      </button>
    `).join("");
    container.innerHTML = allBtn + favBtn + catBtns;
  }

  function applyFilters() {
    const terms = tokenizeText(currentSearch);
    const scored = [];

    for (const p of allProducts) {
      if (currentCategory === "__favs__" && !favorites.has(p.id)) continue;
      if (currentCategory !== "Todas" && currentCategory !== "__favs__" && p.categoria !== currentCategory) continue;
      if (onlyFavorites && !favorites.has(p.id)) continue;
      if (onlyAvailable && !p.disponible) continue;
      if (currentTagFilter) {
        const info = parseBadgeInfo(p.etiqueta);
        if (!info || info.key !== currentTagFilter) continue;
      }
      if (!matchesPriceRange(p.precio, currentPriceRange)) continue;
      const score = scoreProductForSearch(p, terms);
      if (score === 0) continue;
      scored.push({ p, score });
    }

    scored.sort((a, b) => {
      if (a.p.disponible !== b.p.disponible) return a.p.disponible ? -1 : 1;
      switch (currentSort) {
        case "precio-asc":  return (a.p.precio || 1e15) - (b.p.precio || 1e15);
        case "precio-desc": return b.p.precio - a.p.precio;
        case "nombre-asc":  return a.p.nombre.localeCompare(b.p.nombre, "es");
        case "nombre-desc": return b.p.nombre.localeCompare(a.p.nombre, "es");
        default: {
          if (terms.length > 0 && b.score !== a.score) return b.score - a.score;
          return a.p.orderIndex - b.p.orderIndex;
        }
      }
    });

    filteredProducts = scored.map(x => x.p);

    const hasFilter =
      currentCategory !== "Todas" ||
      currentTagFilter !== "" ||
      terms.length > 0 ||
      onlyAvailable ||
      onlyFavorites ||
      includeDescriptions ||
      currentPriceRange !== "" ||
      currentSort !== "orden";

    setVisible(document.getElementById("reset-filters"), hasFilter);
    setVisible(document.getElementById("copy-filter-link"), hasFilter);

    renderFavActionsBar();
    saveViewState();
    renderCards();
  }

  /* Fix completo: sincroniza variables JS, DOM y paginación */
  function searchInAllCategories() {
    currentCategory = "Todas";
    currentTagFilter = "";
    onlyFavorites = false;
    onlyAvailable = false;
    currentPriceRange = "";
    visibleCount = CONFIG.productosPorPagina;

    const favEl = document.getElementById("only-favorites");
    const availEl = document.getElementById("only-available");
    const priceEl = document.getElementById("price-filter");
    if (favEl) favEl.checked = false;
    if (availEl) availEl.checked = false;
    if (priceEl) priceEl.value = "";

    renderTagFilters();
    renderCategories();
    applyFilters();
  }

  function resetAllFilters() {
    currentCategory = "Todas";
    currentTagFilter = "";
    currentSearch = "";
    currentSort = "orden";
    currentPriceRange = "";
    onlyAvailable = false;
    onlyFavorites = false;
    includeDescriptions = false;
    visibleCount = CONFIG.productosPorPagina;

    document.getElementById("search-input").value = "";
    document.getElementById("clear-search").classList.remove("visible");
    const priceEl = document.getElementById("price-filter");
    if (priceEl) priceEl.value = "";
    document.getElementById("sort-select").value = "orden";
    document.getElementById("only-available").checked = false;
    const favEl = document.getElementById("only-favorites");
    if (favEl) favEl.checked = false;
    const descEl = document.getElementById("include-descriptions");
    if (descEl) descEl.checked = false;

    renderTagFilters();
    renderCategories();
    applyFilters();
  }

  function buildActionHtml(p) {
    if (!p.disponible) {
      return `<a class="btn btn-wa-soft" href="${escapeHtml(buildWaUrl(buildSingleMessage(p)))}" target="_blank" rel="noopener noreferrer">Consultar ingreso</a>`;
    }
    const qty = getCartQty(p.id);
    return qty > 0
      ? `<div class="qty-stepper" aria-label="Cantidad en pedido">
           <button type="button" data-action="dec" data-id="${escapeHtml(p.id)}" aria-label="Restar uno">−</button>
           <span>${qty}</span>
           <button type="button" data-action="inc" data-id="${escapeHtml(p.id)}" aria-label="Sumar uno">+</button>
         </div>`
      : `<button type="button" class="btn btn-primary" data-action="add" data-id="${escapeHtml(p.id)}">Agregar</button>`;
  }

  function updateCardAction(id) {
    const prod = getProductById(id);
    if (!prod) return;
    const card = document.querySelector(`[data-card-id="${cssEscapeSafe(id)}"]`);
    const slot = card?.querySelector(".card-action-slot");
    if (slot) slot.innerHTML = buildActionHtml(prod);
  }

  function renderCards() {
    const grid = document.getElementById("grid");
    const meta = document.getElementById("results-count");
    const loadMoreWrap = document.getElementById("load-more-wrap");
    const loadMoreBtn = document.getElementById("load-more-btn");

    if (filteredProducts.length === 0) {
      meta.textContent = "0 productos encontrados";
      setVisible(loadMoreWrap, false);

      const terms = tokenizeText(currentSearch);
      const searchLabel = (currentSearch || "").trim();

      let otherCatMatches = 0;
      if ((currentCategory !== "Todas" || onlyFavorites || onlyAvailable || currentPriceRange || currentTagFilter) && terms.length > 0) {
        otherCatMatches = allProducts.filter(p => scoreProductForSearch(p, terms) > 0).length;
      }

      const waMsg = searchLabel
        ? `Hola ${CONFIG.nombreTienda}! Busqué "${searchLabel}" en el catálogo y no lo encontré. ¿Lo pueden conseguir por encargo?`
        : `Hola ${CONFIG.nombreTienda}! Quería consultar por un producto por encargo.`;
      const waBtnHtml = `<a class="btn btn-outline" href="${escapeHtml(buildWaUrl(waMsg))}" target="_blank" rel="noopener noreferrer">Consultar por WhatsApp</a>`;

      const switchCatBtnHtml = otherCatMatches > 0
        ? `<button type="button" class="btn btn-primary" data-ui-action="search-all">Buscar en Todas (${otherCatMatches})</button>`
        : `<button type="button" class="btn btn-primary" data-ui-action="reset-filters">Ver todo el catálogo</button>`;

      const msgText = otherCatMatches > 0
        ? `Con los filtros actuales no hay coincidencias para "${escapeHtml(searchLabel)}", pero encontramos ${otherCatMatches} en todo el catálogo.`
        : (onlyFavorites || currentCategory === "__favs__"
            ? "Todavía no tenés favoritos que coincidan con esta búsqueda."
            : "Probá con otra palabra, activá \"Incluir descripciones\" o consultanos si lo conseguimos por encargo.");

      grid.innerHTML = `
        <div class="state-box">
          <h2>No encontramos resultados</h2>
          <p>${msgText}</p>
          <div class="empty-actions-row">
            ${switchCatBtnHtml}
            ${otherCatMatches > 0 ? `<button type="button" class="btn btn-outline" data-ui-action="reset-filters">Limpiar filtros</button>` : ""}
            ${waBtnHtml}
          </div>
        </div>
      `;
      return;
    }

    const shown = filteredProducts.slice(0, visibleCount);
    meta.textContent = `Mostrando ${shown.length} de ${filteredProducts.length} productos`;

    grid.innerHTML = shown.map((p, index) => {
      const imgSrc = escapeHtml(safeImageUrl(p.imagen_url));
      const isPriority = index < 4;
      const badgeHtml = buildBadgeHtml(p, false);
      const isFav = favorites.has(p.id);

      return `
        <article class="card ${p.disponible ? "" : "out-of-stock"}" data-card-id="${escapeHtml(p.id)}">
          <div class="card-media" data-action="open" data-id="${escapeHtml(p.id)}">
            ${badgeHtml}
            <button type="button" class="fav-btn ${isFav ? "active" : ""}" data-action="fav" data-id="${escapeHtml(p.id)}" aria-pressed="${isFav}" aria-label="${isFav ? "Quitar de favoritos" : "Guardar en favoritos"}" title="${isFav ? "Quitar de favoritos" : "Guardar en favoritos"}">${isFav ? "♥" : "♡"}</button>
            <img class="card-img" referrerpolicy="no-referrer" src="${imgSrc}" alt="${escapeHtml(p.nombre)}" loading="${isPriority ? "eager" : "lazy"}" ${isPriority ? 'fetchpriority="high"' : ""} decoding="async" />
            <span class="sku-tag">${escapeHtml(p.id)}</span>
          </div>
          <div class="card-body">
            <div class="card-cat">${escapeHtml(p.categoria)}</div>
            <h3 class="card-title" data-action="open" data-id="${escapeHtml(p.id)}">${escapeHtml(p.nombre)}</h3>
            <div class="card-price-wrap">
              <div class="card-price">${escapeHtml(formatPrice(p.precio))}</div>
              <span class="card-price-note">${p.disponible ? "Precio estimado por encargo" : "Consultar disponibilidad"}</span>
              <div class="card-actions">
                <div class="card-action-slot">${buildActionHtml(p)}</div>
                <button type="button" class="btn btn-outline" data-action="open" data-id="${escapeHtml(p.id)}" aria-label="Ver detalles de ${escapeHtml(p.nombre)}">Ver</button>
              </div>
            </div>
          </div>
        </article>
      `;
    }).join("");

    const remaining = filteredProducts.length - shown.length;
    if (remaining > 0) {
      setVisible(loadMoreWrap, true);
      loadMoreBtn.textContent = `Cargar más (quedan ${remaining})`;
    } else {
      setVisible(loadMoreWrap, false);
    }
  }

  /* =====================================================================
     MODAL DE PRODUCTO, VARIANTES, GALERÍA Y RELACIONADOS
     ===================================================================== */
  function renderModalVariants(prod) {
    const box = document.getElementById("modal-variant-box");
    const chipsWrap = document.getElementById("modal-variant-chips");
    const input = document.getElementById("modal-variant-input");
    if (!box || !chipsWrap || !input) return;

    const entry = getCartEntry(prod.id);
    const savedVariant = entry ? entry.variant : "";
    const showBox = prod.disponible && (prod.variantes.length > 0 || prod.hasVariantNote || savedVariant.length > 0);
    setVisible(box, showBox);
    if (!showBox) {
      pendingModalVariant = "";
      chipsWrap.innerHTML = "";
      input.value = "";
      return;
    }

    pendingModalVariant = savedVariant;
    input.value = savedVariant;
    if (prod.variantes.length > 0) {
      chipsWrap.innerHTML = prod.variantes.map(v => {
        const active = normalizeText(v) === normalizeText(savedVariant);
        return `<button type="button" class="variant-chip ${active ? "active" : ""}" data-variant-choice="${escapeHtml(v)}">${escapeHtml(v)}</button>`;
      }).join("");
    } else {
      chipsWrap.innerHTML = "";
    }
  }

  function updateModalWaLink() {
    if (!activeProduct) return;
    const link = document.getElementById("modal-wa-single");
    if (!link) return;
    link.href = buildWaUrl(buildSingleMessage(activeProduct, pendingModalVariant));
  }

  function renderModalPrimaryRow(prod) {
    const row = document.getElementById("modal-primary-row");
    if (!row) return;
    if (!prod.disponible) {
      row.innerHTML = `<button type="button" class="btn btn-outline btn-disabled-oos" disabled>Sin stock temporal</button>`;
      return;
    }
    const qty = getCartQty(prod.id);
    if (qty > 0) {
      row.innerHTML = `
        <div class="qty-stepper qty-stepper-lg">
          <button type="button" id="modal-dec" aria-label="Restar uno">−</button>
          <span>${qty} en tu pedido</span>
          <button type="button" id="modal-inc" aria-label="Sumar uno">+</button>
        </div>
        <button type="button" class="btn btn-primary btn-go-cart" id="modal-go-cart">Ver pedido</button>
      `;
      document.getElementById("modal-dec").addEventListener("click", () => addToCart(prod.id, -1));
      document.getElementById("modal-inc").addEventListener("click", () => addToCart(prod.id, 1));
      document.getElementById("modal-go-cart").addEventListener("click", () => {
        const fromModalHistory = Boolean(history.state && history.state.overlay === "modal");
        closeModal({ skipHistory: true });
        openCart({ replaceHistory: fromModalHistory });
      });
    } else {
      row.innerHTML = `<button type="button" class="btn btn-primary btn-add-lg" id="modal-add">Agregar al pedido</button>`;
      document.getElementById("modal-add").addEventListener("click", () => addToCart(prod.id, 1, pendingModalVariant));
    }
  }

  function getProductImages(prod) {
    const imgs = [];
    const seen = new Set();
    for (const raw of [prod.imagen_url, ...(Array.isArray(prod.imagenes_extra) ? prod.imagenes_extra : [])]) {
      const clean = String(raw ?? "").trim();
      if (!isHttpsUrl(clean) || seen.has(clean)) continue;
      seen.add(clean);
      imgs.push(clean);
    }
    return imgs.length > 0 ? imgs : [PLACEHOLDER_IMG];
  }

  function renderGallery(prod) {
    const imgEl = document.getElementById("modal-img");
    const prevBtn = document.getElementById("gallery-prev");
    const nextBtn = document.getElementById("gallery-next");
    const counter = document.getElementById("gallery-counter");
    const thumbs = document.getElementById("modal-thumbs");
    if (!imgEl || galleryImages.length === 0) return;

    galleryIndex = ((galleryIndex % galleryImages.length) + galleryImages.length) % galleryImages.length;
    delete imgEl.dataset.fallbackApplied;
    imgEl.src = galleryImages[galleryIndex];
    imgEl.alt = prod ? prod.nombre : "";

    const hasMulti = galleryImages.length > 1;
    prevBtn?.classList.toggle("show", hasMulti);
    nextBtn?.classList.toggle("show", hasMulti);
    if (counter) {
      counter.classList.toggle("show", hasMulti);
      counter.textContent = `${galleryIndex + 1} / ${galleryImages.length}`;
    }
    if (thumbs) {
      thumbs.classList.toggle("show", hasMulti);
      if (hasMulti) {
        thumbs.innerHTML = galleryImages.map((src, i) => `
          <button type="button" class="modal-thumb ${i === galleryIndex ? "active" : ""}" data-thumb-idx="${i}" aria-label="Ver foto ${i + 1}">
            <img referrerpolicy="no-referrer" src="${escapeHtml(src)}" alt="" />
          </button>
        `).join("");
      } else {
        thumbs.innerHTML = "";
      }
    }
  }

  function stepGallery(delta) {
    if (galleryImages.length <= 1) return;
    galleryIndex += delta;
    renderGallery(activeProduct);
  }

  function renderRelatedProducts(prod) {
    const wrap = document.getElementById("modal-related");
    const grid = document.getElementById("related-grid");
    if (!wrap || !grid) return;

    const titleTokens = new Set(tokenizeText(prod.nombre).filter(t => t.length >= 3));
    const candidates = allProducts
      .filter(p => p.id !== prod.id && p.categoria === prod.categoria)
      .map(p => {
        let score = p.disponible ? 1 : -5;
        for (const t of tokenizeText(p.nombre)) {
          if (titleTokens.has(t)) score += 3;
        }
        return { p, score };
      })
      .sort((a, b) => b.score - a.score || a.p.orderIndex - b.p.orderIndex)
      .slice(0, 4)
      .map(x => x.p);

    if (candidates.length === 0) {
      setVisible(wrap, false);
      grid.innerHTML = "";
      return;
    }

    setVisible(wrap, true);
    grid.innerHTML = candidates.map(r => `
      <button type="button" class="related-card" data-related-id="${escapeHtml(r.id)}">
        <img referrerpolicy="no-referrer" src="${escapeHtml(safeImageUrl(r.imagen_url))}" alt="${escapeHtml(r.nombre)}" loading="lazy" />
        <div class="related-info">
          <div class="related-name">${escapeHtml(r.nombre)}</div>
          <div class="related-price">${escapeHtml(formatPrice(r.precio))}</div>
        </div>
      </button>
    `).join("");
  }

  function openModal(id, opts = {}) {
    const prod = getProductById(id);
    if (!prod) return;
    const pushHistory = opts.pushHistory !== false;
    activeProduct = prod;
    pendingProductId = "";
    saveViewState();

    galleryImages = getProductImages(prod);
    galleryIndex = 0;
    renderGallery(prod);

    document.getElementById("modal-id").textContent = prod.id;
    document.getElementById("modal-cat").textContent = prod.categoria;
    document.getElementById("modal-status").innerHTML = buildBadgeHtml(prod, true);
    document.getElementById("modal-title").textContent = prod.nombre;
    document.getElementById("modal-price").textContent = formatPrice(prod.precio);
    document.getElementById("modal-desc").textContent = prod.descripcion || "Consultanos por WhatsApp para más detalles de este producto.";

    renderModalVariants(prod);
    updateModalWaLink();
    updateModalFavButton(prod);
    renderModalPrimaryRow(prod);
    renderRelatedProducts(prod);

    const overlay = document.getElementById("product-overlay");
    overlay.classList.add("open");
    overlay.setAttribute("aria-hidden", "false");
    syncBodyScroll();
    if (pushHistory) {
      try {
        history.pushState({ overlay: "modal", id: prod.id }, "", `#${encodeURIComponent(prod.id)}`);
      } catch { /* contexto restringido */ }
    }
    document.getElementById("modal-close")?.focus();
  }

  function closeModal(opts = {}) {
    const overlay = document.getElementById("product-overlay");
    if (!overlay.classList.contains("open") && !activeProduct) return;
    const fromPopstate = Boolean(opts && opts.fromPopstate);
    const skipHistory = Boolean(opts && opts.skipHistory);
    overlay.classList.remove("open");
    overlay.setAttribute("aria-hidden", "true");
    activeProduct = null;
    pendingProductId = "";
    pendingModalVariant = "";
    syncBodyScroll();
    saveViewState();
    if (!fromPopstate && !skipHistory) {
      if (history.state && history.state.overlay === "modal") {
        try { history.back(); } catch { /* contexto restringido */ }
      } else if (location.hash) {
        try {
          history.replaceState(null, "", location.href.split("#")[0]);
        } catch { /* contexto restringido */ }
      }
    }
  }

  /* =====================================================================
     MODAL DE ENVÍOS, PAGOS Y CANALES OFICIALES
     ===================================================================== */
  function openInfoModal(opts = {}) {
    const pushHistory = opts.pushHistory !== false;
    const overlay = document.getElementById("info-overlay");
    if (!overlay) return;
    overlay.classList.add("open");
    overlay.setAttribute("aria-hidden", "false");
    syncBodyScroll();
    if (pushHistory) {
      try {
        history.pushState({ overlay: "info" }, "", location.href.split("#")[0]);
      } catch { /* contexto restringido */ }
    }
    document.getElementById("info-modal-close")?.focus();
  }

  function closeInfoModal(opts = {}) {
    const overlay = document.getElementById("info-overlay");
    if (!overlay || !overlay.classList.contains("open")) return;
    const fromPopstate = Boolean(opts && opts.fromPopstate);
    overlay.classList.remove("open");
    overlay.setAttribute("aria-hidden", "true");
    syncBodyScroll();
    if (!fromPopstate && history.state && history.state.overlay === "info") {
      try { history.back(); } catch { /* contexto restringido */ }
    }
  }

  /* =====================================================================
     CARRITO LATERAL
     ===================================================================== */
  function updateCartUI() {
    const { count, total, hasOutOfStock, hasConsultPrice, items } = getCartStats();
    const badge = document.getElementById("cart-badge");
    badge.textContent = count;
    badge.classList.toggle("empty", count === 0);

    const floatBar = document.getElementById("floating-cart");
    document.getElementById("float-count").textContent = count === 1 ? "1 producto" : `${count} productos`;
    document.getElementById("float-total").textContent = formatCartTotal(total, hasConsultPrice);
    floatBar.classList.toggle("visible", count > 0 && !document.getElementById("cart-overlay").classList.contains("open"));
    document.getElementById("back-to-top")?.classList.toggle("lifted", floatBar.classList.contains("visible"));

    const body = document.getElementById("cart-body");
    const footer = document.getElementById("cart-footer");

    const savedCustomer = loadCustomer();
    const prevName = document.getElementById("cust-name")?.value ?? savedCustomer.name;
    const prevZone = document.getElementById("cust-zone")?.value ?? savedCustomer.zone;
    const prevNote = document.getElementById("cust-note")?.value || "";

    if (items.length === 0) {
      setVisible(footer, false);
      body.innerHTML = `
        <div class="state-box empty-cart-box">
          <h2>Tu pedido está vacío</h2>
          <p>Agregá los productos que te interesen para enviarnos una sola consulta por WhatsApp.</p>
          <button type="button" class="btn btn-primary" data-ui-action="close-cart">Explorar catálogo</button>
        </div>
      `;
      return;
    }

    setVisible(footer, true);
    document.getElementById("cart-total").textContent = formatCartTotal(total, hasConsultPrice);

    const changedList = items.filter(i => i.priceChange);
    const priceChangeBannerHtml = changedList.length > 0
      ? `<div class="modal-note note-price-change">
           <strong>Actualizamos precios antes de que envíes tu consulta:</strong>
           <ul class="price-change-list">
             ${changedList.map(({ priceChange: ch }) => `<li>${escapeHtml(ch.nombre)}: antes ${escapeHtml(formatPrice(ch.oldPrice))} → ahora <strong>${escapeHtml(formatPrice(ch.newPrice))}</strong></li>`).join("")}
           </ul>
           <button type="button" class="price-change-ack" data-ui-action="ack-prices">Entendido</button>
         </div>`
      : "";

    const listHtml = items.map(({ prod, qty, variant, priceChange }) => {
      const showVarInput = prod.disponible && (prod.variantes.length > 0 || prod.hasVariantNote || variant.length > 0);
      return `
        <div class="cart-item">
          <img referrerpolicy="no-referrer" src="${escapeHtml(safeImageUrl(prod.imagen_url))}" alt="${escapeHtml(prod.nombre)}" />
          <div>
            <div class="cart-item-title">${escapeHtml(prod.nombre)}</div>
            <div class="cart-item-sub">${escapeHtml(prod.id)} · ${escapeHtml(formatPrice(prod.precio))} c/u</div>
            ${priceChange ? `<div class="cart-item-price-tag">Precio actualizado: antes ${escapeHtml(formatPrice(priceChange.oldPrice))}</div>` : ""}
            ${showVarInput ? `<input class="cart-variant-input" type="text" maxlength="${CONFIG.maxVariantLen}" data-cart-variant="${escapeHtml(prod.id)}" placeholder="Color / variante (opcional)" value="${escapeHtml(variant)}" aria-label="Color o variante de ${escapeHtml(prod.nombre)}" />` : ""}
            ${prod.disponible ? `
              <div class="cart-item-controls">
                <button type="button" class="mini-btn" data-cart-dec="${escapeHtml(prod.id)}" aria-label="Restar">−</button>
                <span class="cart-qty-val">${qty}</span>
                <button type="button" class="mini-btn" data-cart-inc="${escapeHtml(prod.id)}" aria-label="Sumar">+</button>
                <span class="cart-line-total">${escapeHtml(formatPrice(prod.precio * qty))}</span>
              </div>
            ` : `<div class="cart-item-warn">Pasó a sin stock temporal — quitalo o consultalo aparte</div>`}
          </div>
          <button type="button" class="remove-btn" data-cart-rm="${escapeHtml(prod.id)}" title="Quitar" aria-label="Quitar">🗑</button>
        </div>
      `;
    }).join("");

    const warnHtml = hasOutOfStock
      ? `<div class="modal-note note-danger">Uno o más productos cambiaron a <strong>sin stock</strong>; no se incluyen en el mensaje ni en el total.</div>`
      : "";
    const consultHtml = hasConsultPrice
      ? `<div class="modal-note">Hay productos con precio <strong>a consultar</strong>; no están sumados en el total estimado.</div>`
      : "";

    body.innerHTML = priceChangeBannerHtml + listHtml + warnHtml + consultHtml + `
      <div class="customer-fields">
        <div>
          <label for="cust-name">Tu nombre (opcional)</label>
          <input id="cust-name" type="text" maxlength="${CONFIG.maxCustNameLen}" placeholder="Ej: Juan Pérez" value="${escapeHtml(prevName)}" />
        </div>
        <div>
          <label for="cust-zone">Tu zona / localidad (opcional)</label>
          <input id="cust-zone" type="text" maxlength="${CONFIG.maxCustZoneLen}" placeholder="Ej: La Banda, Santiago Centro, Clodomira..." value="${escapeHtml(prevZone)}" />
        </div>
        <div>
          <label for="cust-note">Aclaración o pregunta (opcional)</label>
          <textarea id="cust-note" rows="2" maxlength="${CONFIG.maxCustNoteLen}" placeholder="Ej: color, medida o si hay entrega local...">${escapeHtml(prevNote)}</textarea>
        </div>
      </div>
    `;
  }

  function openCart(opts = {}) {
    const pushHistory = opts.pushHistory !== false;
    const replaceHistory = Boolean(opts.replaceHistory);
    updateCartUI();
    const overlay = document.getElementById("cart-overlay");
    overlay.classList.add("open");
    overlay.setAttribute("aria-hidden", "false");
    document.getElementById("floating-cart").classList.remove("visible");
    syncBodyScroll();
    if (replaceHistory) {
      try {
        history.replaceState({ overlay: "cart" }, "", location.href.split("#")[0]);
      } catch { /* contexto restringido */ }
    } else if (pushHistory) {
      try {
        history.pushState({ overlay: "cart" }, "", location.href.split("#")[0]);
      } catch { /* contexto restringido */ }
    }
  }

  function closeCart(opts = {}) {
    const overlay = document.getElementById("cart-overlay");
    if (!overlay.classList.contains("open")) return;
    const fromPopstate = Boolean(opts && opts.fromPopstate);
    const skipHistory = Boolean(opts && opts.skipHistory);
    overlay.classList.remove("open");
    overlay.setAttribute("aria-hidden", "true");
    syncBodyScroll();
    updateCartUI();
    if (!fromPopstate && !skipHistory && history.state && history.state.overlay === "cart") {
      try { history.back(); } catch { /* contexto restringido */ }
    }
  }

  /* =====================================================================
     CARGA EN VIVO (Sheets -> caché -> fallback.json externo)
     ===================================================================== */
  function catalogSignature(products) {
    return products
      .map(p => `${p.id}|${p.nombre}|${p.categoria}|${p.precio}|${p.disponible ? 1 : 0}|${p.imagen_url}|${(p.imagenes_extra || []).join(",")}|${p.etiqueta || ""}|${(p.variantes || []).join(",")}|${p.descripcion}`)
      .join("||");
  }

  function readCatalogCache() {
    try {
      const raw = localStorage.getItem(CONFIG.catalogCacheKey);
      if (!raw) return null;
      const payload = JSON.parse(raw);
      if (!payload || !Number.isFinite(payload.savedAt) || !Array.isArray(payload.items)) return null;
      if (Date.now() - payload.savedAt > CONFIG.catalogCacheTtlMs) return null;
      const products = payload.items
        .map((item, idx) => normalizeProductRecord(item, idx))
        .filter(Boolean);
      return products.length > 0 ? { savedAt: payload.savedAt, products } : null;
    } catch {
      return null;
    }
  }

  function saveCatalogCache(products) {
    try {
      const items = products.map(({ id, nombre, categoria, precio, descripcion, imagen_url, imagenes_extra, etiqueta, variantes, stockState, disponible }) => ({
        id, nombre, categoria, precio, descripcion, imagen_url, imagenes_extra, etiqueta, variantes, stockState, disponible
      }));
      localStorage.setItem(CONFIG.catalogCacheKey, JSON.stringify({ savedAt: Date.now(), items }));
    } catch { /* modo incógnito o límite de almacenamiento */ }
  }

  async function fetchExternalFallback() {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;
    try {
      const res = await fetch(CONFIG.fallbackJsonUrl, {
        cache: "no-cache",
        ...(controller ? { signal: controller.signal } : {})
      });
      if (!res.ok) return [];
      const arr = await res.json();
      if (!Array.isArray(arr)) return [];
      return arr.map((item, idx) => normalizeProductRecord(item, idx)).filter(Boolean);
    } catch {
      return [];
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  function formatCacheDate(ts) {
    try {
      return new Date(ts).toLocaleString("es-AR", {
        day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"
      });
    } catch {
      return "reciente";
    }
  }

  function pruneCart(products) {
    const validIds = new Set(products.map(p => p.id));
    let removed = false;
    for (const id of Object.keys(cart)) {
      if (!validIds.has(id)) {
        delete cart[id];
        priceChanges.delete(id);
        removed = true;
      }
    }
    if (removed) saveCart();
    return removed;
  }

  function applyCatalogData(products) {
    allProducts = products;
    rebuildExactWordIndex(products);
    detectCartPriceChanges(products);
    if (currentCategory !== "Todas" && currentCategory !== "__favs__" && !allProducts.some(p => p.categoria === currentCategory)) {
      currentCategory = "Todas";
    }
    renderTagFilters();
    renderCategories();
    applyFilters();
    updateCartUI();

    if (activeProduct) {
      const refreshed = getProductById(activeProduct.id);
      if (refreshed) {
        activeProduct = refreshed;
        galleryImages = getProductImages(refreshed);
        if (galleryIndex >= galleryImages.length) galleryIndex = 0;
        renderGallery(refreshed);
        document.getElementById("modal-id").textContent = refreshed.id;
        document.getElementById("modal-cat").textContent = refreshed.categoria;
        document.getElementById("modal-title").textContent = refreshed.nombre;
        document.getElementById("modal-price").textContent = formatPrice(refreshed.precio);
        document.getElementById("modal-status").innerHTML = buildBadgeHtml(refreshed, true);
        document.getElementById("modal-desc").textContent = refreshed.descripcion || "Consultanos por WhatsApp para más detalles de este producto.";
        renderModalVariants(refreshed);
        updateModalWaLink();
        updateModalFavButton(refreshed);
        renderModalPrimaryRow(refreshed);
        renderRelatedProducts(refreshed);
      } else {
        closeModal();
      }
    }
  }

  function showSyncBanner(reason, mode = "fallback", cacheTs = null) {
    const banner = document.getElementById("sync-banner");
    if (!banner) return;
    if (!reason) {
      setVisible(banner, false);
      banner.innerHTML = "";
      return;
    }
    const localTip = location.protocol === "file:"
      ? " (Estás abriendo el archivo localmente; al subirlo a GitHub Pages suele conectar en vivo.)"
      : "";
    const prefix = mode === "cache"
      ? `Mostrando última copia guardada (${allProducts.length} productos, ${formatCacheDate(cacheTs)}):`
      : `Mostrando copia de respaldo (${allProducts.length} productos):`;
    setVisible(banner, true);
    banner.innerHTML = `
      <div><strong>${escapeHtml(prefix)}</strong> no se pudo leer Google Sheets en vivo — ${escapeHtml(reason)}${escapeHtml(localTip)}</div>
      <div class="sync-banner-actions">
        <button type="button" class="sync-retry-btn" data-ui-action="retry-load">Reintentar conexión</button>
      </div>
    `;
  }

  function updateFooterUpdated(ts, mode = "live") {
    const el = document.getElementById("footer-updated");
    if (!el) return;
    lastUpdatedAt = ts || null;
    if (!ts) {
      el.textContent = mode === "fallback"
        ? "Mostrando copia de respaldo externa (sin conexión en vivo)."
        : "";
      return;
    }
    el.textContent = mode === "cache"
      ? `Última copia guardada: ${formatCacheDate(ts)}`
      : `Catálogo actualizado: ${formatCacheDate(ts)}`;
  }

  function resolvePendingCategory(products, isFinal = false) {
    if (!pendingCategoryParam || !Array.isArray(products) || products.length === 0) return false;
    const targetNorm = normalizeText(pendingCategoryParam);
    const match = products.find(p => normalizeText(p.categoria) === targetNorm);
    if (match) {
      const changed = currentCategory !== match.categoria;
      currentCategory = match.categoria;
      pendingCategoryParam = "";
      return changed;
    }
    if (isFinal) {
      const changed = currentCategory !== "Todas";
      currentCategory = "Todas";
      pendingCategoryParam = "";
      return changed;
    }
    return false;
  }

  function startRefreshCooldown() {
    const refreshBtn = document.getElementById("refresh-btn");
    if (!refreshBtn) return;
    clearInterval(refreshCooldownTimer);
    refreshCooldownTimer = setInterval(() => {
      const left = Math.ceil((lastManualRefreshAt + CONFIG.refreshCooldownMs - Date.now()) / 1000);
      if (left <= 0) {
        clearInterval(refreshCooldownTimer);
        refreshBtn.disabled = false;
        refreshBtn.textContent = "Actualizar precios";
      } else {
        refreshBtn.disabled = true;
        refreshBtn.textContent = `Esperá ${left} s`;
      }
    }, 500);
  }

  function triggerManualRefresh() {
    const now = Date.now();
    const waitMs = lastManualRefreshAt + CONFIG.refreshCooldownMs - now;
    if (waitMs > 0) {
      showToast(`Esperá ${Math.ceil(waitMs / 1000)} s antes de volver a actualizar`);
      return;
    }
    lastManualRefreshAt = now;
    loadCatalog(true);
  }

  async function loadCatalog(forceRefresh = false) {
    const myLoadId = ++activeLoadId;
    const refreshBtn = document.getElementById("refresh-btn");
    const cached = !forceRefresh ? readCatalogCache() : null;
    let showingCached = false;

    if (cached) {
      showingCached = true;
      resolvePendingCategory(cached.products, false);
      applyCatalogData(cached.products);
      updateFooterUpdated(cached.savedAt, "cache");
      openHashProductIfPresent();
    } else if (allProducts.length === 0) {
      renderSkeletons();
    }

    if (forceRefresh && refreshBtn) {
      refreshBtn.disabled = true;
      refreshBtn.textContent = "Actualizando...";
    }

    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 12000) : null;

    try {
      const sep = CONFIG.csvUrl.includes("?") ? "&" : "?";
      const url = `${CONFIG.csvUrl}${sep}t=${Date.now()}`;
      const res = await fetch(url, {
        cache: "no-store",
        ...(controller ? { signal: controller.signal } : {})
      });
      if (!res.ok) {
        throw new Error(`Google Sheets respondió con código HTTP ${res.status}.`);
      }
      const csvText = await res.text();
      if (/^\s*(<!doctype|<html|<script|<head)/i.test(csvText)) {
        throw new Error("Google Sheets devolvió una página HTML en vez de CSV. Verificá que hayas publicado la pestaña 'Catalogo' como CSV.");
      }
      const rows = parseCSV(csvText);
      const parsed = rowsToProducts(rows);
      if (parsed.length === 0) {
        throw new Error("La planilla CSV llegó vacía.");
      }
      if (myLoadId !== activeLoadId) return;

      const nowTs = Date.now();
      const changed = !showingCached || catalogSignature(parsed) !== catalogSignature(allProducts);
      const catResolved = resolvePendingCategory(parsed, true);
      const cartCleaned = pruneCart(parsed);
      saveCatalogCache(parsed);
      showSyncBanner(null);
      updateFooterUpdated(nowTs, "live");

      if (changed || catResolved || forceRefresh) {
        applyCatalogData(parsed);
      } else if (cartCleaned) {
        updateCartUI();
      }
      if (forceRefresh) {
        const msg = priceChanges.size > 0
          ? `Precios actualizados — revisá ${priceChanges.size} cambio(s) en tu pedido`
          : `Precios actualizados en vivo (${allProducts.length} productos)`;
        showToast(msg);
      }
      openHashProductIfPresent();
    } catch (err) {
      if (myLoadId !== activeLoadId) return;
      console.error("Error cargando Google Sheets:", err);
      const isTimeout = err && err.name === "AbortError";
      const detail = isTimeout
        ? "la conexión tardó demasiado (tiempo agotado)."
        : (err && err.message ? err.message : "Error de red o bloqueo.");

      if (showingCached && cached) {
        if (resolvePendingCategory(cached.products, true)) {
          renderCategories();
          applyFilters();
        }
        showSyncBanner(detail, "cache", cached.savedAt);
        updateFooterUpdated(cached.savedAt, "cache");
        return;
      }

      const fallback = await fetchExternalFallback();
      if (myLoadId !== activeLoadId) return;
      if (fallback.length > 0) {
        resolvePendingCategory(fallback, true);
        applyCatalogData(fallback);
        showSyncBanner(detail, "fallback");
        updateFooterUpdated(null, "fallback");
        if (forceRefresh) showToast("Sin conexión en vivo; mostrando respaldo");
        openHashProductIfPresent();
      } else {
        renderError(detail);
      }
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      if (myLoadId === activeLoadId && refreshBtn) {
        if (forceRefresh && lastManualRefreshAt > 0) {
          startRefreshCooldown();
        } else {
          refreshBtn.disabled = false;
          refreshBtn.textContent = "Actualizar precios";
        }
      }
    }
  }

  /* =====================================================================
     URL FILTERS & HASH
     ===================================================================== */
  function readUrlFilters() {
    if (!location.search) return null;
    let params;
    try {
      params = new URLSearchParams(location.search);
    } catch {
      return null;
    }
    const isTrue = (v) => {
      const n = normalizeText(v || "");
      return n === "1" || n === "true" || n === "si";
    };

    const rawCat = (params.get("cat") || "").trim();
    const rawTag = normalizeText(params.get("tag") || "").trim();
    const rawQ = sanitizeText((params.get("q") || "").trim(), CONFIG.maxSearchLen);
    const rawPrice = (params.get("precio") || "").trim();
    const rawSort = (params.get("sort") || "").trim();
    const validPrice = rawPrice && VALID_PRICE_RANGES.has(rawPrice) ? rawPrice : "";
    const validSort = rawSort && rawSort !== "orden" && VALID_SORTS.has(rawSort) ? rawSort : "orden";
    const dispOn = isTrue(params.get("disp"));
    const favsOn = isTrue(params.get("favs"));
    const descOn = isTrue(params.get("desc"));

    if (!rawCat && !rawTag && !rawQ && !validPrice && validSort === "orden" && !dispOn && !favsOn && !descOn) {
      return null;
    }

    let category = "Todas";
    let pendingCat = "";
    if (rawCat) {
      if (normalizeText(rawCat) === "__favs__" || normalizeText(rawCat) === "favoritos") {
        category = "__favs__";
      } else {
        category = rawCat;
        pendingCat = rawCat;
      }
    } else if (favsOn) {
      category = "__favs__";
    }

    return {
      category,
      pendingCat,
      tagFilter: rawTag,
      search: rawQ,
      priceRange: validPrice,
      sort: validSort,
      onlyAvailable: dispOn,
      onlyFavorites: favsOn || category === "__favs__",
      includeDescriptions: descOn
    };
  }

  function buildFilterShareUrl() {
    const url = new URL(location.href.split("#")[0]);
    url.search = "";
    if (currentCategory === "__favs__") {
      url.searchParams.set("favs", "1");
    } else {
      if (currentCategory !== "Todas") url.searchParams.set("cat", currentCategory);
      if (onlyFavorites) url.searchParams.set("favs", "1");
    }
    if (currentTagFilter) url.searchParams.set("tag", currentTagFilter);
    if (currentSearch.trim()) url.searchParams.set("q", currentSearch.trim());
    if (currentPriceRange) url.searchParams.set("precio", currentPriceRange);
    if (currentSort && currentSort !== "orden") url.searchParams.set("sort", currentSort);
    if (onlyAvailable) url.searchParams.set("disp", "1");
    if (includeDescriptions) url.searchParams.set("desc", "1");
    return url.toString();
  }

  function clearUrlFilterParams() {
    if (!location.search) return;
    try {
      const url = new URL(location.href);
      ["cat", "tag", "q", "precio", "sort", "disp", "favs", "desc"].forEach(k => url.searchParams.delete(k));
      history.replaceState(null, "", url.toString());
    } catch { /* contexto restringido */ }
  }

  function openHashProductIfPresent() {
    if (hashHandled) return;
    let hashId = "";
    try {
      hashId = decodeURIComponent(location.hash.replace(/^#/, "")).trim();
    } catch {
      hashId = "";
    }
    const targetId = (hashId && hashId !== "top") ? hashId : pendingProductId;
    if (targetId && getProductById(targetId)) {
      hashHandled = true;
      pendingProductId = "";
      openModal(targetId, { pushHistory: false });
    }
  }

  async function shareOrCopyUrl(shareUrl, title, text, toastOk) {
    if (navigator.share) {
      try {
        await navigator.share({ title, text, url: shareUrl });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast(toastOk);
    } catch {
      showToast(shareUrl);
    }
  }

  /* =====================================================================
     SERVICE WORKER
     ===================================================================== */
  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    const isLocalhost = location.hostname === "localhost" || location.hostname === "127.0.0.1";
    if (location.protocol !== "https:" && !isLocalhost) return;
    navigator.serviceWorker.register("sw.js").catch(() => {
      /* Silencioso: no frena el catálogo si el navegador restringe SW */
    });
  }

  /* =====================================================================
     INICIALIZACIÓN Y EVENTOS (cero handlers inline)
     ===================================================================== */
  function init() {
    // Datos de configuración
    document.title = `${CONFIG.nombreTienda} — ${CONFIG.subtitulo}`;
    document.getElementById("brand-name").textContent = CONFIG.nombreTienda;
    document.getElementById("brand-sub").textContent = CONFIG.subtitulo;
    document.getElementById("footer-brand").textContent = CONFIG.nombreTienda;
    document.getElementById("footer-zona").textContent = CONFIG.zona;
    document.getElementById("announcement-close").textContent = CONFIG.cierrePedidos;
    document.getElementById("ig-link").href = CONFIG.instagramUrl;
    document.getElementById("ig-text").textContent = CONFIG.instagramUsuario;
    document.getElementById("footer-ig").href = CONFIG.instagramUrl;
    const generalWaUrl = buildWaUrl(`Hola ${CONFIG.nombreTienda}! Te escribo desde el catálogo online.`);
    document.getElementById("footer-wa").href = generalWaUrl;
    document.getElementById("info-wa-link").href = generalWaUrl;
    document.getElementById("info-wa-btn").href = generalWaUrl;
    document.getElementById("info-ig-link").href = CONFIG.instagramUrl;

    // Captura global de errores de <img> (no burbujea, por eso capture: true)
    const showLogoFallback = () => {
      const logoImg = document.getElementById("brand-logo-img");
      const logoSvg = document.getElementById("brand-logo-fallback");
      setVisible(logoImg, false);
      setVisible(logoSvg, true);
    };

    document.addEventListener("error", (e) => {
      const target = e.target;
      if (!target || target.tagName !== "IMG") return;
      if (target.id === "brand-logo-img") {
        showLogoFallback();
        return;
      }
      if (target.dataset.fallbackApplied) return;
      target.dataset.fallbackApplied = "1";
      target.src = PLACEHOLDER_IMG;
    }, true);

    const logoImg = document.getElementById("brand-logo-img");
    if (logoImg && logoImg.complete && logoImg.naturalWidth === 0) {
      showLogoFallback();
    }

    // Delegación global para botones dinámicos (sin onclick inline)
    document.addEventListener("click", (e) => {
      const uiBtn = e.target.closest("[data-ui-action]");
      if (uiBtn) {
        const act = uiBtn.dataset.uiAction;
        if (act === "retry-load") triggerManualRefresh();
        else if (act === "search-all") searchInAllCategories();
        else if (act === "reset-filters") { clearUrlFilterParams(); resetAllFilters(); }
        else if (act === "close-cart") closeCart();
        else if (act === "ack-prices") acknowledgePriceChanges();
        return;
      }

      const favAct = e.target.closest("[data-fav-action]");
      if (favAct && favAct.dataset.favAction === "to-cart") {
        addAllFavoritesToCart();
        return;
      }

      const tagBtn = e.target.closest("[data-tag-key]");
      if (tagBtn) {
        const key = tagBtn.dataset.tagKey;
        currentTagFilter = currentTagFilter === key ? "" : key;
        visibleCount = CONFIG.productosPorPagina;
        renderTagFilters();
        applyFilters();
        return;
      }

      const catBtn = e.target.closest(".cat-chip[data-cat]");
      if (catBtn) {
        currentCategory = catBtn.dataset.cat;
        if (currentCategory === "__favs__") {
          onlyFavorites = true;
          const favChk = document.getElementById("only-favorites");
          if (favChk) favChk.checked = true;
        } else if (onlyFavorites && currentCategory === "Todas") {
          onlyFavorites = false;
          const favChk = document.getElementById("only-favorites");
          if (favChk) favChk.checked = false;
        }
        visibleCount = CONFIG.productosPorPagina;
        applyFilters();
        renderCategories();
        return;
      }

      const varChip = e.target.closest("[data-variant-choice]");
      if (varChip && activeProduct) {
        const chosen = varChip.dataset.variantChoice;
        const input = document.getElementById("modal-variant-input");
        pendingModalVariant = normalizeText(pendingModalVariant) === normalizeText(chosen) ? "" : chosen;
        if (input) input.value = pendingModalVariant;
        document.querySelectorAll("[data-variant-choice]").forEach(btn => {
          btn.classList.toggle("active", normalizeText(btn.dataset.variantChoice) === normalizeText(pendingModalVariant));
        });
        if (getCartEntry(activeProduct.id)) updateCartVariant(activeProduct.id, pendingModalVariant);
        updateModalWaLink();
        return;
      }

      const thumbBtn = e.target.closest("[data-thumb-idx]");
      if (thumbBtn) {
        galleryIndex = parseInt(thumbBtn.dataset.thumbIdx, 10) || 0;
        renderGallery(activeProduct);
        return;
      }

      const relBtn = e.target.closest("[data-related-id]");
      if (relBtn) {
        openModal(relBtn.dataset.relatedId);
        return;
      }

      const cartDec = e.target.closest("[data-cart-dec]");
      if (cartDec) { addToCart(cartDec.dataset.cartDec, -1); return; }
      const cartInc = e.target.closest("[data-cart-inc]");
      if (cartInc) { addToCart(cartInc.dataset.cartInc, 1); return; }
      const cartRm = e.target.closest("[data-cart-rm]");
      if (cartRm) { removeFromCart(cartRm.dataset.cartRm); }
    });

    // Inputs dinámicos en carrito y modal (sin re-render para no perder foco)
    document.addEventListener("input", (e) => {
      const target = e.target;
      if (!target) return;
      if (target.id === "cust-name" || target.id === "cust-zone") {
        const nameVal = document.getElementById("cust-name")?.value || "";
        const zoneVal = document.getElementById("cust-zone")?.value || "";
        saveCustomer(nameVal.trim(), zoneVal.trim());
        return;
      }
      if (target.dataset && target.dataset.cartVariant) {
        updateCartVariant(target.dataset.cartVariant, target.value);
        return;
      }
      if (target.id === "modal-variant-input" && activeProduct) {
        pendingModalVariant = sanitizeText(target.value, CONFIG.maxVariantLen).trim();
        document.querySelectorAll("[data-variant-choice]").forEach(btn => {
          btn.classList.toggle("active", normalizeText(btn.dataset.variantChoice) === normalizeText(pendingModalVariant));
        });
        if (getCartEntry(activeProduct.id)) updateCartVariant(activeProduct.id, pendingModalVariant);
        updateModalWaLink();
      }
    });

    // Delegación de clics en la grilla
    document.getElementById("grid").addEventListener("click", (e) => {
      const target = e.target.closest("[data-action]");
      if (!target) return;
      const { action, id } = target.dataset;
      if (action === "open") openModal(id);
      else if (action === "fav") {
        e.stopPropagation();
        toggleFavorite(id);
      } else if (action === "add" || action === "inc") addToCart(id, 1);
      else if (action === "dec") addToCart(id, -1);
    });

    // Buscador, filtros y lectura inicial de URL / sesión
    const searchInput = document.getElementById("search-input");
    const clearBtn = document.getElementById("clear-search");
    const priceEl = document.getElementById("price-filter");
    const sortEl = document.getElementById("sort-select");
    const availEl = document.getElementById("only-available");
    const favEl = document.getElementById("only-favorites");
    const descEl = document.getElementById("include-descriptions");

    const urlFilters = readUrlFilters();
    if (urlFilters) {
      currentCategory = urlFilters.category;
      pendingCategoryParam = urlFilters.pendingCat;
      currentTagFilter = urlFilters.tagFilter;
      currentSearch = urlFilters.search;
      currentPriceRange = urlFilters.priceRange;
      currentSort = urlFilters.sort;
      onlyAvailable = urlFilters.onlyAvailable;
      onlyFavorites = urlFilters.onlyFavorites;
      includeDescriptions = urlFilters.includeDescriptions;
      visibleCount = CONFIG.productosPorPagina;
      pendingProductId = "";
    } else {
      const savedView = loadViewState();
      if (savedView) {
        currentCategory = savedView.category;
        currentTagFilter = savedView.tagFilter;
        currentSearch = savedView.search;
        currentPriceRange = VALID_PRICE_RANGES.has(savedView.priceRange) ? savedView.priceRange : "";
        currentSort = savedView.sort;
        onlyAvailable = savedView.onlyAvailable;
        onlyFavorites = savedView.onlyFavorites;
        includeDescriptions = savedView.includeDescriptions;
        visibleCount = savedView.visibleCount;
        pendingProductId = savedView.activeProductId;
      }
    }

    searchInput.value = currentSearch;
    clearBtn.classList.toggle("visible", currentSearch.length > 0);
    if (priceEl) priceEl.value = currentPriceRange;
    sortEl.value = currentSort;
    availEl.checked = onlyAvailable;
    if (favEl) favEl.checked = onlyFavorites;
    if (descEl) descEl.checked = includeDescriptions;

    let searchTimer;
    searchInput.addEventListener("input", () => {
      clearBtn.classList.toggle("visible", searchInput.value.length > 0);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        currentSearch = sanitizeText(searchInput.value, CONFIG.maxSearchLen);
        visibleCount = CONFIG.productosPorPagina;
        applyFilters();
      }, 120);
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        clearTimeout(searchTimer);
        currentSearch = sanitizeText(searchInput.value, CONFIG.maxSearchLen);
        visibleCount = CONFIG.productosPorPagina;
        applyFilters();
      }
    });
    clearBtn.addEventListener("click", () => {
      searchInput.value = "";
      clearBtn.classList.remove("visible");
      currentSearch = "";
      visibleCount = CONFIG.productosPorPagina;
      applyFilters();
      searchInput.focus();
    });

    priceEl?.addEventListener("change", (e) => {
      currentPriceRange = e.target.value;
      visibleCount = CONFIG.productosPorPagina;
      applyFilters();
    });
    sortEl.addEventListener("change", (e) => {
      currentSort = e.target.value;
      applyFilters();
    });
    availEl.addEventListener("change", (e) => {
      onlyAvailable = e.target.checked;
      visibleCount = CONFIG.productosPorPagina;
      applyFilters();
    });
    favEl?.addEventListener("change", (e) => {
      onlyFavorites = e.target.checked;
      if (!onlyFavorites && currentCategory === "__favs__") {
        currentCategory = "Todas";
      }
      visibleCount = CONFIG.productosPorPagina;
      renderCategories();
      applyFilters();
    });
    descEl?.addEventListener("change", (e) => {
      includeDescriptions = e.target.checked;
      visibleCount = CONFIG.productosPorPagina;
      applyFilters();
    });

    // Compartir vista (con navigator.share igual que en el modal de producto)
    document.getElementById("copy-filter-link")?.addEventListener("click", () => {
      shareOrCopyUrl(
        buildFilterShareUrl(),
        `${CONFIG.nombreTienda} — Vista filtrada`,
        `Mirá esta selección en el catálogo de ${CONFIG.nombreTienda}`,
        "Link de esta vista copiado"
      );
    });

    document.getElementById("reset-filters").addEventListener("click", () => {
      clearUrlFilterParams();
      resetAllFilters();
    });

    document.getElementById("load-more-btn").addEventListener("click", () => {
      visibleCount += CONFIG.productosPorPagina;
      saveViewState();
      renderCards();
    });

    // Modal producto y galería
    document.getElementById("modal-close").addEventListener("click", closeModal);
    document.getElementById("product-overlay").addEventListener("click", (e) => {
      if (e.target.id === "product-overlay") closeModal();
    });
    document.getElementById("modal-fav-btn")?.addEventListener("click", () => {
      if (activeProduct) toggleFavorite(activeProduct.id);
    });
    document.getElementById("gallery-prev")?.addEventListener("click", (e) => {
      e.stopPropagation();
      stepGallery(-1);
    });
    document.getElementById("gallery-next")?.addEventListener("click", (e) => {
      e.stopPropagation();
      stepGallery(1);
    });

    const galleryStage = document.querySelector(".gallery-stage");
    if (galleryStage) {
      let touchStartX = 0;
      let touchStartY = 0;
      galleryStage.addEventListener("touchstart", (e) => {
        if (e.touches.length !== 1) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      }, { passive: true });
      galleryStage.addEventListener("touchend", (e) => {
        if (galleryImages.length <= 1 || e.changedTouches.length !== 1) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
          stepGallery(dx < 0 ? 1 : -1);
        }
      }, { passive: true });
    }

    document.getElementById("modal-share-btn").addEventListener("click", () => {
      if (!activeProduct) return;
      const shareUrl = location.protocol === "file:"
        ? `${location.href.split("#")[0]}#${encodeURIComponent(activeProduct.id)}`
        : `${location.origin}${location.pathname}#${encodeURIComponent(activeProduct.id)}`;
      shareOrCopyUrl(
        shareUrl,
        activeProduct.nombre,
        `Mirá este producto en ${CONFIG.nombreTienda}: ${activeProduct.nombre}`,
        "Link del producto copiado"
      );
    });

    // Modal envíos y pagos
    document.getElementById("open-info-btn")?.addEventListener("click", () => openInfoModal());
    document.getElementById("footer-info-btn")?.addEventListener("click", () => openInfoModal());
    document.getElementById("info-modal-close")?.addEventListener("click", closeInfoModal);
    document.getElementById("info-modal-done")?.addEventListener("click", closeInfoModal);
    document.getElementById("info-overlay")?.addEventListener("click", (e) => {
      if (e.target.id === "info-overlay") closeInfoModal();
    });

    // Carrito
    document.getElementById("open-cart-btn").addEventListener("click", openCart);
    document.getElementById("floating-cart").addEventListener("click", openCart);
    document.getElementById("floating-cart").addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openCart(); }
    });
    document.getElementById("cart-close").addEventListener("click", closeCart);
    document.getElementById("cart-overlay").addEventListener("click", (e) => {
      if (e.target.id === "cart-overlay") closeCart();
    });
    document.getElementById("send-wa-btn").addEventListener("click", () => {
      const { items } = getCartStats();
      if (!items.some(i => i.prod.disponible)) {
        showToast("No hay productos disponibles para consultar");
        return;
      }
      window.open(buildWaUrl(buildCartMessage()), "_blank", "noopener,noreferrer");
    });
    document.getElementById("copy-msg-btn").addEventListener("click", async () => {
      const { items } = getCartStats();
      if (!items.some(i => i.prod.disponible)) {
        showToast("No hay productos disponibles para copiar");
        return;
      }
      const msg = buildCartMessage();
      try {
        await navigator.clipboard.writeText(msg);
        showToast("Mensaje copiado");
      } catch {
        showToast("No se pudo copiar automáticamente");
      }
    });
    document.getElementById("clear-cart-btn").addEventListener("click", clearCart);

    document.getElementById("refresh-btn").addEventListener("click", triggerManualRefresh);
    document.getElementById("brand-link").addEventListener("click", (e) => {
      e.preventDefault();
      clearUrlFilterParams();
      resetAllFilters();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    // Escape, flechas de galería y trapFocus
    document.addEventListener("keydown", (e) => {
      const productOverlay = document.getElementById("product-overlay");
      const infoOverlay = document.getElementById("info-overlay");
      const cartOverlay = document.getElementById("cart-overlay");
      if (e.key === "Escape") {
        if (infoOverlay?.classList.contains("open")) closeInfoModal();
        else if (activeProduct) closeModal();
        else if (cartOverlay.classList.contains("open")) closeCart();
        return;
      }
      if (infoOverlay?.classList.contains("open")) {
        trapFocus(infoOverlay, e);
      } else if (activeProduct && productOverlay.classList.contains("open")) {
        if (e.key === "ArrowLeft" && galleryImages.length > 1) {
          e.preventDefault();
          stepGallery(-1);
          return;
        }
        if (e.key === "ArrowRight" && galleryImages.length > 1) {
          e.preventDefault();
          stepGallery(1);
          return;
        }
        trapFocus(productOverlay, e);
      } else if (cartOverlay.classList.contains("open")) {
        trapFocus(cartOverlay, e);
      }
    });

    // Historial Atrás/Adelante
    window.addEventListener("popstate", (e) => {
      if (document.getElementById("info-overlay")?.classList.contains("open")) {
        closeInfoModal({ fromPopstate: true });
      } else if (activeProduct) {
        closeModal({ fromPopstate: true });
      } else if (document.getElementById("cart-overlay").classList.contains("open")) {
        closeCart({ fromPopstate: true });
      }
      const st = e.state;
      let hashId = "";
      try {
        hashId = decodeURIComponent(location.hash.replace(/^#/, "")).trim();
      } catch {
        hashId = "";
      }
      if (st && st.overlay === "modal" && st.id && getProductById(st.id)) {
        openModal(st.id, { pushHistory: false });
      } else if (st && st.overlay === "info") {
        openInfoModal({ pushHistory: false });
      } else if (st && st.overlay === "cart") {
        openCart({ pushHistory: false });
      } else if (!activeProduct && hashId && hashId !== "top" && getProductById(hashId)) {
        openModal(hashId, { pushHistory: false });
      }
    });

    // Volver arriba
    const bttBtn = document.getElementById("back-to-top");
    const toggleBtt = () => bttBtn.classList.toggle("show", window.scrollY > 450);
    window.addEventListener("scroll", toggleBtt, { passive: true });
    bttBtn.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
    toggleBtt();

    registerServiceWorker();
    loadCatalog(false);
  }

  init();
})();
