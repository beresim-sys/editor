/**
 * app.js
 * לוח עריכה וסידור סצנות לספרים - לוגיקה מרכזית (תומך בריבוי ספרים)
 */

(function () {
  'use strict';

  // --- Storage Keys ---
  const STORAGE_KEY = 'book_scenes_editor_v16'; // Legacy key kept for migration & backup mirror
  const LIBRARY_STORAGE_KEY = 'book_scenes_library_v1';

  // --- Built-in Book IDs ---
  const BOOK_ID_TOFERET = 'toferet-hagorlot';
  const BOOK_ID_VERONICA = 'shalom-veronica';
  const BOOK_ID_ALL_MARKETING = '__all_marketing__';
  const BOOK_TITLE_TOFERET = 'תופרת הגורלות';
  const TOFERET_TITLE_ALIASES = ['שלוש טבעות על צלקת', 'שלוש טבעות'];

  function isToferetAlias(name) {
    const s = String(name || '').trim();
    if (!s) return false;
    return s === BOOK_TITLE_TOFERET ||
      s.includes(BOOK_TITLE_TOFERET) ||
      TOFERET_TITLE_ALIASES.some(alias => s.includes(alias));
  }

  function normalizeBookTitleAlias(name) {
    const s = String(name || '').trim();
    if (!s) return '';
    if (isToferetAlias(s)) return BOOK_TITLE_TOFERET;
    return s;
  }

  const MARKETING_VALID_STATUSES = [
    'רעיון',
    'בכתיבה/עריכה',
    'תוזמן',
    'פורסם'
  ];

  function normalizeMarketingStatus(rawStatus) {
    const s = (rawStatus !== undefined && rawStatus !== null) ? String(rawStatus).trim() : '';
    if (!s) return 'רעיון';
    if (MARKETING_VALID_STATUSES.includes(s)) return s;
    if (s === 'נכתב' || s.includes('כתיבה') || s.includes('עריכה')) return 'בכתיבה/עריכה';
    if (s === 'תוזמן' || s === 'מוכן לפרסום' || s.includes('מוכן') || s.includes('מתוזמן') || s.includes('תוזמן')) return 'תוזמן';
    if (s.includes('פורסם') || s.includes('בוצע')) return 'פורסם';
    return 'רעיון';
  }

  function sanitizeMarketingItems(items, fallbackBookName = '') {
    if (!Array.isArray(items)) return [];
    const seenIds = new Set();
    return items.map((item, idx) => {
      const obj = (item && typeof item === 'object') ? item : {};
      let id = (obj.id !== undefined && obj.id !== null) ? String(obj.id).trim() : '';
      if (!id || seenIds.has(id)) {
        let num = idx + 1;
        id = `MKT-${String(num).padStart(3, '0')}`;
        while (seenIds.has(id)) {
          num++;
          id = `MKT-${String(num).padStart(3, '0')}`;
        }
      }
      seenIds.add(id);

      const rawBookName = (obj.bookName && typeof obj.bookName === 'string') ? obj.bookName.trim() : fallbackBookName;
      const normalizedBookName = normalizeBookTitleAlias(rawBookName || fallbackBookName);

      return {
        id,
        bookName: normalizedBookName,
        date: (obj.date && typeof obj.date === 'string') ? obj.date.trim() : '',
        time: (obj.time && typeof obj.time === 'string') ? obj.time.trim() : '',
        activityType: (obj.activityType && typeof obj.activityType === 'string') ? obj.activityType.trim() : 'פוסט',
        audience: (obj.audience && typeof obj.audience === 'string') ? obj.audience.trim() : '',
        platform: (obj.platform && typeof obj.platform === 'string') ? obj.platform.trim() : '',
        status: normalizeMarketingStatus(obj.status),
        title: (obj.title && typeof obj.title === 'string') ? obj.title.trim() : '',
        content: (obj.content && typeof obj.content === 'string') ? obj.content.trim() : '',
        notes: (obj.notes && typeof obj.notes === 'string') ? obj.notes.trim() : '',
        linkedSceneId: (obj.linkedSceneId && typeof obj.linkedSceneId === 'string') ? obj.linkedSceneId.trim() : ''
      };
    });
  }

  // --- Shared 8-Color Source Theme Palette (matches style.css) ---
  const SOURCE_THEME_PALETTE = [
    'source-theme-shira',
    'source-theme-shara',
    'source-theme-raphael',
    'source-theme-salvatore',
    'source-theme-souzette',
    'source-theme-malka',
    'source-theme-meir',
    'source-theme-nissim'
  ];

  const VERONICA_DEFAULT_THEME_MAP = {
    'עדות בסנאט': 'source-theme-shira',
    'הפריצה': 'source-theme-raphael'
  };

  const VERONICA_LEGACY_SOURCES = new Set([
    'ורוניקה (קונגרס)',
    'ורוניקה',
    'IM1',
    'טומי',
    'נחיל הסוכנים',
    'טומי וורוניקה',
    'קני הארפר',
    'ME2',
    'ורוניקה ו-IM1',
    'ורוניקה וקני הארפר',
    'ורוניקה ואריק'
  ]);

  // --- IndexedDB Database Manager for Durable Local Persistence ---
  const SceneDB = {
    DB_NAME: 'SceneFlowEditorDB',
    STORE_NAME: 'scenes_store',
    RECORD_KEY: 'active_sequence_v16',
    LIBRARY_RECORD_KEY: 'books_library_v1',
    VERSION: 1,

    open() {
      return new Promise((resolve) => {
        if (!window.indexedDB) return resolve(null);
        try {
          const req = indexedDB.open(this.DB_NAME, this.VERSION);
          req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(this.STORE_NAME)) {
              db.createObjectStore(this.STORE_NAME);
            }
          };
          req.onsuccess = (e) => resolve(e.target.result);
          req.onerror = () => resolve(null);
        } catch (e) {
          resolve(null);
        }
      });
    },

    async save(data, key = this.RECORD_KEY) {
      const db = await this.open();
      if (!db) return false;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(this.STORE_NAME, 'readwrite');
          const store = tx.objectStore(this.STORE_NAME);
          store.put(data, key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (e) {
          resolve(false);
        }
      });
    },

    async load(key = this.RECORD_KEY) {
      const db = await this.open();
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(this.STORE_NAME, 'readonly');
          const store = tx.objectStore(this.STORE_NAME);
          const req = store.get(key);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        } catch (e) {
          resolve(null);
        }
      });
    },

    async saveLibrary(library) {
      return this.save(library, this.LIBRARY_RECORD_KEY);
    },

    async loadLibrary() {
      return this.load(this.LIBRARY_RECORD_KEY);
    }
  };

  /**
   * Formats timeline value, converting numeric Excel serial dates (e.g. 16681 -> "ספט' 45")
   * or SheetJS English representations (e.g. "Sep-45" -> "ספט' 45") into Hebrew month-year format.
   * Leaves plain years (1921, 1926) and existing textual dates untouched.
   */
  function formatTimelineValue(val) {
    if (val === null || val === undefined) return '';
    const str = String(val).trim();
    if (!str) return '';

    // Plain 4-digit year like "1921", "1942" - leave as is
    if (/^\d{4}$/.test(str)) {
      return str;
    }

    const monthNames = [
      "ינו'", "פבר'", "מרץ", "אפר'", "מאי", "יוני",
      "יולי", "אוג'", "ספט'", "אוק'", "נוב'", "דצמ'"
    ];

    // Excel 1900 date system serial numbers (e.g. 13271 to 60000)
    const num = Number(str);
    if (!isNaN(num) && num >= 10000 && num <= 60000 && /^\d+$/.test(str)) {
      const jsDate = new Date(Math.round((num - 25569) * 86400 * 1000));
      if (!isNaN(jsDate.getTime())) {
        const monthHeb = monthNames[jsDate.getUTCMonth()];
        const yearShort = String(jsDate.getUTCFullYear()).slice(-2);
        return `${monthHeb} ${yearShort}`;
      }
    }

    // English month-year patterns (e.g. "Sep-45", "Jul-42", "May-36", "Oct-49")
    const engDateMatch = str.match(/^([A-Za-z]{3})[-/ ](\d{2,4})$/);
    if (engDateMatch) {
      const engMonths = {
        'jan': "ינו'", 'feb': "פבר'", 'mar': "מרץ", 'apr': "אפר'",
        'may': "מאי", 'jun': "יוני", 'jul': "יולי", 'aug': "אוג'",
        'sep': "ספט'", 'oct': "אוק'", 'nov': "נוב'", 'dec': "דצמ'"
      };
      const m = engMonths[engDateMatch[1].toLowerCase()];
      if (m) {
        const yr = engDateMatch[2].length === 4 ? engDateMatch[2].slice(-2) : engDateMatch[2];
        return `${m} ${yr}`;
      }
    }

    return str;
  }

  /**
   * Guarantees every scene has a strictly unique, valid ID and cleaned fields
   */
  function sanitizeScenes(scenes) {
    if (!Array.isArray(scenes)) return [];
    const seenIds = new Set();
    return scenes.map((scene, idx) => {
      let id = (scene.id !== undefined && scene.id !== null) ? String(scene.id).trim() : '';
      // If ID is missing, contains Hebrew, spaces, slashes, or is duplicate:
      if (!id || /[\u0590-\u05FF\s\/]/.test(id) || seenIds.has(id)) {
        id = `scene_${idx + 1}`;
        let counter = 1;
        while (seenIds.has(id)) {
          id = `scene_${idx + 1}_${counter++}`;
        }
      }
      seenIds.add(id);

      return {
        id,
        title: (scene.title && typeof scene.title === 'string') ? scene.title.trim() : `סצנה ${idx + 1}`,
        pov: (scene.pov && typeof scene.pov === 'string') ? scene.pov.trim() : '',
        location: (scene.location && typeof scene.location === 'string') ? scene.location.trim() : '',
        time: formatTimelineValue(scene.time),
        summary: (scene.summary && typeof scene.summary === 'string') ? scene.summary.trim() : '',
        revealedInfo: (scene.revealedInfo && typeof scene.revealedInfo === 'string') ? scene.revealedInfo.trim() : '',
        source: (scene.source && typeof scene.source === 'string') ? scene.source.trim() : ''
      };
    });
  }

  /**
   * Merges latest POV and other updated fields from DEFAULT_SCENES into any cached scenes,
   * preserving the user's custom sequence and any existing edits.
   */
  function mergeLatestDefaults(cachedScenes) {
    if (!Array.isArray(cachedScenes)) return cachedScenes;
    if (typeof DEFAULT_SCENES === 'undefined' || !Array.isArray(DEFAULT_SCENES)) return cachedScenes;

    const defaultMap = new Map();
    DEFAULT_SCENES.forEach(s => {
      if (s && s.id) defaultMap.set(s.id, s);
    });

    return cachedScenes.map(scene => {
      const def = defaultMap.get(scene.id);
      if (def) {
        // If scene has empty/missing POV but DEFAULT_SCENES has a POV, sync it!
        if ((!scene.pov || scene.pov.trim() === '') && def.pov && def.pov.trim() !== '') {
          scene.pov = def.pov.trim();
        }
        // Ensure other fields are populated if empty in cached state
        if ((!scene.revealedInfo || scene.revealedInfo.trim() === '') && def.revealedInfo) {
          scene.revealedInfo = def.revealedInfo.trim();
        }
        if ((!scene.time || scene.time.trim() === '') && def.time) {
          scene.time = formatTimelineValue(def.time);
        }
        if ((!scene.location || scene.location.trim() === '') && def.location) {
          scene.location = def.location.trim();
        }
        if ((!scene.source || scene.source.trim() === '') && def.source) {
          scene.source = def.source.trim();
        }
      }
      if (scene.source && scene.source.trim() === 'שרה' && (!scene.pov || scene.pov.trim() === '')) {
        scene.pov = 'סגור';
      }
      return scene;
    });
  }

  // Top characters for quick POV filter pills
  const PRIMARY_CHARACTERS = [
    'שרה',
    'רפאל שאול',
    'רפאל אלטרס',
    'מאיר דסה',
    'סלווטור',
    'סולטנה',
    'ניסים',
    'מלכה',
    'לואיזה',
    'סוזט'
  ];

  // --- Application State ---
  let state = {
    library: {
      version: 1,
      activeBookId: BOOK_ID_TOFERET,
      deletedBuiltinIds: [],
      books: []
    },
    scenes: [],
    originalScenes: [],
    viewMode: 'grid', // 'grid' | 'timeline' | 'compact'
    filters: {
      search: '',
      povChar: 'all',
      exactPov: 'all',
      location: 'all',
      time: 'all',
      source: 'all',     // For backward compatibility
      sources: []        // Array of selected sources (empty = all)
    },
    draggedId: null,
    editingSceneId: null,
    pendingNewBookScenes: null,
    pendingNewBookFileName: '',
    updatingExcelBookId: null,
    activeTab: 'scenes', // 'scenes' | 'marketing'
    isAllBooksMarketing: false
  };

  /**
   * Helper to update source filter state consistently
   */
  function setSourceFilter(sourcesArray) {
    state.filters.sources = sourcesArray || [];
    if (state.filters.sources.length === 0) {
      state.filters.source = 'all';
    } else if (state.filters.sources.length === 1) {
      state.filters.source = state.filters.sources[0];
    } else {
      state.filters.source = 'multiple';
    }
  }

  // --- DOM Elements ---
  const elements = {
    scenesContainer: document.getElementById('scenesContainer'),
    totalScenesCount: document.getElementById('totalScenesCount'),
    filteredCountDisplay: document.getElementById('filteredCountDisplay'),
    searchInput: document.getElementById('searchInput'),
    searchClearBtn: document.getElementById('searchClearBtn'),
    povChipsContainer: document.getElementById('povChipsContainer'),
    povFilterSelect: document.getElementById('povFilterSelect'),
    sourceChipsContainer: document.getElementById('sourceChipsContainer'),
    sourceFilterSelect: document.getElementById('sourceFilterSelect'),
    locationFilterSelect: document.getElementById('locationFilterSelect'),
    timeFilterSelect: document.getElementById('timeFilterSelect'),
    activeFilterBadge: document.getElementById('activeFilterBadge'),
    activeFilterText: document.getElementById('activeFilterText'),
    clearFiltersBtn: document.getElementById('clearFiltersBtn'),
    emptyState: document.getElementById('emptyState'),
    dataSourceBadge: document.getElementById('dataSourceBadge'),
    
    // View Switchers
    viewGridBtn: document.getElementById('viewGridBtn'),
    viewTimelineBtn: document.getElementById('viewTimelineBtn'),
    viewCompactBtn: document.getElementById('viewCompactBtn'),

    // Top action buttons
    btnSaveChanges: document.getElementById('btnSaveChanges'),
    saveBtnText: document.getElementById('saveBtnText'),
    saveStatusIndicator: document.getElementById('saveStatusIndicator'),
    btnReloadFromExcel: document.getElementById('btnReloadFromExcel'),
    xlsxFileInput: document.getElementById('xlsxFileInput'),
    btnImportBackup: document.getElementById('btnImportBackup'),
    backupFileInput: document.getElementById('backupFileInput'),
    btnAddScene: document.getElementById('btnAddScene'),
    btnExport: document.getElementById('btnExport'),

    // Scene Edit Modal
    sceneModal: document.getElementById('sceneModal'),
    sceneModalTitle: document.getElementById('sceneModalTitle'),
    sceneForm: document.getElementById('sceneForm'),
    inputSceneId: document.getElementById('inputSceneId'),
    inputSceneTitle: document.getElementById('inputSceneTitle'),
    inputScenePov: document.getElementById('inputScenePov'),
    inputSceneLocation: document.getElementById('inputSceneLocation'),
    inputSceneTime: document.getElementById('inputSceneTime'),
    inputSceneSummary: document.getElementById('inputSceneSummary'),
    inputSceneRevealed: document.getElementById('inputSceneRevealed'),
    inputSceneSource: document.getElementById('inputSceneSource'),
    inputScenePosition: document.getElementById('inputScenePosition'),
    modalCurrentSeqTag: document.getElementById('modalCurrentSeqTag'),
    repositionFeedback: document.getElementById('repositionFeedback'),
    btnDuplicateModal: document.getElementById('btnDuplicateModal'),

    // Export Modal
    exportModal: document.getElementById('exportModal'),
    exportModalTitle: document.getElementById('exportModalTitle'),
    exportPreviewText: document.getElementById('exportPreviewText'),
    btnCopyFormatted: document.getElementById('btnCopyFormatted'),
    btnCopyCsv: document.getElementById('btnCopyCsv'),
    btnDownloadCsv: document.getElementById('btnDownloadCsv'),
    btnDownloadJson: document.getElementById('btnDownloadJson'),

    // Multi-Book Library Elements
    booksTabsContainer: document.getElementById('booksTabsContainer'),
    activeBookHeading: document.getElementById('activeBookHeading'),
    activeBookTagline: document.getElementById('activeBookTagline'),
    tabModeScenes: document.getElementById('tabModeScenes'),
    tabModeMarketing: document.getElementById('tabModeMarketing'),
    tabScenesCount: document.getElementById('tabScenesCount'),
    tabMarketingCount: document.getElementById('tabMarketingCount'),
    mktSaveStatusIndicator: document.getElementById('mktSaveStatusIndicator'),
    btnNewBook: document.getElementById('btnNewBook'),
    btnManageBooks: document.getElementById('btnManageBooks'),
    newBookModal: document.getElementById('newBookModal'),
    newBookForm: document.getElementById('newBookForm'),
    inputNewBookTitle: document.getElementById('inputNewBookTitle'),
    newBookExcelDropzone: document.getElementById('newBookExcelDropzone'),
    newBookExcelInput: document.getElementById('newBookExcelInput'),
    btnPickNewBookExcel: document.getElementById('btnPickNewBookExcel'),
    newBookExcelStatus: document.getElementById('newBookExcelStatus'),
    manageBooksModal: document.getElementById('manageBooksModal'),
    libraryBooksList: document.getElementById('libraryBooksList'),
    updateBookExcelInput: document.getElementById('updateBookExcelInput'),
    btnExportLibraryJson: document.getElementById('btnExportLibraryJson'),
    btnImportLibraryJson: document.getElementById('btnImportLibraryJson'),
    libraryBackupFileInput: document.getElementById('libraryBackupFileInput'),
    btnNewBookFromLibrary: document.getElementById('btnNewBookFromLibrary'),

    toastContainer: document.getElementById('toastContainer')
  };

  // ==========================================================================
  // Multi-Book Helpers
  // ==========================================================================
  function getActiveBook() {
    if (!state.library || !Array.isArray(state.library.books)) return null;
    return state.library.books.find(b => b.id === state.library.activeBookId) || state.library.books[0] || null;
  }

  function getHashState() {
    const hash = (window.location.hash || '').replace(/^#/, '');
    const params = {};
    hash.split('&').forEach(pair => {
      const [k, v] = pair.split('=');
      if (k && v !== undefined) {
        try {
          params[decodeURIComponent(k)] = decodeURIComponent(v);
        } catch (e) {
          params[k] = v;
        }
      }
    });
    return {
      bookId: params.book || null,
      tab: params.tab === 'marketing' ? 'marketing' : (params.tab === 'scenes' ? 'scenes' : null)
    };
  }

  function getBookIdFromHash() {
    return getHashState().bookId;
  }

  function setBookHash(bookId, tabOverride = null) {
    const targetBookId = state.isAllBooksMarketing ? 'all-marketing' : (bookId || state.library.activeBookId);
    if (!targetBookId) return;
    const targetTab = tabOverride || state.activeTab || 'scenes';
    const newHash = targetTab === 'marketing'
      ? `#book=${encodeURIComponent(targetBookId)}&tab=marketing`
      : `#book=${encodeURIComponent(targetBookId)}`;
    if (window.location.hash !== newHash) {
      try {
        window.history.replaceState(null, '', newHash);
      } catch (e) {
        window.location.hash = newHash;
      }
    }
  }

  function getTotalMarketingCount() {
    return (state.library.books || []).reduce((sum, b) => {
      return sum + (Array.isArray(b.marketingItems) ? b.marketingItems.length : 0);
    }, 0);
  }

  function notifyMarketingContextChanged() {
    if (window.MarketingCalendar && typeof window.MarketingCalendar.onContextChanged === 'function') {
      window.MarketingCalendar.onContextChanged();
    }
  }

  function setWorkspaceTab(tab, { updateHash = true } = {}) {
    const targetTab = tab === 'marketing' ? 'marketing' : 'scenes';
    if (targetTab === 'scenes' && state.isAllBooksMarketing) {
      state.isAllBooksMarketing = false;
    }
    state.activeTab = targetTab;
    document.body.classList.toggle('mode-marketing', state.activeTab === 'marketing');

    if (updateHash) {
      setBookHash(state.library.activeBookId, state.activeTab);
    }

    updateBookHeaderUI();
    if (state.activeTab === 'marketing') {
      notifyMarketingContextChanged();
    }
  }

  function switchToAllBooksMarketing({ updateHash = true, silent = false } = {}) {
    const activeBook = getActiveBook();
    if (activeBook) {
      activeBook.scenes = state.scenes;
    }
    state.isAllBooksMarketing = true;
    state.activeTab = 'marketing';
    document.body.classList.add('mode-marketing');

    if (updateHash) {
      setBookHash('all-marketing', 'marketing');
    }

    updateBookHeaderUI();
    notifyMarketingContextChanged();

    if (!silent) {
      showToast('תצוגת לוח שיווק משולבת — כל הספרים (לבדיקת התנגשויות תאריכים)', 'info');
    }
  }

  function generateBookId(title) {
    const clean = (title || 'book')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);
    let candidate = (clean && clean.length >= 2) ? clean : `book-${Date.now().toString(36)}`;
    while (state.library.books.some(b => b.id === candidate)) {
      candidate = `${candidate}-${Math.random().toString(36).slice(2, 6)}`;
    }
    return candidate;
  }

  function ensureBookThemeMap(book) {
    if (!book) return;
    if (!book.sourceThemeMap || typeof book.sourceThemeMap !== 'object') {
      book.sourceThemeMap = {};
    }
    if (book.id === BOOK_ID_VERONICA) {
      book.sourceThemeMap['עדות בסנאט'] = VERONICA_DEFAULT_THEME_MAP['עדות בסנאט'];
      book.sourceThemeMap['הפריצה'] = VERONICA_DEFAULT_THEME_MAP['הפריצה'];
    }
    if (book.id === BOOK_ID_TOFERET) return;

    let nextIdx = Object.keys(book.sourceThemeMap).length;
    (book.scenes || []).forEach(scene => {
      const src = scene.source ? scene.source.trim() : '';
      if (src && !book.sourceThemeMap[src]) {
        book.sourceThemeMap[src] = SOURCE_THEME_PALETTE[nextIdx % SOURCE_THEME_PALETTE.length];
        nextIdx++;
      }
    });
  }

  function updateBookHeaderUI() {
    const activeBook = getActiveBook();
    const totalMktCount = getTotalMarketingCount();
    const isAllMkt = state.isAllBooksMarketing;
    const isMarketingMode = state.activeTab === 'marketing';

    if (elements.activeBookHeading) {
      elements.activeBookHeading.textContent = isAllMkt
        ? 'שיווק — כל הספרים'
        : (activeBook ? activeBook.title : 'תופרת הגורלות');
    }

    if (elements.activeBookTagline) {
      if (isMarketingMode) {
        elements.activeBookTagline.textContent = isAllMkt
          ? 'לוח שיווק משולב לכל הספרים • בדיקת התנגשויות תאריכים, תזמון, קנבן והסטות'
          : 'לוח שיווק לספר • לוח שנה חודשי, ציר זמן, קנבן, אוטומציית muze ומעקב ספוילרים';
      } else {
        elements.activeBookTagline.textContent = 'לוח עריכת סצנות לספר • סידור עלילתי, מעקב סטטוס, מקום, זמן וחשיפת מידע';
      }
    }

    if (elements.tabModeScenes) {
      elements.tabModeScenes.classList.toggle('active', !isMarketingMode);
      elements.tabModeScenes.title = isAllMkt
        ? `חזור לעריכת סצנות בספר "${activeBook ? activeBook.title : ''}"`
        : 'מצב עריכת סצנות';
    }
    if (elements.tabModeMarketing) {
      elements.tabModeMarketing.classList.toggle('active', isMarketingMode);
    }
    if (elements.tabScenesCount) {
      elements.tabScenesCount.textContent = String(state.scenes.length);
    }
    if (elements.tabMarketingCount) {
      const mktCount = isAllMkt
        ? totalMktCount
        : (activeBook && Array.isArray(activeBook.marketingItems) ? activeBook.marketingItems.length : 0);
      elements.tabMarketingCount.textContent = String(mktCount);
    }

    if (isMarketingMode && elements.dataSourceBadge) {
      const mktCount = isAllMkt
        ? totalMktCount
        : (activeBook && Array.isArray(activeBook.marketingItems) ? activeBook.marketingItems.length : 0);
      updateDataSourceBadge(isAllMkt
        ? `כל הספרים (${mktCount} פעילויות שיווק)`
        : `${activeBook ? activeBook.title : ''} (${mktCount} פעילויות שיווק)`);
    } else if (!isMarketingMode && activeBook && elements.dataSourceBadge) {
      updateDataSourceBadge(`${activeBook.title} (${state.scenes.length} סצנות)`);
    }

    document.title = isMarketingMode
      ? `${isAllMkt ? 'שיווק — כל הספרים' : (activeBook ? activeBook.title : '')} | לוח שיווק`
      : `${activeBook ? activeBook.title : ''} | לוח עריכה וסידור סצנות לספר`;

    renderBooksBar();
  }

  function renderBooksBar() {
    if (!elements.booksTabsContainer) return;
    const books = state.library.books || [];
    const activeId = state.library.activeBookId;
    const isAllMkt = state.isAllBooksMarketing;
    const isMarketingMode = state.activeTab === 'marketing';
    const totalMkt = getTotalMarketingCount();

    const bookButtonsHtml = books.map(book => {
      const isActive = !isAllMkt && book.id === activeId;
      const sceneCount = Array.isArray(book.scenes) ? book.scenes.length : 0;
      const mktCount = Array.isArray(book.marketingItems) ? book.marketingItems.length : 0;
      const shownCount = isMarketingMode ? mktCount : sceneCount;
      return `
        <button type="button"
                class="book-tab ${isActive ? 'active' : ''}"
                data-book-id="${escapeHtml(book.id)}"
                title="עבור לספר ${escapeHtml(book.title)} (${sceneCount} סצנות • ${mktCount} פעילויות שיווק)">
          <span>${escapeHtml(book.title)}</span>
          <span class="book-tab-count">${shownCount}</span>
        </button>
      `;
    }).join('');

    const allMarketingBtnHtml = `
      <span class="books-bar-divider" aria-hidden="true"></span>
      <button type="button"
              class="book-tab book-tab-all-marketing ${isAllMkt ? 'active' : ''}"
              data-book-id="${BOOK_ID_ALL_MARKETING}"
              title="תצוגת לוח שנה משולבת לכל הספרים לבדיקת התנגשויות תאריכים (${totalMkt} פעילויות)">
        <span>📅 שיווק — כל הספרים</span>
        <span class="book-tab-count">${totalMkt}</span>
      </button>
    `;

    elements.booksTabsContainer.innerHTML = bookButtonsHtml + allMarketingBtnHtml;

    elements.booksTabsContainer.querySelectorAll('.book-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.bookId;
        if (targetId === BOOK_ID_ALL_MARKETING) {
          if (!state.isAllBooksMarketing) {
            switchToAllBooksMarketing();
          }
          return;
        }
        if (targetId && (targetId !== state.library.activeBookId || state.isAllBooksMarketing)) {
          switchBook(targetId);
        }
      });
    });
  }

  function switchBook(bookId, { updateHash = true, silent = false } = {}) {
    const targetBook = state.library.books.find(b => b.id === bookId);
    if (!targetBook) return;

    const prevBook = getActiveBook();
    if (prevBook && prevBook.id !== bookId) {
      prevBook.scenes = state.scenes;
    }

    state.isAllBooksMarketing = false;
    state.library.activeBookId = targetBook.id;
    state.scenes = sanitizeScenes(targetBook.scenes || []);
    targetBook.scenes = state.scenes;
    targetBook.marketingItems = sanitizeMarketingItems(targetBook.marketingItems || [], targetBook.title);
    state.originalScenes = JSON.parse(JSON.stringify(state.scenes));
    ensureBookThemeMap(targetBook);

    // Reset filters cleanly without double rendering
    state.filters.search = '';
    state.filters.povChar = 'all';
    state.filters.exactPov = 'all';
    setSourceFilter([]);
    state.filters.location = 'all';
    state.filters.time = 'all';
    if (elements.searchInput) elements.searchInput.value = '';
    if (elements.povFilterSelect) elements.povFilterSelect.value = 'all';
    if (elements.sourceFilterSelect) elements.sourceFilterSelect.value = 'all';

    if (updateHash) {
      setBookHash(targetBook.id, state.activeTab);
    }

    updateBookHeaderUI();
    renderApp();
    notifyMarketingContextChanged();
    saveData(false);

    if (!silent) {
      if (state.activeTab === 'marketing') {
        showToast(`עברת ללוח השיווק של "${targetBook.title}" (${targetBook.marketingItems.length} פעילויות)`, 'info');
      } else {
        showToast(`עברת לספר "${targetBook.title}" (${state.scenes.length} סצנות)`, 'info');
      }
    }
  }

  async function loadBuiltinToferetScenes() {
    // Priority 1: Legacy localStorage (preserves all user edits made before multi-book upgrade)
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return mergeLatestDefaults(sanitizeScenes(parsed));
        }
      } catch (e) {}
    }

    // Priority 2: Legacy IndexedDB
    try {
      const idbScenes = await SceneDB.load(SceneDB.RECORD_KEY);
      if (Array.isArray(idbScenes) && idbScenes.length > 0) {
        return mergeLatestDefaults(sanitizeScenes(idbScenes));
      }
    } catch (e) {}

    // Priority 3: Server disk JSON files
    if (window.location.protocol.startsWith('http')) {
      for (const sf of ['scenes-saved.json', 'scenes.json']) {
        try {
          const response = await fetch(sf + '?t=' + Date.now());
          if (response.ok) {
            const diskScenes = await response.json();
            if (Array.isArray(diskScenes) && diskScenes.length > 0) {
              return mergeLatestDefaults(sanitizeScenes(diskScenes));
            }
          }
        } catch (e) {}
      }
    }

    // Priority 4: Embedded DEFAULT_SCENES
    if (typeof DEFAULT_SCENES !== 'undefined' && Array.isArray(DEFAULT_SCENES) && DEFAULT_SCENES.length > 0) {
      return sanitizeScenes(JSON.parse(JSON.stringify(DEFAULT_SCENES)));
    }

    return [];
  }

  async function loadBuiltinVeronicaScenes() {
    if (window.location.protocol.startsWith('http')) {
      try {
        const response = await fetch('veronica-scenes.json?t=' + Date.now());
        if (response.ok) {
          const diskScenes = await response.json();
          if (Array.isArray(diskScenes) && diskScenes.length > 0) {
            return sanitizeScenes(diskScenes);
          }
        }
      } catch (e) {}
    }

    if (typeof VERONICA_SCENES !== 'undefined' && Array.isArray(VERONICA_SCENES) && VERONICA_SCENES.length > 0) {
      return sanitizeScenes(JSON.parse(JSON.stringify(VERONICA_SCENES)));
    }

    return [];
  }

  function getDefaultToferetMarketingItems() {
    if (typeof DEFAULT_MARKETING_ITEMS !== 'undefined' && Array.isArray(DEFAULT_MARKETING_ITEMS)) {
      return sanitizeMarketingItems(JSON.parse(JSON.stringify(DEFAULT_MARKETING_ITEMS)), BOOK_TITLE_TOFERET);
    }
    return [];
  }

  function normalizeLibraryObject(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.books)) return null;
    const validBooks = raw.books
      .filter(b => b && typeof b === 'object' && b.id && b.title)
      .map(b => {
        const rawTitle = String(b.title).trim() || 'ספר ללא שם';
        const canonicalTitle = (b.id === BOOK_ID_TOFERET || isToferetAlias(rawTitle))
          ? BOOK_TITLE_TOFERET
          : rawTitle;
        const book = {
          id: String(b.id),
          title: canonicalTitle,
          createdAt: b.createdAt || new Date().toISOString(),
          updatedAt: b.updatedAt || new Date().toISOString(),
          isBuiltin: Boolean(b.isBuiltin),
          veronicaSourcesMigratedV2: Boolean(b.veronicaSourcesMigratedV2),
          veronicaStatusesMigratedV3: Boolean(b.veronicaStatusesMigratedV3),
          toferetEditingStatusMigratedV4: Boolean(b.toferetEditingStatusMigratedV4),
          marketingSeededV1: Boolean(b.marketingSeededV1),
          sourceThemeMap: (b.sourceThemeMap && typeof b.sourceThemeMap === 'object') ? { ...b.sourceThemeMap } : {},
          scenes: sanitizeScenes(Array.isArray(b.scenes) ? b.scenes : []),
          marketingItems: sanitizeMarketingItems(Array.isArray(b.marketingItems) ? b.marketingItems : [], canonicalTitle)
        };
        if (book.id === BOOK_ID_TOFERET) {
          book.scenes = mergeLatestDefaults(book.scenes);
          if (!book.toferetEditingStatusMigratedV4) {
            book.scenes = book.scenes.map(s => ({ ...s, pov: 'בעריכה' }));
            book.toferetEditingStatusMigratedV4 = true;
          }
          if (!book.marketingSeededV1) {
            if (book.marketingItems.length === 0) {
              book.marketingItems = getDefaultToferetMarketingItems();
            }
            book.marketingSeededV1 = true;
          }
        }
        if (book.id === BOOK_ID_VERONICA && !book.veronicaSourcesMigratedV2) {
          const hasLegacy = book.scenes.some(s => VERONICA_LEGACY_SOURCES.has((s.source || '').trim()));
          if (hasLegacy) {
            book.scenes = book.scenes.map(s => {
              const src = (s.source || '').trim();
              if (src === 'ורוניקה (קונגרס)' || src === 'עדות בסנאט') {
                return { ...s, source: 'עדות בסנאט' };
              }
              return { ...s, source: 'הפריצה' };
            });
            book.sourceThemeMap = { ...VERONICA_DEFAULT_THEME_MAP };
          }
          book.veronicaSourcesMigratedV2 = true;
        }
        if (book.id === BOOK_ID_VERONICA && !book.veronicaStatusesMigratedV3) {
          book.scenes = book.scenes.map((s, idx) => {
            const matchNum = (s.id || '').match(/^#?(\d+)$/);
            const sceneNum = matchNum ? parseInt(matchNum[1], 10) : (idx + 1);
            if (sceneNum >= 5 && sceneNum <= 20 && (!s.pov || s.pov.trim() === '')) {
              return { ...s, pov: 'לכתוב את הסצנה' };
            }
            return s;
          });
          book.veronicaStatusesMigratedV3 = true;
        }
        ensureBookThemeMap(book);
        return book;
      });

    if (validBooks.length === 0) return null;

    // Merge any duplicate alias book ("שלוש טבעות על צלקת") into canonical "תופרת הגורלות"
    const canonicalToferet = validBooks.find(b => b.id === BOOK_ID_TOFERET);
    let deduplicatedBooks = validBooks;
    if (canonicalToferet) {
      deduplicatedBooks = validBooks.filter(b => {
        if (b.id !== BOOK_ID_TOFERET && isToferetAlias(b.title)) {
          if (Array.isArray(b.marketingItems) && b.marketingItems.length > 0) {
            const existingIds = new Set(canonicalToferet.marketingItems.map(i => i.id));
            b.marketingItems.forEach(item => {
              if (!existingIds.has(item.id)) {
                canonicalToferet.marketingItems.push({ ...item, bookName: BOOK_TITLE_TOFERET });
                existingIds.add(item.id);
              }
            });
          }
          if ((!canonicalToferet.scenes || canonicalToferet.scenes.length === 0) && Array.isArray(b.scenes) && b.scenes.length > 0) {
            canonicalToferet.scenes = b.scenes;
          }
          return false;
        }
        return true;
      });
    }

    const deletedBuiltinIds = Array.isArray(raw.deletedBuiltinIds) ? raw.deletedBuiltinIds : [];
    const activeBookId = deduplicatedBooks.some(b => b.id === raw.activeBookId)
      ? raw.activeBookId
      : deduplicatedBooks[0].id;

    return {
      version: 1,
      activeBookId,
      deletedBuiltinIds,
      books: deduplicatedBooks
    };
  }

  async function ensureBuiltinBooksInLibrary(library) {
    const deleted = new Set(library.deletedBuiltinIds || []);
    const now = new Date().toISOString();

    if (!deleted.has(BOOK_ID_TOFERET) && !library.books.some(b => b.id === BOOK_ID_TOFERET)) {
      const toferetScenes = (await loadBuiltinToferetScenes()).map(s => ({ ...s, pov: 'בעריכה' }));
      const book = {
        id: BOOK_ID_TOFERET,
        title: 'תופרת הגורלות',
        createdAt: now,
        updatedAt: now,
        isBuiltin: true,
        toferetEditingStatusMigratedV4: true,
        marketingSeededV1: true,
        sourceThemeMap: {},
        scenes: toferetScenes,
        marketingItems: getDefaultToferetMarketingItems()
      };
      library.books.unshift(book);
    }

    if (!deleted.has(BOOK_ID_VERONICA) && !library.books.some(b => b.id === BOOK_ID_VERONICA)) {
      const veronicaScenes = await loadBuiltinVeronicaScenes();
      const book = {
        id: BOOK_ID_VERONICA,
        title: 'שלום ורוניקה',
        createdAt: now,
        updatedAt: now,
        isBuiltin: true,
        veronicaSourcesMigratedV2: true,
        veronicaStatusesMigratedV3: true,
        sourceThemeMap: { ...VERONICA_DEFAULT_THEME_MAP },
        scenes: veronicaScenes,
        marketingItems: []
      };
      ensureBookThemeMap(book);
      library.books.push(book);
    }

    return library;
  }

  // ==========================================================================
  // Initialization & Library Loading
  // ==========================================================================
  async function init() {
    setupEventListeners();
    await loadInitialData();
  }

  async function loadInitialData() {
    let loadedLibrary = null;
    let sourceLabel = '';

    // Priority 1: Active Library in localStorage
    const savedLibStr = localStorage.getItem(LIBRARY_STORAGE_KEY);
    if (savedLibStr) {
      try {
        loadedLibrary = normalizeLibraryObject(JSON.parse(savedLibStr));
        if (loadedLibrary) sourceLabel = 'ספרייה שמורה בדפדפן';
      } catch (e) {
        console.error('Error reading library localStorage:', e);
      }
    }

    // Priority 2: Active Library in IndexedDB
    if (!loadedLibrary) {
      try {
        const idbLib = await SceneDB.loadLibrary();
        loadedLibrary = normalizeLibraryObject(idbLib);
        if (loadedLibrary) sourceLabel = 'ספרייה שוחזרה מ-IndexedDB';
      } catch (e) {
        console.error('Error reading library IndexedDB:', e);
      }
    }

    // Priority 3: Server disk books-saved.json
    if (!loadedLibrary && window.location.protocol.startsWith('http')) {
      try {
        const response = await fetch('books-saved.json?t=' + Date.now());
        if (response.ok) {
          loadedLibrary = normalizeLibraryObject(await response.json());
          if (loadedLibrary) sourceLabel = 'נטען מקובץ books-saved.json';
        }
      } catch (e) {}
    }

    // Priority 4: First-time upgrade / fresh load -> build library from built-in books + existing user edits
    if (!loadedLibrary) {
      loadedLibrary = {
        version: 1,
        activeBookId: BOOK_ID_TOFERET,
        deletedBuiltinIds: [],
        books: []
      };
      sourceLabel = 'סדר שמור פעיל';
    }

    await ensureBuiltinBooksInLibrary(loadedLibrary);
    state.library = loadedLibrary;

    // Respect URL hash (#book=...&tab=...) if valid
    const hashState = getHashState();
    if (hashState.bookId === 'all-marketing') {
      state.isAllBooksMarketing = true;
      state.activeTab = 'marketing';
    } else {
      if (hashState.bookId && state.library.books.some(b => b.id === hashState.bookId)) {
        state.library.activeBookId = hashState.bookId;
      } else if (!state.library.books.some(b => b.id === state.library.activeBookId)) {
        state.library.activeBookId = state.library.books[0].id;
      }
      if (hashState.tab === 'marketing') {
        state.activeTab = 'marketing';
      }
    }

    const activeBook = getActiveBook();
    state.scenes = sanitizeScenes(activeBook ? activeBook.scenes : []);
    if (activeBook) {
      activeBook.scenes = state.scenes;
      activeBook.marketingItems = sanitizeMarketingItems(activeBook.marketingItems || [], activeBook.title);
      ensureBookThemeMap(activeBook);
      setBookHash(activeBook.id, state.activeTab);
    }
    state.originalScenes = JSON.parse(JSON.stringify(state.scenes));
    document.body.classList.toggle('mode-marketing', state.activeTab === 'marketing');

    updateBookHeaderUI();
    renderApp();
    notifyMarketingContextChanged();
    saveData(false);

    if (activeBook && state.activeTab !== 'marketing') {
      updateDataSourceBadge(`${sourceLabel} (${state.scenes.length} סצנות)`);
      if (elements.saveStatusIndicator) {
        elements.saveStatusIndicator.textContent = `✓ נטען הספר "${activeBook.title}" (${state.scenes.length} סצנות)`;
      }
    }
  }

  function updateDataSourceBadge(text) {
    if (!elements.dataSourceBadge) return;
    elements.dataSourceBadge.textContent = text;
    elements.dataSourceBadge.style.background = "#ecfdf5";
    elements.dataSourceBadge.style.color = "#047857";
    elements.dataSourceBadge.style.borderColor = "#a7f3d0";
  }

  async function loadScenesFromProjectExcelFile(isUserAction = false) {
    if (isUserAction) {
      showToast("בודק וטוען את קובץ האקסל 'סצנות לספר.xlsx'...", 'info');
    }

    // Direct fetch of the Excel file from project folder (works on server/localhost)
    const fileUrls = [
      '/api/excel',
      'סצנות לספר.xlsx',
      encodeURIComponent('סצנות לספר.xlsx'),
      'scenes.xlsx'
    ];

    // If running on remote host (like Vercel), also try local background server at localhost:8765
    if (window.location.protocol.startsWith('http') && !window.location.hostname.includes('localhost') && window.location.hostname !== '127.0.0.1') {
      fileUrls.push('http://localhost:8765/api/excel');
    }

    let fetched = false;

    for (const url of fileUrls) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 2500);
        const response = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), {
          signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (response.ok) {
          const buffer = await response.arrayBuffer();
          if (parseAndApplyExcelArrayBuffer(buffer)) {
            fetched = true;
            updateDataSourceBadge(`נטען מקובץ: סצנות לספר.xlsx (${state.scenes.length} סצנות)`);
            if (elements.saveStatusIndicator) {
              elements.saveStatusIndicator.textContent = `✓ נטענו ${state.scenes.length} סצנות ישירות מקובץ האקסל המעודכן`;
            }
            if (isUserAction) {
              showToast(`נטענו בהצלחה ${state.scenes.length} סצנות מקובץ האקסל המעודכן שבתיקייה!`, 'success');
            }
            return true;
          }
        }
      } catch (err) {
        // Fetch might be blocked by CORS or network timeout
      }
    }

    // Strategy B: If running under file:// or offline, load from embedded Excel binary (EMBEDDED_EXCEL_B64)
    if (!fetched && typeof EMBEDDED_EXCEL_B64 !== 'undefined' && typeof XLSX !== 'undefined') {
      try {
        const workbook = XLSX.read(EMBEDDED_EXCEL_B64, { type: 'base64' });
        if (parseWorkbook(workbook)) {
          updateDataSourceBadge(`נטען מקובץ: סצנות לספר.xlsx (${state.scenes.length} סצנות)`);
          if (elements.saveStatusIndicator) {
            elements.saveStatusIndicator.textContent = `✓ נטענו ${state.scenes.length} סצנות מקובץ האקסל של הפרויקט`;
          }
          if (isUserAction) {
            showToast(`נטענו מחדש ${state.scenes.length} סצנות מקובץ המקור!`, 'success');
          }
          return true;
        }
      } catch (e) {
        console.error('Error parsing embedded Excel:', e);
      }
    }

    // If user clicked but running on Vercel without local server, prompt file picker immediately!
    if (isUserAction) {
      showToast("כדי לטעון את הקובץ המעודכן ביותר ישירות מהמחשב שלך, בחר את 'סצנות לספר.xlsx'", 'info');
      if (elements.xlsxFileInput) {
        elements.xlsxFileInput.click();
      }
      return false;
    }

    // Strategy C: Fallback to DEFAULT_SCENES on initial load
    if (typeof DEFAULT_SCENES !== 'undefined' && Array.isArray(DEFAULT_SCENES)) {
      state.scenes = sanitizeScenes(JSON.parse(JSON.stringify(DEFAULT_SCENES)));
      state.originalScenes = JSON.parse(JSON.stringify(state.scenes));
      saveData();
      renderApp();
      updateDataSourceBadge(`נטען מקובץ: סצנות לספר.xlsx (${state.scenes.length} סצנות)`);
      return true;
    }

    return false;
  }

  function parseAndApplyExcelArrayBuffer(arrayBuffer) {
    if (typeof XLSX === 'undefined') return false;
    try {
      const data = new Uint8Array(arrayBuffer);
      const workbook = XLSX.read(data, { type: 'array' });
      return parseWorkbook(workbook);
    } catch (e) {
      console.error('Error parsing excel array buffer:', e);
      return false;
    }
  }

  function parseWorkbookToScenes(workbook, preserveStatusFromScenes = null, targetBook = null) {
    if (!workbook || !workbook.SheetNames || workbook.SheetNames.length === 0) return [];

    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];
    const jsonRows = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

    if (!jsonRows || jsonRows.length < 2) return [];

    const headers = jsonRows[0].map(h => (h ? h.toString().trim().toLowerCase() : ''));

    const mapKey = (headerName) => {
      const h = headerName.toLowerCase();
      if (h.includes('שם הספר') || h === 'ספר' || h === 'book' || h === 'book_name') return 'bookName';
      if (h.includes('מזהה') || h.includes('קוד') || h.includes('מספר') || h === 'id' || h.includes('scene_id')) return 'id';
      if (h.includes('כותרת') || h.includes('שם סצנה') || h === 'title') return 'title';
      if (h.includes('מבט') || h.includes('דמות') || h === 'pov' || h.includes('סטטוס') || h === 'status') return 'pov';
      if (h.includes('מקום') || h.includes('מיקום') || h.includes('אתר') || h === 'location') return 'location';
      if (h.includes('זמן') || h.includes('תאריך') || h === 'time') return 'time';
      if (h.includes('תקציר') || h.includes('עלילה') || h === 'summary') return 'summary';
      if (h.includes('נחשף') || h.includes('מידע') || h === 'revealed') return 'revealedInfo';
      if (h.includes('מקור') || h.includes('הערה') || h === 'source') return 'source';
      return null;
    };

    const headerMap = {};
    headers.forEach((h, idx) => {
      const field = mapKey(h);
      if (field) headerMap[field] = idx;
    });

    const targetBookCanonical = targetBook
      ? (targetBook.id === BOOK_ID_TOFERET ? BOOK_TITLE_TOFERET : normalizeBookTitleAlias(targetBook.title))
      : '';

    const parsedScenes = [];
    const unfilteredScenes = [];
    for (let i = 1; i < jsonRows.length; i++) {
      const row = jsonRows[i];
      if (!row || row.length === 0) continue;

      const rawBookName = headerMap.bookName !== undefined && row[headerMap.bookName]
        ? String(row[headerMap.bookName]).trim()
        : '';
      const rowBookCanonical = rawBookName ? normalizeBookTitleAlias(rawBookName) : '';

      const rawId = headerMap.id !== undefined && row[headerMap.id] ? String(row[headerMap.id]).trim() : '';
      const title = headerMap.title !== undefined && row[headerMap.title] ? String(row[headerMap.title]).trim() : '';
      const location = headerMap.location !== undefined && row[headerMap.location] ? String(row[headerMap.location]).trim() : '';
      const time = headerMap.time !== undefined && row[headerMap.time] !== undefined && row[headerMap.time] !== null ? formatTimelineValue(row[headerMap.time]) : '';
      const summary = headerMap.summary !== undefined && row[headerMap.summary] ? String(row[headerMap.summary]).trim() : '';
      const revealedInfo = headerMap.revealedInfo !== undefined && row[headerMap.revealedInfo] ? String(row[headerMap.revealedInfo]).trim() : '';
      const source = headerMap.source !== undefined && row[headerMap.source] ? String(row[headerMap.source]).trim() : '';

      if (!title && !summary && !location && !rawId) continue;

      const id = rawId || `#${unfilteredScenes.length + 1}`;

      let pov = '';
      if (headerMap.pov !== undefined) {
        pov = (row[headerMap.pov] !== undefined && row[headerMap.pov] !== null) ? String(row[headerMap.pov]).trim() : '';
      } else if (Array.isArray(preserveStatusFromScenes)) {
        const existing = preserveStatusFromScenes.find(s => s.id === id || (title && s.title === title));
        if (existing && existing.pov) {
          pov = existing.pov;
        }
      }

      const sceneObj = {
        id,
        title: title || `סצנה ${unfilteredScenes.length + 1}`,
        pov,
        location,
        time,
        summary,
        revealedInfo,
        source
      };

      unfilteredScenes.push(sceneObj);

      if (!targetBookCanonical || !rowBookCanonical || rowBookCanonical === targetBookCanonical) {
        parsedScenes.push(sceneObj);
      }
    }

    const finalScenes = parsedScenes.length > 0 ? parsedScenes : unfilteredScenes;
    return sanitizeScenes(finalScenes);
  }

  function parseWorkbook(workbook) {
    const activeBook = getActiveBook();
    const parsedScenes = parseWorkbookToScenes(workbook, state.scenes, activeBook);
    if (parsedScenes.length > 0) {
      state.scenes = parsedScenes;
      state.originalScenes = JSON.parse(JSON.stringify(state.scenes));
      const activeBook = getActiveBook();
      if (activeBook) {
        activeBook.scenes = state.scenes;
        ensureBookThemeMap(activeBook);
      }
      saveData();
      renderApp();
      return true;
    }
    return false;
  }

  function saveData(isManual = false) {
    const activeBook = getActiveBook();
    if (activeBook) {
      activeBook.scenes = state.scenes;
      activeBook.updatedAt = new Date().toISOString();
      ensureBookThemeMap(activeBook);
    }

    try {
      localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(state.library));
      // Mirror Toferet Hagaralot to legacy key for full backward compatibility
      if (activeBook && activeBook.id === BOOK_ID_TOFERET) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state.scenes));
        SceneDB.save(state.scenes, SceneDB.RECORD_KEY);
      }
      SceneDB.saveLibrary(state.library);

      // If running on local server via HTTP, persist directly to disk files
      syncToServerIfAvailable();
      renderBooksBar();

      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
      if (elements.saveStatusIndicator) {
        const bookLabel = activeBook ? `"${activeBook.title}" • ` : '';
        elements.saveStatusIndicator.textContent = `✓ נשמר לאחרונה ב-${timeStr} (${bookLabel}${state.scenes.length} סצנות)`;
      }
      if (elements.mktSaveStatusIndicator) {
        const totalMkt = getTotalMarketingCount();
        elements.mktSaveStatusIndicator.textContent = `✓ נשמר אוטומטית ב-${timeStr} (${totalMkt} פעילויות שיווק בספרייה)`;
      }
      if (elements.tabScenesCount) {
        elements.tabScenesCount.textContent = String(state.scenes.length);
      }
      if (elements.tabMarketingCount) {
        const mktCount = state.isAllBooksMarketing
          ? getTotalMarketingCount()
          : (activeBook && Array.isArray(activeBook.marketingItems) ? activeBook.marketingItems.length : 0);
        elements.tabMarketingCount.textContent = String(mktCount);
      }
      if (elements.dataSourceBadge) {
        if (state.activeTab === 'marketing') {
          const mktCount = state.isAllBooksMarketing
            ? getTotalMarketingCount()
            : (activeBook && Array.isArray(activeBook.marketingItems) ? activeBook.marketingItems.length : 0);
          elements.dataSourceBadge.textContent = state.isAllBooksMarketing
            ? `לוח שיווק מאוחד שמור ומגובה (${mktCount} פעילויות)`
            : `לוח שיווק שמור ומגובה (${mktCount} פעילויות)`;
        } else {
          elements.dataSourceBadge.textContent = `סדר שמור פעיל ומגובה (${state.scenes.length} סצנות)`;
        }
        elements.dataSourceBadge.style.background = "#ecfdf5";
        elements.dataSourceBadge.style.color = "#047857";
        elements.dataSourceBadge.style.borderColor = "#a7f3d0";
      }
      if (isManual) {
        if (elements.saveBtnText) elements.saveBtnText.textContent = 'נשמר בהצלחה! ✓';
        if (elements.btnSaveChanges) elements.btnSaveChanges.classList.add('saved-pulse');
        setTimeout(() => {
          if (elements.saveBtnText) elements.saveBtnText.textContent = 'שמור שינויים';
          if (elements.btnSaveChanges) elements.btnSaveChanges.classList.remove('saved-pulse');
        }, 2000);
        const targetLabel = state.isAllBooksMarketing ? 'כל הספרים' : `"${activeBook ? activeBook.title : ''}"`;
        showToast(`כל השינויים ב-${targetLabel} נשמרו בהצלחה!`, 'success');
      }
    } catch (e) {
      console.error('Failed to save to localStorage', e);
      SceneDB.saveLibrary(state.library);
      syncToServerIfAvailable();
      renderBooksBar();
      if (isManual) {
        showToast('נשמר בזיכרון מאובטח (IndexedDB)', 'info');
      }
    }
  }

  function syncToServerIfAvailable() {
    if (window.location.protocol.startsWith('http')) {
      const libraryPayload = JSON.stringify(state.library);
      const markSaved = () => {
        if (elements.saveStatusIndicator) {
          const current = elements.saveStatusIndicator.textContent;
          if (!current.includes('בקובץ')) {
            elements.saveStatusIndicator.textContent = current + ' | נשמר בקובץ המקומי ✓';
          }
        }
      };

      const postTo = (url) => fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: libraryPayload
      });

      postTo('/api/save-library').then(res => {
        if (res.ok) {
          markSaved();
        } else if (!window.location.hostname.includes('localhost') && window.location.hostname !== '127.0.0.1') {
          postTo('http://localhost:8765/api/save-library').then(r => { if (r.ok) markSaved(); }).catch(() => {});
        }
      }).catch(() => {
        if (!window.location.hostname.includes('localhost') && window.location.hostname !== '127.0.0.1') {
          postTo('http://localhost:8765/api/save-library').then(r => { if (r.ok) markSaved(); }).catch(() => {});
        }
      });
    }
  }

  // ==========================================================================
  // Filtering & Rendering
  // ==========================================================================
  function getFilteredScenes() {
    const query = state.filters.search.trim().toLowerCase();
    const povChar = state.filters.povChar;
    const exactPov = state.filters.exactPov;
    const locationFilter = state.filters.location;
    const timeFilter = state.filters.time;
    const sourceFilter = state.filters.source;

    return state.scenes.filter((scene) => {
      // Free text search
      if (query) {
        const textToSearch = [
          scene.id,
          scene.title,
          scene.pov,
          scene.location,
          scene.time,
          scene.summary,
          scene.revealedInfo,
          scene.source
        ].join(' ').toLowerCase();

        if (!textToSearch.includes(query)) return false;
      }

      // POV Character pill filter
      if (povChar !== 'all') {
        if (!scene.pov || !scene.pov.includes(povChar)) return false;
      }

      // Exact POV dropdown filter
      if (exactPov !== 'all' && scene.pov !== exactPov) return false;

      // Source filter (supports multi-selection with Ctrl or single source)
      if (state.filters.sources && state.filters.sources.length > 0) {
        const sceneSrc = scene.source ? scene.source.trim() : 'ללא מקור';
        if (!state.filters.sources.includes(sceneSrc)) return false;
      } else if (sourceFilter !== 'all' && scene.source !== sourceFilter) {
        return false;
      }

      // Location filter
      if (locationFilter !== 'all' && scene.location !== locationFilter) return false;

      // Time filter
      if (timeFilter !== 'all' && scene.time !== timeFilter) return false;

      return true;
    });
  }

  function renderApp() {
    updateFilterOptions();
    renderScenes();
    updateStats();
  }

  function renderScenes() {
    const filteredScenes = getFilteredScenes();
    const container = elements.scenesContainer;
    container.innerHTML = '';

    container.className = `scenes-container ${state.viewMode}-view`;

    if (filteredScenes.length === 0) {
      elements.emptyState.style.display = 'block';
      container.style.display = 'none';
      return;
    }

    elements.emptyState.style.display = 'none';
    container.style.display = (state.viewMode === 'grid') ? 'grid' : 'flex';

    const fragment = document.createDocumentFragment();

    filteredScenes.forEach((scene) => {
      const globalIndex = state.scenes.indexOf(scene) + 1;
      const card = createSceneCardElement(scene, globalIndex);
      fragment.appendChild(card);
    });

    container.appendChild(fragment);
    attachDragAndDropHandlers();
  }

  function getPovStyleClass(povText) {
    if (!povText) return 'pov-generic';
    if (povText.includes('קניבליזציה')) return 'status-cannibalized-pill';
    if (povText.includes('נמחק')) return 'status-deleted-pill';
    if (povText.includes('לכתוב')) return 'status-write-scene-pill';
    if (povText.includes('בעריכה')) return 'status-editing-pill';
    if (povText.includes('סגור')) return 'pov-closed-pill';
    if (povText.includes('שרה')) return 'pov-shara';
    if (povText.includes('רפאל שאול')) return 'pov-raphael-shaul';
    if (povText.includes('רפאל אלטרס')) return 'pov-raphael-altras';
    if (povText.includes('מאיר')) return 'pov-meir';
    if (povText.includes('סלווטור')) return 'pov-salvatore';
    if (povText.includes('סולטנה')) return 'pov-sultana';
    if (povText.includes('ניסים')) return 'pov-nissim';
    if (povText.includes('מלכה')) return 'pov-malka';
    if (povText.includes('לואיזה')) return 'pov-louisa';
    if (povText.includes('סוזט')) return 'pov-souzette';
    return 'pov-generic';
  }

  function getSourceThemeClass(sourceText) {
    if (!sourceText) return 'source-theme-generic';
    const s = sourceText.trim();
    if (!s || s === 'ללא מקור') return 'source-theme-generic';

    const activeBook = getActiveBook();
    // Preserve exact original character colors for "תופרת הגורלות"
    if (!activeBook || activeBook.id === BOOK_ID_TOFERET) {
      if (s.includes('שירה')) return 'source-theme-shira';
      if (s.includes('שרה')) return 'source-theme-shara';
      if (s.includes('רפאל')) return 'source-theme-raphael';
      if (s.includes('סלווטור')) return 'source-theme-salvatore';
      if (s.includes('סוזט')) return 'source-theme-souzette';
      if (s.includes('מלכה')) return 'source-theme-malka';
      if (s.includes('מאיר')) return 'source-theme-meir';
      if (s.includes('ניסים')) return 'source-theme-nissim';
      return 'source-theme-generic';
    }

    // Dynamic deterministic 8-color assignment for all other books (using the exact same palette)
    ensureBookThemeMap(activeBook);
    if (!activeBook.sourceThemeMap[s]) {
      const idx = Object.keys(activeBook.sourceThemeMap).length;
      activeBook.sourceThemeMap[s] = SOURCE_THEME_PALETTE[idx % SOURCE_THEME_PALETTE.length];
    }
    return activeBook.sourceThemeMap[s];
  }

  function createSceneCardElement(scene, sequenceNum) {
    const card = document.createElement('article');
    const sourceThemeClass = getSourceThemeClass(scene.source);
    card.className = `scene-card ${sourceThemeClass}`;
    card.setAttribute('draggable', 'true');
    card.dataset.id = scene.id;

    const timelineNodeHtml = state.viewMode === 'timeline' 
      ? `<div class="timeline-node" title="סצנה #${sequenceNum}">${sequenceNum}</div>` 
      : '';

    const povClass = getPovStyleClass(scene.pov);
    const cleanPov = scene.pov ? scene.pov.trim().replace(/^["']|["']$/g, '').trim() : '';
    const isCannibalized = cleanPov.includes('קניבליזציה');
    const isDeleted = !isCannibalized && cleanPov.includes('נמחק');
    const isWriteScene = cleanPov.includes('לכתוב');
    const isEditingStatus = cleanPov.includes('בעריכה');
    const isClosedPov = cleanPov === 'סגור';
    let povBoxClass = '';
    if (isCannibalized) {
      povBoxClass = 'status-cannibalized';
    } else if (isDeleted) {
      povBoxClass = 'status-deleted';
    } else if (isWriteScene) {
      povBoxClass = 'status-write-scene';
    } else if (isEditingStatus) {
      povBoxClass = 'status-editing';
    } else if (isClosedPov) {
      povBoxClass = 'pov-closed';
    } else if (!cleanPov) {
      povBoxClass = 'pov-empty';
    }

    card.innerHTML = `
      ${timelineNodeHtml}
      <div class="card-top-row">
        <div class="card-identity">
          <span class="drag-handle" title="גרור כדי לסדר מחדש" aria-label="גרירה">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"><circle cx="9" cy="5" r="1.5"/><circle cx="15" cy="5" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="19" r="1.5"/><circle cx="15" cy="19" r="1.5"/></svg>
          </span>
          <span class="scene-seq-badge" title="מיקום סידורי ברצף הספר"><span class="seq-hash">#</span>${sequenceNum}</span>
          <span class="scene-id-badge">${escapeHtml(scene.id || 'ללא מזהה')}</span>
        </div>
        <div class="card-actions-menu">
          <button class="card-btn move-up-btn" data-id="${scene.id}" title="הזז קדימה (למעלה)">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7"/></svg>
          </button>
          <button class="card-btn move-down-btn" data-id="${scene.id}" title="הזז אחורה (למטה)">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
          </button>
          <button class="card-btn duplicate-btn duplicate-scene-btn" data-id="${scene.id}" title="שכפל כרטיסיה">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"><rect x="9" y="9" width="13" height="13" rx="2" stroke-width="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" stroke-width="2"/></svg>
          </button>
          <button class="card-btn edit-scene-btn" data-id="${scene.id}" title="ערוך סצנה">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
          </button>
          <button class="card-btn delete-btn delete-scene-btn" data-id="${scene.id}" title="מחק סצנה">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
          </button>
        </div>
      </div>

      <h2 class="scene-title">${escapeHtml(scene.title || 'סצנה ללא כותרת')}</h2>

      <div class="scene-meta-row">
        ${scene.pov ? `
          <span class="meta-pill pov-pill ${povClass}" title="נקודת מבט (POV)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            ${escapeHtml(scene.pov)}
          </span>` : ''}

        ${scene.location ? `
          <span class="meta-pill location-pill" title="מיקום">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
            ${escapeHtml(scene.location)}
          </span>` : ''}

        ${scene.time ? `
          <span class="meta-pill time-pill" title="זמן עלילתי">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            ${escapeHtml(scene.time)}
          </span>` : ''}
      </div>

      ${scene.summary ? `
        <div class="scene-summary">${escapeHtml(scene.summary)}</div>
      ` : ''}

      <div class="pov-info-box ${povBoxClass}">
        <div class="pov-info-header">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
          <span>סטטוס</span>
        </div>
        <div class="pov-info-body">${scene.pov ? escapeHtml(scene.pov) : '<span class="empty-hint">ריק</span>'}</div>
      </div>

      ${scene.revealedInfo ? `
        <div class="revealed-info-box">
          <div class="revealed-info-header">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
            <span>מידע שנחשף</span>
          </div>
          <div class="revealed-info-body">${escapeHtml(scene.revealedInfo)}</div>
        </div>
      ` : ''}

      ${scene.source ? `
        <div class="scene-source-footer clickable-source-tag" title="לחץ לסינון מקור זה (החזק Ctrl לבחירה מרובה)" style="cursor: pointer;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"/></svg>
          <span>מקור: <strong>${escapeHtml(scene.source)}</strong></span>
        </div>
      ` : ''}
    `;

    const sourceTag = card.querySelector('.clickable-source-tag');
    if (sourceTag && scene.source) {
      sourceTag.addEventListener('click', (e) => {
        e.stopPropagation();
        const src = scene.source.trim();
        const isMulti = e.ctrlKey || e.metaKey || e.shiftKey;
        if (isMulti) {
          const current = state.filters.sources || [];
          if (current.includes(src)) {
            setSourceFilter(current.filter(s => s !== src));
          } else {
            setSourceFilter([...current, src]);
          }
        } else {
          setSourceFilter([src]);
        }
        renderApp();
      });
    }

    const dupBtn = card.querySelector('.duplicate-scene-btn');
    if (dupBtn) {
      dupBtn.addEventListener('click', (e) => { e.stopPropagation(); duplicateScene(scene.id); });
    }
    card.querySelector('.edit-scene-btn').addEventListener('click', (e) => { e.stopPropagation(); openEditModal(scene.id); });
    card.querySelector('.delete-scene-btn').addEventListener('click', (e) => { e.stopPropagation(); deleteScene(scene.id); });
    card.querySelector('.move-up-btn').addEventListener('click', (e) => { e.stopPropagation(); moveSceneRelative(scene.id, -1); });
    card.querySelector('.move-down-btn').addEventListener('click', (e) => { e.stopPropagation(); moveSceneRelative(scene.id, 1); });

    return card;
  }

  // ==========================================================================
  // Drag and Drop Logic
  // ==========================================================================
  function attachDragAndDropHandlers() {
    const cards = elements.scenesContainer.querySelectorAll('.scene-card');

    cards.forEach(card => {
      card.addEventListener('dragstart', handleDragStart);
      card.addEventListener('dragenter', handleDragEnter);
      card.addEventListener('dragover', handleDragOver);
      card.addEventListener('dragleave', handleDragLeave);
      card.addEventListener('drop', handleDrop);
      card.addEventListener('dragend', handleDragEnd);
    });
  }

  function handleDragStart(e) {
    state.draggedId = this.dataset.id;
    this.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', this.dataset.id);

    const hasSourceFilter = (state.filters.sources && state.filters.sources.length > 0) || state.filters.source !== 'all';
    const isFiltered = state.filters.search || state.filters.povChar !== 'all' || 
                       state.filters.exactPov !== 'all' || hasSourceFilter ||
                       state.filters.location !== 'all' || state.filters.time !== 'all';
    if (isFiltered) {
      showToast('שים לב: הסידור מחדש משפיע על הרצף המלא של הספר', 'info');
    }
  }

  function handleDragOver(e) {
    if (e.preventDefault) {
      e.preventDefault();
    }
    e.dataTransfer.dropEffect = 'move';
    return false;
  }

  function handleDragEnter() {
    if (this.dataset.id !== state.draggedId) {
      this.classList.add('drag-over');
    }
  }

  function handleDragLeave() {
    this.classList.remove('drag-over');
  }

  function handleDrop(e) {
    e.stopPropagation();
    e.preventDefault();
    this.classList.remove('drag-over');

    const sourceId = state.draggedId;
    const targetId = this.dataset.id;

    if (!sourceId || !targetId || sourceId === targetId) return;

    const fromIndex = state.scenes.findIndex(s => s.id === sourceId);
    const toIndex = state.scenes.findIndex(s => s.id === targetId);

    if (fromIndex !== -1 && toIndex !== -1) {
      const [movedItem] = state.scenes.splice(fromIndex, 1);
      state.scenes.splice(toIndex, 0, movedItem);

      saveData();
      renderApp();
      showToast(`סצנה "${movedItem.title}" הועברה למיקום #${toIndex + 1}`, 'success');
    }
  }

  function handleDragEnd() {
    this.classList.remove('dragging');
    const cards = elements.scenesContainer.querySelectorAll('.scene-card');
    cards.forEach(card => card.classList.remove('drag-over'));
    state.draggedId = null;
  }

  function moveSceneRelative(sceneId, offset) {
    const currentIndex = state.scenes.findIndex(s => s.id === sceneId);
    if (currentIndex === -1) return;

    const newIndex = currentIndex + offset;
    if (newIndex < 0 || newIndex >= state.scenes.length) return;

    const [item] = state.scenes.splice(currentIndex, 1);
    state.scenes.splice(newIndex, 0, item);

    saveData();
    renderApp();
  }

  // ==========================================================================
  // Filter Options & Stats
  // ==========================================================================
  function updateFilterOptions() {
    // 1. POV Character Pills
    const povChipsHtml = [`
      <button class="pov-chip ${state.filters.povChar === 'all' ? 'active' : ''}" data-char="all">
        הכל <span class="chip-count">${state.scenes.length}</span>
      </button>
    `];

    PRIMARY_CHARACTERS.forEach(char => {
      const count = state.scenes.filter(s => s.pov && s.pov.includes(char)).length;
      if (count > 0) {
        povChipsHtml.push(`
          <button class="pov-chip ${state.filters.povChar === char ? 'active' : ''}" data-char="${escapeHtml(char)}">
            ${escapeHtml(char)} <span class="chip-count">${count}</span>
          </button>
        `);
      }
    });

    if (elements.povChipsContainer) {
      elements.povChipsContainer.innerHTML = povChipsHtml.join('');
      elements.povChipsContainer.querySelectorAll('.pov-chip').forEach(btn => {
        btn.addEventListener('click', () => {
          state.filters.povChar = btn.dataset.char;
          renderApp();
        });
      });
    }

    // 2. Exact POV Dropdown
    if (elements.povFilterSelect) {
      const currentExact = state.filters.exactPov;
      const defaultStatuses = ['לכתוב את הסצנה', 'בעריכה', 'סגור', 'נמחק', 'נמחק ועבר קניבליזציה'];
      const sceneStatuses = state.scenes.map(s => s.pov).filter(Boolean);
      const allPovs = Array.from(new Set([...defaultStatuses, ...sceneStatuses])).sort();
      elements.povFilterSelect.innerHTML = '<option value="all">כל הסטטוסים</option>' +
        allPovs.map(p => `<option value="${escapeHtml(p)}" ${p === currentExact ? 'selected' : ''}>${escapeHtml(p)}</option>`).join('');
    }

    // 3. Source Filter Buttons & Dropdown
    const sourceCounts = {};
    state.scenes.forEach(s => {
      const src = s.source ? s.source.trim() : 'ללא מקור';
      sourceCounts[src] = (sourceCounts[src] || 0) + 1;
    });

    const uniqueSources = Object.keys(sourceCounts).sort();
    const activeSources = state.filters.sources || [];
    const isAllActive = activeSources.length === 0;

    if (elements.sourceChipsContainer) {
      const sourceChipsHtml = [`
        <button class="source-chip ${isAllActive ? 'active' : ''}" data-source="all" title="הצג את כל המקורות">
          כל המקורות <span class="chip-count">${state.scenes.length}</span>
        </button>
      `];

      uniqueSources.forEach(src => {
        const themeClass = getSourceThemeClass(src);
        const isActive = activeSources.includes(src);
        sourceChipsHtml.push(`
          <button class="source-chip ${themeClass} ${isActive ? 'active' : ''}" 
                  data-source="${escapeHtml(src)}" 
                  title="${escapeHtml(src)} (לחץ לבחירה, החזק Ctrl לבחירה מרובה)">
            ${escapeHtml(src)} <span class="chip-count">${sourceCounts[src]}</span>
          </button>
        `);
      });

      elements.sourceChipsContainer.innerHTML = sourceChipsHtml.join('');
      elements.sourceChipsContainer.querySelectorAll('.source-chip').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const clickedSrc = btn.dataset.source;
          const isMulti = e.ctrlKey || e.metaKey || e.shiftKey;

          if (clickedSrc === 'all') {
            setSourceFilter([]);
          } else if (isMulti) {
            // Multi-selection with Ctrl / Cmd / Shift
            const current = state.filters.sources || [];
            if (current.includes(clickedSrc)) {
              setSourceFilter(current.filter(s => s !== clickedSrc));
            } else {
              setSourceFilter([...current, clickedSrc]);
            }
          } else {
            // Single selection without Ctrl: toggle off if already the sole selection, else select only it
            const current = state.filters.sources || [];
            if (current.length === 1 && current[0] === clickedSrc) {
              setSourceFilter([]);
            } else {
              setSourceFilter([clickedSrc]);
            }
          }

          renderApp();

          if (isMulti && state.filters.sources.length > 1) {
            const count = getFilteredScenes().length;
            showToast(`סינון מרובה פעיל: ${state.filters.sources.join(' + ')} (${count} סצנות)`, 'info');
          }
        });
      });
    }

    if (elements.sourceFilterSelect) {
      let optionsHtml = '<option value="all">כל המקורות</option>';
      if (activeSources.length > 1) {
        optionsHtml = `<option value="multiple" selected>מקורות נבחרים (${activeSources.length})</option>` + optionsHtml;
      }
      optionsHtml += uniqueSources.map(src => {
        const isSelected = activeSources.length === 1 && activeSources[0] === src;
        return `<option value="${escapeHtml(src)}" ${isSelected ? 'selected' : ''}>${escapeHtml(src)} (${sourceCounts[src]})</option>`;
      }).join('');
      elements.sourceFilterSelect.innerHTML = optionsHtml;
      if (activeSources.length === 0) {
        elements.sourceFilterSelect.value = 'all';
      }
    }

    // 4. Location Dropdown
    const currentLoc = state.filters.location;
    const locations = Array.from(new Set(state.scenes.map(s => s.location).filter(Boolean))).sort();
    elements.locationFilterSelect.innerHTML = '<option value="all">כל המיקומים</option>' +
      locations.map(loc => `<option value="${escapeHtml(loc)}" ${loc === currentLoc ? 'selected' : ''}>${escapeHtml(loc)}</option>`).join('');

    // 5. Time Dropdown
    const currentTime = state.filters.time;
    const times = Array.from(new Set(state.scenes.map(s => s.time).filter(Boolean))).sort();
    elements.timeFilterSelect.innerHTML = '<option value="all">כל הזמנים העלילתיים</option>' +
      times.map(t => `<option value="${escapeHtml(t)}" ${t === currentTime ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('');
  }

  function updateStats() {
    const total = state.scenes.length;
    const filtered = getFilteredScenes().length;

    elements.totalScenesCount.textContent = total;
    
    const hasSourceFilter = state.filters.sources && state.filters.sources.length > 0;
    const isFiltered = state.filters.search || state.filters.povChar !== 'all' || 
                       state.filters.exactPov !== 'all' || hasSourceFilter ||
                       state.filters.location !== 'all' || state.filters.time !== 'all';

    if (isFiltered) {
      elements.filteredCountDisplay.textContent = `(מוצגות ${filtered})`;
      elements.activeFilterBadge.style.display = 'inline-flex';
      
      let filterDesc = [];
      if (state.filters.search) filterDesc.push(`חיפוש: "${state.filters.search}"`);
      if (hasSourceFilter) {
        if (state.filters.sources.length === 1) {
          filterDesc.push(`מקור: ${state.filters.sources[0]}`);
        } else {
          filterDesc.push(`מקורות: ${state.filters.sources.join(' + ')}`);
        }
      }
      if (state.filters.povChar !== 'all') filterDesc.push(`דמות: ${state.filters.povChar}`);
      if (state.filters.exactPov !== 'all') filterDesc.push(`סטטוס: ${state.filters.exactPov}`);
      if (state.filters.location !== 'all') filterDesc.push(`מיקום: ${state.filters.location}`);
      if (state.filters.time !== 'all') filterDesc.push(`זמן: ${state.filters.time}`);

      elements.activeFilterText.textContent = filterDesc.join(', ');
    } else {
      elements.filteredCountDisplay.textContent = '';
      elements.activeFilterBadge.style.display = 'none';
    }

    elements.searchClearBtn.style.display = state.filters.search ? 'block' : 'none';
  }

  function clearAllFilters() {
    state.filters.search = '';
    state.filters.povChar = 'all';
    state.filters.exactPov = 'all';
    setSourceFilter([]);
    state.filters.location = 'all';
    state.filters.time = 'all';
    elements.searchInput.value = '';
    if (elements.povFilterSelect) elements.povFilterSelect.value = 'all';
    if (elements.sourceFilterSelect) elements.sourceFilterSelect.value = 'all';
    renderApp();
  }

  // ==========================================================================
  // Scene Editing & Managing
  // ==========================================================================
  function openAddModal() {
    state.editingSceneId = null;
    elements.sceneModalTitle.textContent = 'הוספת סצנה חדשה';
    elements.sceneForm.reset();
    
    const nextNum = state.scenes.length + 1;
    elements.inputSceneId.value = `scene_${nextNum}`;
    
    if (elements.modalCurrentSeqTag) {
      elements.modalCurrentSeqTag.textContent = `מיקום ברירת מחדל: בסוף הספר (#${nextNum})`;
    }
    if (elements.inputScenePosition) elements.inputScenePosition.value = '';
    if (elements.repositionFeedback) {
      elements.repositionFeedback.textContent = '';
      elements.repositionFeedback.className = 'reposition-feedback';
    }
    if (elements.btnDuplicateModal) {
      elements.btnDuplicateModal.style.display = 'none';
    }
    
    openModal(elements.sceneModal);
  }

  function updateRepositionFeedback() {
    if (!elements.repositionFeedback || !elements.inputScenePosition) return;
    const rawVal = elements.inputScenePosition.value.trim();
    if (!rawVal) {
      elements.repositionFeedback.textContent = '';
      elements.repositionFeedback.className = 'reposition-feedback';
      return;
    }

    const targetNum = parseInt(rawVal, 10);
    if (isNaN(targetNum) || targetNum < 0) {
      elements.repositionFeedback.textContent = 'מספר כרטיסיה לא תקין';
      elements.repositionFeedback.className = 'reposition-feedback target-invalid';
      return;
    }

    if (targetNum === 0) {
      elements.repositionFeedback.textContent = '← תועבר לתחילת הספר (כרטיסיה ראשונה #1)';
      elements.repositionFeedback.className = 'reposition-feedback target-top';
      return;
    }

    const currentIdx = state.editingSceneId 
      ? state.scenes.findIndex(s => s.id === state.editingSceneId) 
      : -1;
    const currentSeq = currentIdx !== -1 ? currentIdx + 1 : -1;

    if (currentSeq !== -1 && targetNum === currentSeq) {
      elements.repositionFeedback.textContent = '← מיקום זהה למיקום הנוכחי (ללא שינוי)';
      elements.repositionFeedback.className = 'reposition-feedback target-same';
      return;
    }

    if (targetNum > state.scenes.length) {
      const lastScene = state.scenes[state.scenes.length - 1];
      const lastTitle = lastScene ? ` "${lastScene.title}"` : '';
      elements.repositionFeedback.textContent = `← תועבר לסוף הספר (אחרי #${state.scenes.length}${lastTitle})`;
      elements.repositionFeedback.className = 'reposition-feedback target-found';
      return;
    }

    const targetScene = state.scenes[targetNum - 1];
    if (targetScene) {
      elements.repositionFeedback.textContent = `← תמוקם מיד אחרי כרטיסיה #${targetNum}: "${targetScene.title}"`;
      elements.repositionFeedback.className = 'reposition-feedback target-found';
    }
  }

  function openEditModal(sceneId) {
    const scene = state.scenes.find(s => s.id === sceneId);
    if (!scene) return;

    state.editingSceneId = sceneId;
    elements.sceneModalTitle.textContent = `עריכת סצנה: ${scene.title}`;
    
    elements.inputSceneId.value = scene.id || '';
    elements.inputSceneTitle.value = scene.title || '';
    elements.inputScenePov.value = scene.pov || '';
    elements.inputSceneLocation.value = scene.location || '';
    elements.inputSceneTime.value = scene.time || '';
    elements.inputSceneSummary.value = scene.summary || '';
    elements.inputSceneRevealed.value = scene.revealedInfo || '';
    elements.inputSceneSource.value = scene.source || '';

    const currentIndex = state.scenes.findIndex(s => s.id === sceneId);
    const currentSeqNum = currentIndex !== -1 ? currentIndex + 1 : 1;
    if (elements.modalCurrentSeqTag) {
      elements.modalCurrentSeqTag.textContent = `מיקום נוכחי: #${currentSeqNum} מתוך ${state.scenes.length}`;
    }
    if (elements.inputScenePosition) elements.inputScenePosition.value = '';
    if (elements.repositionFeedback) {
      elements.repositionFeedback.textContent = '';
      elements.repositionFeedback.className = 'reposition-feedback';
    }
    if (elements.btnDuplicateModal) {
      elements.btnDuplicateModal.style.display = 'inline-flex';
    }

    openModal(elements.sceneModal);
  }

  function handleSceneFormSubmit(e) {
    e.preventDefault();

    let assignedId = elements.inputSceneId.value.trim();
    if (!assignedId) {
      assignedId = `scene_${state.scenes.length + 1}`;
    }
    if (!state.editingSceneId && state.scenes.some(s => s.id === assignedId)) {
      assignedId = `scene_${state.scenes.length + 1}_${Date.now().toString().slice(-4)}`;
    }

    const sceneData = {
      id: assignedId,
      title: elements.inputSceneTitle.value.trim() || 'ללא כותרת',
      pov: elements.inputScenePov.value.trim(),
      location: elements.inputSceneLocation.value.trim(),
      time: formatTimelineValue(elements.inputSceneTime.value),
      summary: elements.inputSceneSummary.value.trim(),
      revealedInfo: elements.inputSceneRevealed.value.trim(),
      source: elements.inputSceneSource.value.trim()
    };

    const posVal = elements.inputScenePosition ? elements.inputScenePosition.value.trim() : '';

    if (state.editingSceneId) {
      const oldIndex = state.scenes.findIndex(s => s.id === state.editingSceneId);
      if (oldIndex !== -1) {
        const updatedScene = { ...state.scenes[oldIndex], ...sceneData };
        state.scenes[oldIndex] = updatedScene;

        if (posVal !== '') {
          const targetNum = parseInt(posVal, 10);
          const currentSeq = oldIndex + 1;
          if (!isNaN(targetNum) && targetNum >= 0 && targetNum !== currentSeq) {
            if (targetNum === 0) {
              const [removed] = state.scenes.splice(oldIndex, 1);
              state.scenes.unshift(removed);
              showToast(`הסצנה עודכנה והועברה לתחילת הספר (#1)`, 'success');
            } else {
              const boundedTargetNum = Math.min(targetNum, state.scenes.length);
              const targetScene = state.scenes[boundedTargetNum - 1];
              if (targetScene && targetScene.id !== updatedScene.id) {
                const [removed] = state.scenes.splice(oldIndex, 1);
                const newTargetIndex = state.scenes.findIndex(s => s.id === targetScene.id);
                const insertIndex = newTargetIndex + 1;
                state.scenes.splice(insertIndex, 0, removed);
                showToast(`הסצנה עודכנה והועברה למיקום #${insertIndex + 1} (מיד אחרי כרטיסיה #${boundedTargetNum})`, 'success');
              } else {
                showToast('הסצנה עודכנה בהצלחה', 'success');
              }
            }
          } else {
            showToast('הסצנה עודכנה בהצלחה', 'success');
          }
        } else {
          showToast('הסצנה עודכנה בהצלחה', 'success');
        }
      }
    } else {
      if (posVal !== '') {
        const targetNum = parseInt(posVal, 10);
        if (!isNaN(targetNum) && targetNum === 0) {
          state.scenes.unshift(sceneData);
          showToast(`סצנה חדשה נוספה בראש הספר (#1)`, 'success');
        } else if (!isNaN(targetNum) && targetNum > 0) {
          const insertIdx = Math.min(targetNum, state.scenes.length);
          state.scenes.splice(insertIdx, 0, sceneData);
          showToast(`סצנה חדשה נוספה במיקום #${insertIdx + 1} (אחרי כרטיסיה #${insertIdx})`, 'success');
        } else {
          state.scenes.push(sceneData);
          showToast('סצנה חדשה נוספה לספר', 'success');
        }
      } else {
        state.scenes.push(sceneData);
        showToast('סצנה חדשה נוספה לספר', 'success');
      }
    }

    saveData();
    closeAllModals();
    renderApp();
  }

  function deleteScene(sceneId) {
    const scene = state.scenes.find(s => s.id === sceneId);
    if (!scene) return;

    if (confirm(`האם אתה בטוח שברצונך למחוק את הסצנה "${scene.title}"?`)) {
      state.scenes = state.scenes.filter(s => s.id !== sceneId);
      saveData();
      renderApp();
      showToast('הסצנה נמחקה', 'info');
    }
  }

  function duplicateScene(sceneId, overrideData = null) {
    const originalIndex = state.scenes.findIndex(s => s.id === sceneId);
    if (originalIndex === -1) return;

    const originalScene = state.scenes[originalIndex];

    // Generate unique ID for the duplicated card
    let baseId = originalScene.id ? `${originalScene.id}_copy` : `scene_${Date.now()}`;
    let newId = baseId;
    let counter = 1;
    while (state.scenes.some(s => s.id === newId)) {
      newId = `${baseId}_${counter++}`;
    }

    const baseTitle = (overrideData && overrideData.title)
      ? overrideData.title
      : `${originalScene.title || 'סצנה'} (עותק)`;

    const newScene = {
      ...originalScene,
      ...(overrideData || {}),
      id: newId,
      title: baseTitle
    };

    // Insert immediately after the original scene
    const insertIndex = originalIndex + 1;
    state.scenes.splice(insertIndex, 0, newScene);

    // Persist changes to storage
    saveData();

    // Re-render
    renderApp();

    const newSeqNum = insertIndex + 1;
    showToast(`הכרטיסיה "${originalScene.title}" שוכפלה בהצלחה (מיקום #${newSeqNum})`, 'success');

    // Smooth scroll to the newly created card and pulse highlight it
    setTimeout(() => {
      const newCard = elements.scenesContainer.querySelector(`.scene-card[data-id="${newId}"]`);
      if (newCard) {
        newCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        newCard.classList.add('scene-card-highlight');
        setTimeout(() => {
          newCard.classList.remove('scene-card-highlight');
        }, 2200);
      }
    }, 150);
  }

  // ==========================================================================
  // Export Functions
  // ==========================================================================
  function getSafeFilePrefix(bookTitle) {
    return (bookTitle || 'book').replace(/[\\/:*?"<>|]+/g, '-').trim();
  }

  function openExportModal() {
    const activeBook = getActiveBook();
    if (elements.exportModalTitle) {
      elements.exportModalTitle.textContent = activeBook
        ? `ייצוא סדר הסצנות המעודכן — ${activeBook.title}`
        : 'ייצוא סדר הסצנות המעודכן';
    }
    const formatted = generateFormattedOutline();
    elements.exportPreviewText.value = formatted;
    openModal(elements.exportModal);
  }

  // ==========================================================================
  // Multi-Book Library Modals (New Book & Manage Books)
  // ==========================================================================
  function openNewBookModal() {
    state.pendingNewBookScenes = null;
    state.pendingNewBookFileName = '';
    if (elements.newBookForm) elements.newBookForm.reset();
    if (elements.newBookExcelInput) elements.newBookExcelInput.value = '';
    if (elements.newBookExcelDropzone) elements.newBookExcelDropzone.classList.remove('has-file');
    if (elements.newBookExcelStatus) {
      elements.newBookExcelStatus.textContent = 'ניתן לבחור קובץ .xlsx או להשאיר ריק כדי להתחיל ספר חדש מאפס.';
    }
    openModal(elements.newBookModal);
    if (elements.inputNewBookTitle) {
      setTimeout(() => elements.inputNewBookTitle.focus(), 50);
    }
  }

  function handleNewBookExcelSelected(file) {
    if (!file) return;
    if (typeof XLSX === 'undefined') {
      showToast('ספריית קריאת האקסל לא נטענה. בדוק חיבור אינטרנט ונסה שוב.', 'warning');
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = new Uint8Array(ev.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const parsedScenes = parseWorkbookToScenes(workbook, null);
        if (parsedScenes.length === 0) {
          state.pendingNewBookScenes = null;
          state.pendingNewBookFileName = '';
          if (elements.newBookExcelDropzone) elements.newBookExcelDropzone.classList.remove('has-file');
          if (elements.newBookExcelStatus) {
            elements.newBookExcelStatus.textContent = 'לא נמצאו סצנות תקינות בקובץ שנבחר. ודאי ששורה 1 מכילה כותרות.';
          }
          showToast('לא נמצאו סצנות תקינות בקובץ האקסל', 'warning');
          return;
        }

        state.pendingNewBookScenes = parsedScenes;
        state.pendingNewBookFileName = file.name;
        if (elements.newBookExcelDropzone) elements.newBookExcelDropzone.classList.add('has-file');
        if (elements.newBookExcelStatus) {
          elements.newBookExcelStatus.textContent = `✓ הקובץ "${file.name}" נטען — נמצאו ${parsedScenes.length} סצנות מוכנות לספר החדש!`;
        }
        // Auto-suggest book title from filename if title input is empty (mapping "שלוש טבעות על צלקת" -> "תופרת הגורלות")
        if (elements.inputNewBookTitle && !elements.inputNewBookTitle.value.trim()) {
          const suggested = file.name.replace(/\.(xlsx|xls)$/i, '').trim();
          elements.inputNewBookTitle.value = normalizeBookTitleAlias(suggested);
        }
      } catch (err) {
        console.error('Error reading Excel file for new book:', err);
        showToast('שגיאה בקריאת קובץ האקסל', 'warning');
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function handleNewBookFormSubmit(e) {
    e.preventDefault();
    const rawTitle = elements.inputNewBookTitle ? elements.inputNewBookTitle.value.trim() : '';
    if (!rawTitle) {
      showToast('יש להזין שם לספר החדש', 'warning');
      return;
    }

    const title = normalizeBookTitleAlias(rawTitle);
    const now = new Date().toISOString();
    const scenes = Array.isArray(state.pendingNewBookScenes)
      ? sanitizeScenes(state.pendingNewBookScenes)
      : [];

    // Route "שלוש טבעות על צלקת" directly to existing "תופרת הגורלות" book instead of duplicating
    if (isToferetAlias(rawTitle)) {
      const existingToferet = state.library.books.find(b => b.id === BOOK_ID_TOFERET || isToferetAlias(b.title));
      if (existingToferet) {
        if (scenes.length > 0) {
          if (!confirm(`"${rawTitle}" משויך לספר "${existingToferet.title}".\nלהחליף את הסצנות בספר "${existingToferet.title}" ב-${scenes.length} הסצנות מהקובץ?`)) {
            return;
          }
          existingToferet.scenes = scenes;
          existingToferet.updatedAt = now;
          ensureBookThemeMap(existingToferet);
        }
        closeAllModals();
        switchBook(existingToferet.id, { silent: true });
        showToast(
          scenes.length > 0
            ? `הסצנות מ-"${rawTitle}" שויכו ועודכנו בספר "${existingToferet.title}" (${scenes.length} סצנות)!`
            : `"${rawTitle}" משויך לספר "${existingToferet.title}" — עברת אליו.`,
          'success'
        );
        return;
      }
    }

    const newBook = {
      id: generateBookId(title),
      title,
      createdAt: now,
      updatedAt: now,
      isBuiltin: false,
      sourceThemeMap: {},
      scenes,
      marketingItems: []
    };
    ensureBookThemeMap(newBook);

    state.library.books.push(newBook);
    closeAllModals();
    switchBook(newBook.id, { silent: true });
    showToast(`הספר "${newBook.title}" נוצר בהצלחה (${newBook.scenes.length} סצנות)!`, 'success');
  }

  function formatHebrewDate(isoStr) {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return '';
    }
  }

  function openManageBooksModal() {
    renderLibraryBooksList();
    openModal(elements.manageBooksModal);
  }

  function renderLibraryBooksList() {
    if (!elements.libraryBooksList) return;
    const books = state.library.books || [];
    const activeId = state.library.activeBookId;
    const canDelete = books.length > 1;

    elements.libraryBooksList.innerHTML = books.map(book => {
      const isActive = book.id === activeId;
      const count = Array.isArray(book.scenes) ? book.scenes.length : 0;
      const mktCount = Array.isArray(book.marketingItems) ? book.marketingItems.length : 0;
      const updated = formatHebrewDate(book.updatedAt);
      return `
        <div class="library-book-item ${isActive ? 'is-active' : ''}" data-book-id="${escapeHtml(book.id)}">
          <div class="library-book-meta">
            <div class="library-book-title-row">
              <span class="library-book-title">${escapeHtml(book.title)}</span>
              ${isActive ? '<span class="library-active-badge">פעיל כעת</span>' : ''}
            </div>
            <div class="library-book-sub">
              ${count} סצנות • ${mktCount} פעילויות שיווק${updated ? ` • עודכן לאחרונה: ${escapeHtml(updated)}` : ''}
            </div>
          </div>
          <div class="library-book-actions">
            ${!isActive ? `<button type="button" class="lib-action-btn lib-action-btn-open" data-action="open" data-book-id="${escapeHtml(book.id)}">פתח</button>` : ''}
            <button type="button" class="lib-action-btn" data-action="rename" data-book-id="${escapeHtml(book.id)}">שנה שם</button>
            <button type="button" class="lib-action-btn" data-action="update-excel" data-book-id="${escapeHtml(book.id)}">עדכן מאקסל</button>
            <button type="button" class="lib-action-btn" data-action="duplicate" data-book-id="${escapeHtml(book.id)}">שכפל</button>
            <button type="button" class="lib-action-btn lib-action-btn-danger" data-action="delete" data-book-id="${escapeHtml(book.id)}" ${!canDelete ? 'disabled title="חייב להישאר לפחות ספר אחד בספרייה"' : ''}>מחק</button>
          </div>
        </div>
      `;
    }).join('');

    elements.libraryBooksList.querySelectorAll('.lib-action-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        const bookId = btn.dataset.bookId;
        if (!bookId) return;

        if (action === 'open') {
          closeAllModals();
          switchBook(bookId);
        } else if (action === 'rename') {
          renameBook(bookId);
        } else if (action === 'update-excel') {
          state.updatingExcelBookId = bookId;
          if (elements.updateBookExcelInput) {
            elements.updateBookExcelInput.value = '';
            elements.updateBookExcelInput.click();
          }
        } else if (action === 'duplicate') {
          duplicateBook(bookId);
        } else if (action === 'delete') {
          deleteBook(bookId);
        }
      });
    });
  }

  function renameBook(bookId) {
    const book = state.library.books.find(b => b.id === bookId);
    if (!book) return;
    const newTitle = prompt('הזן שם חדש לספר:', book.title);
    if (!newTitle || !newTitle.trim()) return;
    book.title = newTitle.trim();
    book.updatedAt = new Date().toISOString();
    updateBookHeaderUI();
    notifyMarketingContextChanged();
    saveData(false);
    renderLibraryBooksList();
    showToast(`שם הספר עודכן ל-"${book.title}"`, 'success');
  }

  function duplicateBook(bookId) {
    const book = state.library.books.find(b => b.id === bookId);
    if (!book) return;
    const now = new Date().toISOString();
    const copyTitle = `${book.title} (עותק)`;
    const copyBook = {
      id: generateBookId(copyTitle),
      title: copyTitle,
      createdAt: now,
      updatedAt: now,
      isBuiltin: false,
      sourceThemeMap: { ...(book.sourceThemeMap || {}) },
      scenes: JSON.parse(JSON.stringify(book.scenes || [])),
      marketingItems: JSON.parse(JSON.stringify(book.marketingItems || []))
    };
    ensureBookThemeMap(copyBook);
    state.library.books.push(copyBook);
    saveData(false);
    renderBooksBar();
    renderLibraryBooksList();
    showToast(`הספר "${book.title}" שוכפל כ-"${copyBook.title}"`, 'success');
  }

  function deleteBook(bookId) {
    if (state.library.books.length <= 1) {
      showToast('לא ניתן למחוק את הספר האחרון בספרייה', 'warning');
      return;
    }
    const book = state.library.books.find(b => b.id === bookId);
    if (!book) return;

    if (!confirm(`האם את בטוחה שברצונך למחוק את הספר "${book.title}" (${book.scenes.length} סצנות)?`)) {
      return;
    }

    if (book.isBuiltin) {
      if (!Array.isArray(state.library.deletedBuiltinIds)) state.library.deletedBuiltinIds = [];
      if (!state.library.deletedBuiltinIds.includes(book.id)) {
        state.library.deletedBuiltinIds.push(book.id);
      }
    }

    state.library.books = state.library.books.filter(b => b.id !== bookId);

    if (state.library.activeBookId === bookId) {
      switchBook(state.library.books[0].id, { silent: true });
    } else {
      saveData(false);
      renderBooksBar();
      notifyMarketingContextChanged();
    }
    renderLibraryBooksList();
    showToast(`הספר "${book.title}" נמחק מהספרייה`, 'info');
  }

  function handleUpdateBookExcelSelected(file) {
    const bookId = state.updatingExcelBookId;
    state.updatingExcelBookId = null;
    if (!file || !bookId) return;
    const book = state.library.books.find(b => b.id === bookId);
    if (!book) return;

    if (typeof XLSX === 'undefined') {
      showToast('ספריית קריאת האקסל לא נטענה', 'warning');
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = new Uint8Array(ev.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const parsedScenes = parseWorkbookToScenes(workbook, book.scenes, book);
        if (parsedScenes.length === 0) {
          showToast('לא נמצאו סצנות תקינות בקובץ האקסל', 'warning');
          return;
        }
        if (!confirm(`הקובץ "${file.name}" מכיל ${parsedScenes.length} סצנות.\nלהחליף את הסצנות בספר "${book.title}"?`)) {
          return;
        }

        book.scenes = parsedScenes;
        book.updatedAt = new Date().toISOString();
        ensureBookThemeMap(book);

        if (state.library.activeBookId === book.id) {
          state.scenes = book.scenes;
          state.originalScenes = JSON.parse(JSON.stringify(state.scenes));
          renderApp();
        }
        saveData(false);
        renderLibraryBooksList();
        showToast(`הספר "${book.title}" עודכן בהצלחה מהאקסל (${parsedScenes.length} סצנות)!`, 'success');
      } catch (err) {
        console.error('Error updating book from Excel:', err);
        showToast('שגיאה בקריאת קובץ האקסל', 'warning');
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function applyImportedLibraryJson(parsed) {
    const normalized = normalizeLibraryObject(parsed);
    if (!normalized) {
      showToast('קובץ גיבוי הספרייה אינו תקין', 'warning');
      return false;
    }
    state.library = normalized;
    const activeBook = getActiveBook();
    state.scenes = sanitizeScenes(activeBook ? activeBook.scenes : []);
    if (activeBook) {
      activeBook.scenes = state.scenes;
      ensureBookThemeMap(activeBook);
      setBookHash(activeBook.id);
    }
    state.originalScenes = JSON.parse(JSON.stringify(state.scenes));
    updateBookHeaderUI();
    renderApp();
    notifyMarketingContextChanged();
    saveData(true);
    renderLibraryBooksList();
    showToast(`שוחזרה הספרייה המלאה בהצלחה (${state.library.books.length} ספרים)!`, 'success');
    return true;
  }

  function generateFormattedOutline() {
    return state.scenes.map((scene, idx) => {
      const parts = [
        `סצנה ${idx + 1}: [${scene.id}] ${scene.title}`,
        `----------------------------------------`
      ];

      const meta = [];
      if (scene.pov) meta.push(`סטטוס: ${scene.pov}`);
      if (scene.location) meta.push(`מיקום: ${scene.location}`);
      if (scene.time) meta.push(`זמן עלילתי: ${scene.time}`);
      if (meta.length) parts.push(meta.join(' | '));

      if (scene.summary) parts.push(`\nתקציר:\n${scene.summary}`);
      if (scene.revealedInfo) parts.push(`\nמידע שנחשף:\n${scene.revealedInfo}`);
      if (scene.source) parts.push(`\nמקור: ${scene.source}`);

      return parts.join('\n');
    }).join('\n\n========================================\n\n');
  }

  function generateCsvContent() {
    const headers = ['סדר חדש', 'מזהה סצנה', 'כותרת הסצנה', 'זמן עלילתי', 'מיקום', 'סטטוס', 'תקציר העלילה', 'מידע שנחשף', 'מקור'];
    
    const escapeCsv = (str) => {
      if (!str) return '""';
      return `"${str.toString().replace(/"/g, '""')}"`;
    };

    const rows = state.scenes.map((s, idx) => [
      idx + 1,
      escapeCsv(s.id),
      escapeCsv(s.title),
      escapeCsv(s.time),
      escapeCsv(s.location),
      escapeCsv(s.pov),
      escapeCsv(s.summary),
      escapeCsv(s.revealedInfo),
      escapeCsv(s.source)
    ].join(','));

    return [headers.join(','), ...rows].join('\r\n');
  }

  function copyToClipboard(text, successMessage) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(() => {
        showToast(successMessage, 'success');
      }).catch(() => {
        fallbackCopyTextToClipboard(text, successMessage);
      });
    } else {
      fallbackCopyTextToClipboard(text, successMessage);
    }
  }

  function fallbackCopyTextToClipboard(text, successMessage) {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.position = "fixed";
    textArea.style.left = "-999999px";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
      document.execCommand('copy');
      showToast(successMessage, 'success');
    } catch (err) {
      showToast('נכשל בהעתקה אוטומטית ללוח', 'warning');
    }
    document.body.removeChild(textArea);
  }

  function downloadFile(content, fileName, mimeType) {
    const blob = new Blob([mimeType.includes('csv') ? '\uFEFF' + content : content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`הקובץ "${fileName}" הורד בהצלחה`, 'success');
  }

  // ==========================================================================
  // Modal Utilities
  // ==========================================================================
  function openModal(modal) {
    modal.classList.add('active');
  }

  function closeAllModals() {
    document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('active'));
  }

  // ==========================================================================
  // Toast Notifications
  // ==========================================================================
  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    let icon = '';
    if (type === 'success') {
      icon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>';
    } else if (type === 'warning') {
      icon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>';
    } else {
      icon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';
    }

    toast.innerHTML = `${icon}<span>${escapeHtml(message)}</span>`;
    elements.toastContainer.appendChild(toast);

    setTimeout(() => toast.classList.add('show'), 10);
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, 3500);
  }

  function escapeHtml(text) {
    if (!text) return '';
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
    return text.toString().replace(/[&<>"']/g, m => map[m]);
  }

  // ==========================================================================
  // Event Listeners
  // ==========================================================================
  function setupEventListeners() {
    // Search
    elements.searchInput.addEventListener('input', (e) => {
      state.filters.search = e.target.value;
      renderApp();
    });

    elements.searchClearBtn.addEventListener('click', () => {
      elements.searchInput.value = '';
      state.filters.search = '';
      renderApp();
    });

    // Dropdown Filters
    if (elements.povFilterSelect) {
      elements.povFilterSelect.addEventListener('change', (e) => {
        state.filters.exactPov = e.target.value;
        renderApp();
      });
    }

    if (elements.sourceFilterSelect) {
      elements.sourceFilterSelect.addEventListener('change', (e) => {
        const val = e.target.value;
        if (val === 'all' || val === 'multiple') {
          setSourceFilter([]);
        } else {
          setSourceFilter([val]);
        }
        renderApp();
      });
    }

    elements.locationFilterSelect.addEventListener('change', (e) => {
      state.filters.location = e.target.value;
      renderApp();
    });

    elements.timeFilterSelect.addEventListener('change', (e) => {
      state.filters.time = e.target.value;
      renderApp();
    });

    elements.clearFiltersBtn.addEventListener('click', clearAllFilters);

    // View Switcher
    elements.viewGridBtn.addEventListener('click', () => {
      state.viewMode = 'grid';
      updateViewButtons();
      renderScenes();
    });

    elements.viewTimelineBtn.addEventListener('click', () => {
      state.viewMode = 'timeline';
      updateViewButtons();
      renderScenes();
    });

    elements.viewCompactBtn.addEventListener('click', () => {
      state.viewMode = 'compact';
      updateViewButtons();
      renderScenes();
    });

    function updateViewButtons() {
      elements.viewGridBtn.classList.toggle('active', state.viewMode === 'grid');
      elements.viewTimelineBtn.classList.toggle('active', state.viewMode === 'timeline');
      elements.viewCompactBtn.classList.toggle('active', state.viewMode === 'compact');
    }

    // Top action triggers
    if (elements.btnSaveChanges) {
      elements.btnSaveChanges.addEventListener('click', () => {
        saveData(true);
      });
    }

    // Backup JSON Import (smartly supports both single-book scenes array & full library backup)
    if (elements.btnImportBackup && elements.backupFileInput) {
      elements.btnImportBackup.addEventListener('click', () => {
        elements.backupFileInput.click();
      });

      elements.backupFileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
          try {
            const parsed = JSON.parse(event.target.result);
            if (Array.isArray(parsed) && parsed.length > 0) {
              const activeBook = getActiveBook();
              state.scenes = sanitizeScenes(parsed);
              state.originalScenes = JSON.parse(JSON.stringify(state.scenes));
              if (activeBook) {
                activeBook.scenes = state.scenes;
                ensureBookThemeMap(activeBook);
              }
              saveData(true);
              renderApp();
              showToast(`נטענו ושוחזרו בהצלחה ${state.scenes.length} סצנות לספר "${activeBook ? activeBook.title : ''}"!`, 'success');
            } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.books)) {
              applyImportedLibraryJson(parsed);
            } else {
              showToast('קובץ הגיבוי שנבחר אינו תקין או ריק', 'warning');
            }
          } catch (err) {
            console.error('Error parsing backup JSON:', err);
            showToast('שגיאה בקריאת קובץ הגיבוי', 'warning');
          }
          elements.backupFileInput.value = '';
        };
        reader.readAsText(file, 'utf-8');
      });
    }

    // Multi-Book Library Event Listeners
    if (elements.btnNewBook) {
      elements.btnNewBook.addEventListener('click', openNewBookModal);
    }
    if (elements.btnNewBookFromLibrary) {
      elements.btnNewBookFromLibrary.addEventListener('click', () => {
        closeAllModals();
        openNewBookModal();
      });
    }
    if (elements.btnManageBooks) {
      elements.btnManageBooks.addEventListener('click', openManageBooksModal);
    }
    if (elements.btnPickNewBookExcel && elements.newBookExcelInput) {
      elements.btnPickNewBookExcel.addEventListener('click', () => {
        elements.newBookExcelInput.click();
      });
      elements.newBookExcelInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) handleNewBookExcelSelected(file);
      });
    }
    if (elements.newBookForm) {
      elements.newBookForm.addEventListener('submit', handleNewBookFormSubmit);
    }
    if (elements.updateBookExcelInput) {
      elements.updateBookExcelInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) handleUpdateBookExcelSelected(file);
        elements.updateBookExcelInput.value = '';
      });
    }
    if (elements.btnExportLibraryJson) {
      elements.btnExportLibraryJson.addEventListener('click', () => {
        const activeBook = getActiveBook();
        if (activeBook) activeBook.scenes = state.scenes;
        const json = JSON.stringify(state.library, null, 2);
        const date = new Date().toISOString().slice(0, 10);
        downloadFile(json, `books-library-backup-${date}.json`, 'application/json;charset=utf-8;');
      });
    }
    if (elements.btnImportLibraryJson && elements.libraryBackupFileInput) {
      elements.btnImportLibraryJson.addEventListener('click', () => {
        elements.libraryBackupFileInput.click();
      });
      elements.libraryBackupFileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
          try {
            const parsed = JSON.parse(event.target.result);
            applyImportedLibraryJson(parsed);
          } catch (err) {
            console.error('Error reading library JSON:', err);
            showToast('שגיאה בקריאת קובץ גיבוי הספרייה', 'warning');
          }
          elements.libraryBackupFileInput.value = '';
        };
        reader.readAsText(file, 'utf-8');
      });
    }

    // Workspace Mode Tabs ("עריכת סצנות" / "לוח שיווק")
    if (elements.tabModeScenes) {
      elements.tabModeScenes.addEventListener('click', () => {
        setWorkspaceTab('scenes');
      });
    }
    if (elements.tabModeMarketing) {
      elements.tabModeMarketing.addEventListener('click', () => {
        setWorkspaceTab('marketing');
      });
    }

    window.addEventListener('hashchange', () => {
      const hashState = getHashState();
      if (hashState.bookId === 'all-marketing') {
        switchToAllBooksMarketing({ updateHash: false, silent: true });
        return;
      }
      if (hashState.bookId && (hashState.bookId !== state.library.activeBookId || state.isAllBooksMarketing) && state.library.books.some(b => b.id === hashState.bookId)) {
        switchBook(hashState.bookId, { updateHash: false, silent: true });
      }
      if (hashState.tab && hashState.tab !== state.activeTab) {
        setWorkspaceTab(hashState.tab, { updateHash: false });
      }
    });

    elements.btnAddScene.addEventListener('click', openAddModal);
    elements.btnExport.addEventListener('click', openExportModal);

    // Modal Close
    document.querySelectorAll('.modal-close-btn, .btn-modal-cancel').forEach(btn => {
      btn.addEventListener('click', closeAllModals);
    });

    document.querySelectorAll('.modal-overlay').forEach(overlay => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeAllModals();
      });
    });

    // Scene Form Submit & Reposition input feedback
    elements.sceneForm.addEventListener('submit', handleSceneFormSubmit);
    if (elements.inputScenePosition) {
      elements.inputScenePosition.addEventListener('input', updateRepositionFeedback);
    }
    document.querySelectorAll('.quick-status-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (elements.inputScenePov) {
          elements.inputScenePov.value = btn.dataset.status || '';
          elements.inputScenePov.focus();
        }
      });
    });
    if (elements.btnDuplicateModal) {
      elements.btnDuplicateModal.addEventListener('click', () => {
        if (!state.editingSceneId) return;
        const currentId = state.editingSceneId;
        const currentTitle = elements.inputSceneTitle.value.trim();
        const duplicateData = {
          title: currentTitle ? `${currentTitle} (עותק)` : undefined,
          pov: elements.inputScenePov.value.trim(),
          location: elements.inputSceneLocation.value.trim(),
          time: formatTimelineValue(elements.inputSceneTime.value),
          summary: elements.inputSceneSummary.value.trim(),
          revealedInfo: elements.inputSceneRevealed.value.trim(),
          source: elements.inputSceneSource.value.trim()
        };
        closeAllModals();
        duplicateScene(currentId, duplicateData);
      });
    }

    // Export Actions
    elements.btnCopyFormatted.addEventListener('click', () => {
      copyToClipboard(elements.exportPreviewText.value, 'התקציר המסודר הועתק ללוח!');
    });

    elements.btnCopyCsv.addEventListener('click', () => {
      const csv = generateCsvContent();
      copyToClipboard(csv, 'טבלת ה-CSV הועתקה ללוח!');
    });

    elements.btnDownloadCsv.addEventListener('click', () => {
      const csv = generateCsvContent();
      const date = new Date().toISOString().slice(0, 10);
      const activeBook = getActiveBook();
      const prefix = getSafeFilePrefix(activeBook ? activeBook.title : 'scenes');
      downloadFile(csv, `${prefix}-scenes-${date}.csv`, 'text/csv;charset=utf-8;');
    });

    elements.btnDownloadJson.addEventListener('click', () => {
      const json = JSON.stringify(state.scenes, null, 2);
      const date = new Date().toISOString().slice(0, 10);
      const activeBook = getActiveBook();
      const prefix = getSafeFilePrefix(activeBook ? activeBook.title : 'scenes');
      downloadFile(json, `${prefix}-backup-${date}.json`, 'application/json;charset=utf-8;');
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAllModals();
      if (e.key === 'Control' || e.key === 'Meta' || e.key === 'Shift') {
        document.body.classList.add('multi-select-mode');
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.key === 'Control' || e.key === 'Meta' || e.key === 'Shift') {
        document.body.classList.remove('multi-select-mode');
      }
    });

    window.addEventListener('blur', () => {
      document.body.classList.remove('multi-select-mode');
    });

    window.addEventListener('beforeunload', () => {
      saveData(false);
    });
  }

  // Expose clean integration bridge for marketing.js
  window.SceneEditorBridge = {
    BOOK_ID_TOFERET,
    BOOK_ID_VERONICA,
    BOOK_ID_ALL_MARKETING,
    BOOK_TITLE_TOFERET,
    MARKETING_VALID_STATUSES,
    isToferetAlias,
    normalizeBookTitleAlias,
    getLibrary: () => state.library,
    getBooks: () => state.library.books || [],
    getActiveBook: () => getActiveBook(),
    isAllBooksMarketing: () => state.isAllBooksMarketing,
    getActiveTab: () => state.activeTab,
    setWorkspaceTab: (tab, opts) => setWorkspaceTab(tab, opts),
    switchBook: (bookId, opts) => switchBook(bookId, opts),
    switchToAllBooksMarketing: (opts) => switchToAllBooksMarketing(opts),
    saveLibrary: (isManual = false) => saveData(isManual),
    refreshHeaderUI: () => updateBookHeaderUI(),
    sanitizeMarketingItems,
    normalizeMarketingStatus,
    openModal,
    closeAllModals,
    showToast,
    downloadFile,
    escapeHtml,
    getSafeFilePrefix,
    jumpToScene: (bookId, sceneId) => {
      if (!bookId || !sceneId) return;
      if (state.isAllBooksMarketing || state.library.activeBookId !== bookId) {
        switchBook(bookId, { silent: true });
      }
      setWorkspaceTab('scenes');
      setTimeout(() => {
        const card = elements.scenesContainer && elements.scenesContainer.querySelector(`.scene-card[data-id="${CSS.escape(sceneId)}"]`);
        if (card) {
          card.scrollIntoView({ behavior: 'smooth', block: 'center' });
          card.classList.add('scene-card-highlight');
          setTimeout(() => card.classList.remove('scene-card-highlight'), 2400);
        } else {
          openEditModal(sceneId);
        }
      }, 120);
    }
  };

  document.addEventListener('DOMContentLoaded', init);
})();
