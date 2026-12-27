/**
 * marketing.js
 * מערכת לוח שיווק משולבת תחת כל ספר בספרייה (ובתצוגת כל הספרים)
 * כוללת: לוח שנה חודשי עם גרירה, רשימה כרונולוגית, קנבן 4 סטטוסים,
 * סינונים מרובים, אוטומציית muze, קישור סצנות לספוילרים, הזזת תאריכים (Shift),
 * ייבוא אקסל ישיר ("גיליון1") וייצוא CSV (UTF-8 עם BOM) ו-JSON.
 */

(function () {
  'use strict';

  const ACTIVITY_TYPES = [
    'פוסט',
    'רילס',
    'סטורי',
    'קרוסלה',
    'ניוזלטר',
    'השקה',
    'הרצאה',
    'אירוע'
  ];

  const STATUSES = [
    'רעיון',
    'בכתיבה/עריכה',
    'תוזמן',
    'פורסם'
  ];

  const MUZE_PLATFORMS = {
    'רילס': 'Meta Business Suite + יוטיוב (אוטומציית muze)',
    'פוסט': 'Meta Business Suite (עמוד עסקי, פרופיל פרטי וקבוצות - אוטומציית muze)'
  };

  const HEBREW_MONTHS = [
    'ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני',
    'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'
  ];

  const HEBREW_WEEKDAYS_SHORT = ["א'", "ב'", "ג'", "ד'", "ה'", "ו'", "ש'"];
  const HEBREW_WEEKDAYS_FULL = [
    'יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי', 'שבת'
  ];

  const LOCAL_MARKETING_EXCEL_NAME = 'טבלת תזמון שיווק הספרים לאתר המעקב.xlsx';
  const REQUIRED_SHEET_NAME = 'גיליון1';

  const nowDate = new Date();

  const mktState = {
    viewMode: 'calendar', // 'calendar' | 'list' | 'kanban'
    calYear: nowDate.getFullYear(),
    calMonth: nowDate.getMonth(), // 0-11
    filters: {
      search: '',
      books: [],
      types: [],
      audiences: [],
      platforms: [],
      statuses: []
    },
    editing: null, // { bookId, itemId } or null for create
    dragPayload: null, // { bookId, itemId }
    pendingImportRows: null,
    pendingImportFileName: ''
  };

  const els = {};

  function B() {
    return window.SceneEditorBridge;
  }

  function esc(text) {
    return B() ? B().escapeHtml(text) : String(text || '');
  }

  // ==========================================================================
  // Date & Time Utilities
  // ==========================================================================
  function formatDateYMD(year, monthZeroBased, day) {
    return `${year}-${String(monthZeroBased + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function getTodayYMD() {
    const d = new Date();
    return formatDateYMD(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function isValidYMD(str) {
    return typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str.trim());
  }

  function shiftDateYMD(dateStr, daysOffset) {
    if (!isValidYMD(dateStr) || !Number.isFinite(daysOffset)) return dateStr;
    const [y, m, d] = dateStr.split('-').map(Number);
    const utcMs = Date.UTC(y, m - 1, d) + (daysOffset * 86400000);
    const shifted = new Date(utcMs);
    return formatDateYMD(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
  }

  function formatHebrewDateHeader(dateStr) {
    if (!isValidYMD(dateStr)) return 'ללא תאריך מתוזמן';
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayName = HEBREW_WEEKDAYS_FULL[dt.getUTCDay()];
    return `${dayName}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
  }

  function parseExcelDateValue(rawVal, formattedText = '') {
    if (rawVal === null || rawVal === undefined || rawVal === '') {
      if (formattedText) rawVal = formattedText;
      else return '';
    }

    if (rawVal instanceof Date && !isNaN(rawVal.getTime())) {
      return formatDateYMD(rawVal.getUTCFullYear(), rawVal.getUTCMonth(), rawVal.getUTCDate());
    }

    if (typeof rawVal === 'number' && rawVal > 20000 && rawVal < 90000) {
      const jsDate = new Date(Math.round((rawVal - 25569) * 86400 * 1000));
      if (!isNaN(jsDate.getTime())) {
        return formatDateYMD(jsDate.getUTCFullYear(), jsDate.getUTCMonth(), jsDate.getUTCDate());
      }
    }

    const str = String(rawVal).trim();
    if (!str) return '';

    // Numeric string representing Excel serial
    if (/^\d{5}(\.\d+)?$/.test(str)) {
      const serial = parseFloat(str);
      if (serial > 20000 && serial < 90000) {
        const jsDate = new Date(Math.round((serial - 25569) * 86400 * 1000));
        if (!isNaN(jsDate.getTime())) {
          return formatDateYMD(jsDate.getUTCFullYear(), jsDate.getUTCMonth(), jsDate.getUTCDate());
        }
      }
    }

    // YYYY-MM-DD or YYYY/MM/DD
    const isoMatch = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (isoMatch) {
      return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
    }

    // DD/MM/YYYY or DD.MM.YYYY or DD-MM-YYYY
    const dmyMatch = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
    if (dmyMatch) {
      let yr = dmyMatch[3];
      if (yr.length === 2) yr = (parseInt(yr, 10) >= 70 ? '19' : '20') + yr;
      return `${yr}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
    }

    return '';
  }

  function parseExcelTimeValue(rawVal, formattedText = '') {
    if (rawVal === null || rawVal === undefined || rawVal === '') {
      if (formattedText) rawVal = formattedText;
      else return '';
    }

    if (typeof rawVal === 'number' && rawVal >= 0 && rawVal < 1.5) {
      const frac = rawVal % 1;
      const totalMins = Math.round(frac * 24 * 60);
      const hh = Math.floor(totalMins / 60) % 24;
      const mm = totalMins % 60;
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }

    const str = String(rawVal).trim();
    if (!str) return '';

    // Numeric fraction as string e.g. "0.7916666"
    if (/^0?\.\d+$/.test(str)) {
      const frac = parseFloat(str);
      if (!isNaN(frac) && frac >= 0 && frac < 1) {
        const totalMins = Math.round(frac * 24 * 60);
        const hh = Math.floor(totalMins / 60) % 24;
        const mm = totalMins % 60;
        return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      }
    }

    const hmMatch = str.match(/^(\d{1,2}):(\d{2})/);
    if (hmMatch) {
      return `${hmMatch[1].padStart(2, '0')}:${hmMatch[2]}`;
    }

    return '';
  }

  // ==========================================================================
  // Styling Helpers
  // ==========================================================================
  function getActivityTypeKey(type) {
    const t = (type || '').trim();
    if (t === 'פוסט') return 'post';
    if (t === 'רילס') return 'reels';
    if (t === 'סטורי') return 'story';
    if (t === 'קרוסלה') return 'carousel';
    if (t === 'ניוזלטר') return 'newsletter';
    if (t === 'השקה') return 'launch';
    if (t === 'הרצאה') return 'lecture';
    if (t === 'אירוע') return 'event';
    return 'post';
  }

  function getStatusKey(status) {
    const s = (status || '').trim();
    if (s === 'בכתיבה/עריכה') return 'writing';
    if (s === 'תוזמן' || s === 'מוכן לפרסום') return 'ready';
    if (s === 'פורסם') return 'published';
    return 'idea';
  }

  function getBookColorIndex(bookId) {
    const books = B().getBooks();
    const idx = books.findIndex(b => b.id === bookId);
    return (idx >= 0 ? idx : 0) % 5;
  }

  function renderTextWithLinks(text) {
    if (!text) return '';
    const escaped = esc(text);
    return escaped.replace(/(https?:\/\/[^\s<]+)/g, (url) => {
      return `<a href="${url}" target="_blank" rel="noopener noreferrer" class="mkt-link-anchor" onclick="event.stopPropagation()">${url}</a>`;
    });
  }

  // ==========================================================================
  // Data Access & Filtering
  // ==========================================================================
  function getScopeRecords() {
    const books = B().getBooks();
    const isAll = B().isAllBooksMarketing();
    const activeBook = B().getActiveBook();
    const records = [];

    books.forEach((book, bookIdx) => {
      if (!isAll && activeBook && book.id !== activeBook.id) return;
      if (!Array.isArray(book.marketingItems)) book.marketingItems = [];
      book.marketingItems.forEach(item => {
        records.push({ item, book, bookIdx });
      });
    });

    return records;
  }

  function getAllLibraryRecords() {
    const books = B().getBooks();
    const records = [];
    books.forEach((book, bookIdx) => {
      if (!Array.isArray(book.marketingItems)) book.marketingItems = [];
      book.marketingItems.forEach(item => {
        records.push({ item, book, bookIdx });
      });
    });
    return records;
  }

  function findLinkedSceneInfo(book, sceneId) {
    if (!book || !sceneId || !Array.isArray(book.scenes)) return null;
    const idx = book.scenes.findIndex(s => s.id === sceneId);
    if (idx === -1) return null;
    return { scene: book.scenes[idx], seq: idx + 1 };
  }

  function getFilteredRecords() {
    const records = getScopeRecords();
    const isAll = B().isAllBooksMarketing();
    const f = mktState.filters;
    const q = f.search.trim().toLowerCase();

    return records.filter(({ item, book }) => {
      if (isAll && f.books.length > 0 && !f.books.includes(book.id)) {
        return false;
      }
      if (f.types.length > 0 && !f.types.includes(item.activityType || '')) {
        return false;
      }
      if (f.audiences.length > 0 && !f.audiences.includes(item.audience || 'ללא קהל יעד')) {
        return false;
      }
      if (f.platforms.length > 0 && !f.platforms.includes(item.platform || 'ללא פלטפורמה')) {
        return false;
      }
      if (f.statuses.length > 0 && !f.statuses.includes(item.status || 'רעיון')) {
        return false;
      }

      if (q) {
        const linked = findLinkedSceneInfo(book, item.linkedSceneId);
        const haystack = [
          item.id,
          item.bookName,
          book.title,
          item.date,
          item.time,
          item.activityType,
          item.audience,
          item.platform,
          item.status,
          item.title,
          item.content,
          item.notes,
          linked ? linked.scene.title : '',
          linked ? linked.scene.id : ''
        ].join(' ').toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }

  function sortRecordsChronologically(records) {
    return [...records].sort((a, b) => {
      const da = isValidYMD(a.item.date) ? a.item.date : '9999-99-99';
      const db = isValidYMD(b.item.date) ? b.item.date : '9999-99-99';
      if (da !== db) return da.localeCompare(db);
      const ta = a.item.time || '99:99';
      const tb = b.item.time || '99:99';
      if (ta !== tb) return ta.localeCompare(tb);
      return (a.item.id || '').localeCompare(b.item.id || '');
    });
  }

  function getConflictDatesMap(records) {
    const map = new Map(); // dateStr -> Set<bookId>
    records.forEach(({ item, book }) => {
      if (!isValidYMD(item.date)) return;
      if (!map.has(item.date)) map.set(item.date, new Set());
      map.get(item.date).add(book.id);
    });
    return map;
  }

  function generateNextActivityId() {
    let maxNum = 0;
    getAllLibraryRecords().forEach(({ item }) => {
      const m = String(item.id || '').match(/MKT-(\d+)/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    return `MKT-${String(maxNum + 1).padStart(3, '0')}`;
  }

  function matchBookByImportedName(rawName) {
    const books = B().getBooks();
    if (!books.length) return null;
    const name = String(rawName || '').trim();
    if (!name) return B().getActiveBook() || books[0];

    // 1. Canonical alias mapping: "שלוש טבעות על צלקת" -> "תופרת הגורלות"
    if (B().isToferetAlias && B().isToferetAlias(name)) {
      const toferet = books.find(b => b.id === B().BOOK_ID_TOFERET || B().isToferetAlias(b.title));
      if (toferet) return toferet;
    }

    // 2. Exact title match
    const exact = books.find(b => b.title.trim() === name);
    if (exact) return exact;

    // 3. Veronica alias match
    if (name.includes('ורוניקה')) {
      const veronica = books.find(b => b.id === B().BOOK_ID_VERONICA);
      if (veronica) return veronica;
    }

    // 4. Partial match
    const partial = books.find(b => b.title.includes(name) || name.includes(b.title));
    if (partial) return partial;

    return B().getActiveBook() || books[0];
  }

  // ==========================================================================
  // Multi-Select Filter Dropdowns
  // ==========================================================================
  function renderMultiSelectDropdown(container, { label, filterKey, options, lockedLabel = null, onSwitchAll = false }) {
    if (!container) return;
    const isOpen = container.classList.contains('open');
    const selected = mktState.filters[filterKey] || [];
    const hasSelection = selected.length > 0;

    container.classList.toggle('has-selection', hasSelection);

    if (lockedLabel !== null) {
      container.innerHTML = `
        <button type="button" class="mkt-ms-trigger" title="הספר הפעיל כרגע">
          <span>ספר: <strong>${esc(lockedLabel)}</strong></span>
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="mkt-ms-panel">
          <div class="mkt-ms-panel-header">
            <span>תצוגת ספר יחיד</span>
          </div>
          <div style="padding: 0.4rem; font-size: 0.8rem; color: var(--text-muted);">
            מציג פעילויות עבור <strong>${esc(lockedLabel)}</strong>.
          </div>
          ${onSwitchAll ? `<button type="button" class="btn btn-secondary mkt-switch-all-inline" style="width: 100%; justify-content: center; font-size: 0.8rem; padding: 0.4rem;">📅 עבור ל-"שיווק — כל הספרים"</button>` : ''}
        </div>
      `;
      bindMultiSelectPanelEvents(container, filterKey);
      const switchBtn = container.querySelector('.mkt-switch-all-inline');
      if (switchBtn) {
        switchBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          container.classList.remove('open');
          B().switchToAllBooksMarketing();
        });
      }
      if (isOpen) container.classList.add('open');
      return;
    }

    const optionsHtml = options.length === 0
      ? '<div class="mkt-ms-empty">אין ערכים זמינים</div>'
      : options.map(opt => {
          const checked = selected.includes(opt.value) ? 'checked' : '';
          return `
            <label class="mkt-ms-option">
              <input type="checkbox" value="${esc(opt.value)}" ${checked}>
              <span>${esc(opt.label)}</span>
            </label>
          `;
        }).join('');

    container.innerHTML = `
      <button type="button" class="mkt-ms-trigger">
        <span>${esc(label)}</span>
        ${hasSelection ? `<span class="mkt-ms-count-badge">${selected.length}</span>` : ''}
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      <div class="mkt-ms-panel">
        <div class="mkt-ms-panel-header">
          <span>${esc(label)} (בחירה מרובה)</span>
          ${hasSelection ? `<button type="button" class="mkt-ms-clear-btn">נקה</button>` : ''}
        </div>
        ${optionsHtml}
      </div>
    `;

    bindMultiSelectPanelEvents(container, filterKey);
    if (isOpen) container.classList.add('open');
  }

  function bindMultiSelectPanelEvents(container, filterKey) {
    const trigger = container.querySelector('.mkt-ms-trigger');
    const panel = container.querySelector('.mkt-ms-panel');
    if (trigger) {
      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        const wasOpen = container.classList.contains('open');
        closeAllFilterDropdowns();
        if (!wasOpen) container.classList.add('open');
      });
    }
    if (panel) {
      panel.addEventListener('click', (e) => e.stopPropagation());
    }
    const clearBtn = container.querySelector('.mkt-ms-clear-btn');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        mktState.filters[filterKey] = [];
        renderMarketingWorkspace();
      });
    }
    container.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      cb.addEventListener('change', () => {
        const val = cb.value;
        const arr = mktState.filters[filterKey];
        if (cb.checked) {
          if (!arr.includes(val)) arr.push(val);
        } else {
          mktState.filters[filterKey] = arr.filter(v => v !== val);
        }
        renderMarketingWorkspace();
      });
    });
  }

  function closeAllFilterDropdowns() {
    document.querySelectorAll('.mkt-ms-dropdown.open').forEach(d => d.classList.remove('open'));
  }

  function renderFilterControls() {
    const books = B().getBooks();
    const isAll = B().isAllBooksMarketing();
    const activeBook = B().getActiveBook();
    const scopeRecords = getScopeRecords();

    // 1. Book filter
    if (isAll) {
      renderMultiSelectDropdown(els.filterBook, {
        label: 'ספר',
        filterKey: 'books',
        options: books.map(b => ({ value: b.id, label: b.title }))
      });
    } else {
      renderMultiSelectDropdown(els.filterBook, {
        label: 'ספר',
        filterKey: 'books',
        options: [],
        lockedLabel: activeBook ? activeBook.title : '',
        onSwitchAll: true
      });
    }

    // 2. Activity types
    const typeSet = new Set(ACTIVITY_TYPES);
    scopeRecords.forEach(({ item }) => { if (item.activityType) typeSet.add(item.activityType); });
    renderMultiSelectDropdown(els.filterType, {
      label: 'סוג פעילות',
      filterKey: 'types',
      options: Array.from(typeSet).map(t => ({ value: t, label: t }))
    });

    // 3. Audiences
    const audSet = new Set();
    scopeRecords.forEach(({ item }) => audSet.add(item.audience || 'ללא קהל יעד'));
    renderMultiSelectDropdown(els.filterAudience, {
      label: 'קהל יעד',
      filterKey: 'audiences',
      options: Array.from(audSet).sort((a, b) => a.localeCompare(b, 'he')).map(v => ({ value: v, label: v }))
    });

    // 4. Platforms
    const platSet = new Set();
    scopeRecords.forEach(({ item }) => platSet.add(item.platform || 'ללא פלטפורמה'));
    renderMultiSelectDropdown(els.filterPlatform, {
      label: 'פלטפורמה',
      filterKey: 'platforms',
      options: Array.from(platSet).sort((a, b) => a.localeCompare(b, 'he')).map(v => ({ value: v, label: v }))
    });

    // 5. Statuses
    renderMultiSelectDropdown(els.filterStatus, {
      label: 'סטטוס ביצוע',
      filterKey: 'statuses',
      options: STATUSES.map(s => ({ value: s, label: s }))
    });
  }

  function hasActiveFilters() {
    const f = mktState.filters;
    return Boolean(
      f.search.trim() ||
      (B().isAllBooksMarketing() && f.books.length > 0) ||
      f.types.length > 0 ||
      f.audiences.length > 0 ||
      f.platforms.length > 0 ||
      f.statuses.length > 0
    );
  }

  function clearMarketingFilters() {
    mktState.filters = {
      search: '',
      books: [],
      types: [],
      audiences: [],
      platforms: [],
      statuses: []
    };
    if (els.searchInput) els.searchInput.value = '';
    renderMarketingWorkspace();
  }

  // ==========================================================================
  // Main Workspace Rendering
  // ==========================================================================
  let marketingInitialized = false;

  function renderMarketingWorkspace() {
    if (!B() || B().getActiveTab() !== 'marketing') return;
    if (!els.viewContainer) {
      cacheDom();
      if (!els.viewContainer) return;
    }

    renderFilterControls();

    const scopeRecords = getScopeRecords();
    const filteredRecords = getFilteredRecords();

    updateMarketingStatsBar(scopeRecords, filteredRecords);
    updateViewSwitcherButtons();

    if (mktState.viewMode === 'calendar') {
      renderCalendarView(filteredRecords);
    } else if (mktState.viewMode === 'list') {
      renderListView(filteredRecords);
    } else {
      renderKanbanView(filteredRecords);
    }
  }

  function updateViewSwitcherButtons() {
    if (els.viewCalendarBtn) els.viewCalendarBtn.classList.toggle('active', mktState.viewMode === 'calendar');
    if (els.viewListBtn) els.viewListBtn.classList.toggle('active', mktState.viewMode === 'list');
    if (els.viewKanbanBtn) els.viewKanbanBtn.classList.toggle('active', mktState.viewMode === 'kanban');
  }

  function updateMarketingStatsBar(scopeRecords, filteredRecords) {
    if (els.totalCount) els.totalCount.textContent = String(scopeRecords.length);

    if (els.filteredCountDisplay) {
      els.filteredCountDisplay.textContent = filteredRecords.length !== scopeRecords.length
        ? `(מציג ${filteredRecords.length} מתוך ${scopeRecords.length})`
        : '';
    }

    const active = hasActiveFilters();
    if (els.activeFilterBadge && els.activeFilterText) {
      if (active) {
        const parts = [];
        const f = mktState.filters;
        if (f.search.trim()) parts.push(`חיפוש: "${f.search.trim()}"`);
        if (B().isAllBooksMarketing() && f.books.length) parts.push(`${f.books.length} ספרים`);
        if (f.types.length) parts.push(`סוג: ${f.types.join(', ')}`);
        if (f.audiences.length) parts.push(`קהל: ${f.audiences.length}`);
        if (f.platforms.length) parts.push(`פלטפורמה: ${f.platforms.length}`);
        if (f.statuses.length) parts.push(`סטטוס: ${f.statuses.join(', ')}`);
        els.activeFilterText.textContent = `סינון פעיל: ${parts.join(' • ')}`;
        els.activeFilterBadge.style.display = 'inline-flex';
      } else {
        els.activeFilterBadge.style.display = 'none';
      }
    }

    // Conflict badge (especially for All-Books mode)
    if (els.conflictBadge) {
      const isAll = B().isAllBooksMarketing();
      const conflictMap = getConflictDatesMap(filteredRecords);
      let conflictDays = 0;
      conflictMap.forEach(bookSet => { if (bookSet.size >= 2) conflictDays++; });

      if (isAll) {
        els.conflictBadge.style.display = 'inline-flex';
        if (conflictDays > 0) {
          els.conflictBadge.className = 'mkt-conflict-pill';
          els.conflictBadge.textContent = `⚠️ ${conflictDays} ימי התנגשות בין ספרים`;
        } else {
          els.conflictBadge.className = 'mkt-ok-pill';
          els.conflictBadge.textContent = '✓ אין התנגשויות תאריכים בין ספרים';
        }
      } else {
        els.conflictBadge.style.display = 'none';
      }
    }
  }

  // ==========================================================================
  // VIEW 1: Monthly Calendar (Sun–Sat RTL Grid + Drag & Drop)
  // ==========================================================================
  function renderCalendarView(filteredRecords) {
    const year = mktState.calYear;
    const month = mktState.calMonth;
    const todayStr = getTodayYMD();
    const isAll = B().isAllBooksMarketing();

    // Group filtered items by date
    const byDate = new Map();
    const undated = [];
    const datedStrings = [];

    sortRecordsChronologically(filteredRecords).forEach(rec => {
      if (isValidYMD(rec.item.date)) {
        if (!byDate.has(rec.item.date)) byDate.set(rec.item.date, []);
        byDate.get(rec.item.date).push(rec);
        datedStrings.push(rec.item.date);
      } else {
        undated.push(rec);
      }
    });

    // Cross-book conflict map across ALL library items so single-book users can also see hints
    const allConflictMap = getConflictDatesMap(getAllLibraryRecords());
    const visibleConflictMap = getConflictDatesMap(filteredRecords);

    // Check if current month has any items; if not, offer a 1-click jump to earliest scheduled month
    const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
    const hasItemsThisMonth = datedStrings.some(d => d.startsWith(monthPrefix));
    let jumpMonthBtnHtml = '';
    if (!hasItemsThisMonth && datedStrings.length > 0) {
      const firstDate = datedStrings[0];
      const [fy, fm] = firstDate.split('-').map(Number);
      jumpMonthBtnHtml = `
        <button type="button" class="btn btn-secondary" id="btnMktJumpFirst" data-year="${fy}" data-month="${fm - 1}" style="padding: 0.35rem 0.7rem; font-size: 0.8rem;">
          <span>קפוץ לפעילות הראשונה (${HEBREW_MONTHS[fm - 1]} ${fy})</span>
        </button>
      `;
    }

    // Build calendar cells (Sunday=0 .. Saturday=6)
    const firstOfMonth = new Date(year, month, 1);
    const startWeekday = firstOfMonth.getDay(); // 0=Sun
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;

    const cellsHtml = [];
    for (let i = 0; i < totalCells; i++) {
      const cellDate = new Date(year, month, 1 - startWeekday + i);
      const cy = cellDate.getFullYear();
      const cm = cellDate.getMonth();
      const cd = cellDate.getDate();
      const dateStr = formatDateYMD(cy, cm, cd);
      const isOtherMonth = cm !== month;
      const isToday = dateStr === todayStr;
      const dayRecords = byDate.get(dateStr) || [];

      const visibleBookSet = visibleConflictMap.get(dateStr);
      const isConflict = isAll && visibleBookSet && visibleBookSet.size >= 2;
      const allBookSet = allConflictMap.get(dateStr);
      const hasOtherBookHint = !isAll && dayRecords.length > 0 && allBookSet && allBookSet.size >= 2;

      const cellClasses = [
        'mkt-cal-cell',
        isOtherMonth ? 'is-other-month' : '',
        isToday ? 'is-today' : '',
        isConflict ? 'is-conflict' : ''
      ].filter(Boolean).join(' ');

      const itemsHtml = dayRecords.map(rec => buildCalendarChipHtml(rec, isAll)).join('');

      const cellsHtmlItem = `
        <div class="${cellClasses}" data-date="${dateStr}">
          <div class="mkt-cal-cell-top">
            <div style="display:inline-flex;align-items:center;gap:0.3rem;">
              <span class="mkt-cal-day-num">${cd}</span>
              ${isToday ? '<span class="mkt-today-badge">היום</span>' : ''}
            </div>
            <div class="mkt-cal-cell-badges">
              ${isConflict ? `<span class="mkt-conflict-tag" title="קיימות פעילויות מיותר מספר אחד ביום זה">⚠️ התנגשות</span>` : ''}
              ${hasOtherBookHint ? `<span class="mkt-conflict-tag" style="background:#fef3c7;color:#92400e;border-color:#fcd34d;" title="קיימת פעילות גם בספר אחר בתאריך זה">📌 ספר נוסף</span>` : ''}
              <button type="button" class="mkt-cal-add-btn" data-add-date="${dateStr}" title="הוסף פעילות לתאריך ${dateStr}">+</button>
            </div>
          </div>
          <div class="mkt-cal-items">${itemsHtml}</div>
        </div>
      `;
      cellsHtml.push(cellsHtmlItem);
    }

    const weekdayHeadersHtml = HEBREW_WEEKDAYS_SHORT.map((name, idx) => {
      const isWeekend = idx === 5 || idx === 6;
      return `<div class="mkt-cal-weekday ${isWeekend ? 'is-weekend' : ''}">${name}</div>`;
    }).join('');

    const undatedTrayHtml = undated.length > 0 ? `
      <div class="mkt-undated-tray">
        <div class="mkt-undated-header">
          <span>📌 פעילויות ללא תאריך מתוזמן (${undated.length}) — ניתן לגרור כל כרטיס ליום בלוח השנה</span>
        </div>
        <div class="mkt-undated-list">
          ${undated.map(rec => buildCalendarChipHtml(rec, isAll)).join('')}
        </div>
      </div>
    ` : '';

    els.viewContainer.innerHTML = `
      <div class="mkt-calendar-header">
        <div class="mkt-cal-nav">
          <button type="button" class="btn btn-secondary" id="btnMktPrevMonth" style="padding: 0.38rem 0.75rem;">‹ חודש קודם</button>
          <button type="button" class="btn btn-secondary" id="btnMktToday" style="padding: 0.38rem 0.75rem;">היום</button>
          <button type="button" class="btn btn-secondary" id="btnMktNextMonth" style="padding: 0.38rem 0.75rem;">חודש הבא ›</button>
          <span class="mkt-cal-month-title">${HEBREW_MONTHS[month]} ${year}</span>
          ${jumpMonthBtnHtml}
        </div>
        <div class="mkt-cal-legend">
          <span class="mkt-legend-item"><span class="mkt-legend-dot mkt-status-dot-idea"></span>רעיון</span>
          <span class="mkt-legend-item"><span class="mkt-legend-dot mkt-status-dot-writing"></span>בכתיבה/עריכה</span>
          <span class="mkt-legend-item"><span class="mkt-legend-dot mkt-status-dot-ready"></span>תוזמן</span>
          <span class="mkt-legend-item"><span class="mkt-legend-dot mkt-status-dot-published"></span>פורסם</span>
        </div>
      </div>

      <div class="mkt-calendar-scroll">
        <div class="mkt-calendar-grid">
          ${weekdayHeadersHtml}
          ${cellsHtml.join('')}
        </div>
      </div>

      ${undatedTrayHtml}
    `;

    // Bind navigation
    const prevBtn = document.getElementById('btnMktPrevMonth');
    const nextBtn = document.getElementById('btnMktNextMonth');
    const todayBtn = document.getElementById('btnMktToday');
    const jumpBtn = document.getElementById('btnMktJumpFirst');

    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        mktState.calMonth--;
        if (mktState.calMonth < 0) { mktState.calMonth = 11; mktState.calYear--; }
        renderMarketingWorkspace();
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        mktState.calMonth++;
        if (mktState.calMonth > 11) { mktState.calMonth = 0; mktState.calYear++; }
        renderMarketingWorkspace();
      });
    }
    if (todayBtn) {
      todayBtn.addEventListener('click', () => {
        const d = new Date();
        mktState.calYear = d.getFullYear();
        mktState.calMonth = d.getMonth();
        renderMarketingWorkspace();
      });
    }
    if (jumpBtn) {
      jumpBtn.addEventListener('click', () => {
        mktState.calYear = parseInt(jumpBtn.dataset.year, 10);
        mktState.calMonth = parseInt(jumpBtn.dataset.month, 10);
        renderMarketingWorkspace();
      });
    }

    // Bind day add buttons
    els.viewContainer.querySelectorAll('.mkt-cal-add-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openActivityModal(null, { defaultDate: btn.dataset.addDate });
      });
    });

    // Bind chip click + dragstart/dragend
    els.viewContainer.querySelectorAll('.mkt-cal-chip').forEach(chip => {
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        openActivityModal({ bookId: chip.dataset.bookId, itemId: chip.dataset.itemId });
      });
      chip.addEventListener('dragstart', (e) => {
        mktState.dragPayload = { bookId: chip.dataset.bookId, itemId: chip.dataset.itemId };
        chip.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', JSON.stringify(mktState.dragPayload));
      });
      chip.addEventListener('dragend', () => {
        chip.classList.remove('dragging');
        mktState.dragPayload = null;
        els.viewContainer.querySelectorAll('.mkt-cal-cell.drag-over').forEach(c => c.classList.remove('drag-over'));
      });
    });

    // Bind day cells drop targets
    els.viewContainer.querySelectorAll('.mkt-cal-cell').forEach(cell => {
      cell.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        cell.classList.add('drag-over');
      });
      cell.addEventListener('dragleave', (e) => {
        if (!cell.contains(e.relatedTarget)) {
          cell.classList.remove('drag-over');
        }
      });
      cell.addEventListener('drop', (e) => {
        e.preventDefault();
        cell.classList.remove('drag-over');
        const targetDate = cell.dataset.date;
        let payload = mktState.dragPayload;
        if (!payload) {
          try { payload = JSON.parse(e.dataTransfer.getData('text/plain')); } catch (err) {}
        }
        if (payload && targetDate) {
          moveActivityToDate(payload.bookId, payload.itemId, targetDate);
        }
      });
    });
  }

  function buildCalendarChipHtml(rec, showBookBadge) {
    const { item, book } = rec;
    const typeKey = getActivityTypeKey(item.activityType);
    const statusText = item.status || 'רעיון';
    const statusKey = getStatusKey(statusText);
    const isPublished = statusKey === 'published';
    const colorIdx = getBookColorIndex(book.id);
    const linked = findLinkedSceneInfo(book, item.linkedSceneId);
    const titleText = item.title || item.content || item.id;

    return `
      <div class="mkt-cal-chip mkt-type-${typeKey} ${isPublished ? 'mkt-chip-published' : ''}"
           draggable="true"
           data-book-id="${esc(book.id)}"
           data-item-id="${esc(item.id)}"
           title="${esc(`${item.id} | ${item.activityType} | סטטוס: ${statusText} | ${titleText}${item.platform ? ' | ' + item.platform : ''}`)}">
        <div class="mkt-cal-chip-top">
          <span class="mkt-cal-chip-type">${esc(item.activityType || 'פעילות')}</span>
          ${item.time ? `<span class="mkt-cal-chip-time">${esc(item.time)}</span>` : ''}
        </div>
        <div class="mkt-cal-chip-title">${esc(titleText)}</div>
        <div class="mkt-cal-chip-status-row">
          <span class="mkt-cal-status-pill mkt-status-${statusKey}">
            <span class="mkt-status-dot mkt-status-dot-${statusKey}"></span>
            <span>${isPublished ? '✓ ' : ''}${esc(statusText)}</span>
          </span>
        </div>
        <div class="mkt-cal-chip-meta">
          ${showBookBadge
            ? `<span class="mkt-cal-book-dot mkt-book-pill mkt-book-color-${colorIdx}" style="padding:0 5px;font-size:0.64rem;">${esc(book.title)}</span>`
            : `<span>${esc(item.audience || '')}</span>`}
          ${linked ? `<span title="מקושר לסצנה #${linked.seq}: ${esc(linked.scene.title)}">🔗 #${linked.seq}</span>` : ''}
        </div>
      </div>
    `;
  }

  function moveActivityToDate(bookId, itemId, newDate) {
    const book = B().getBooks().find(b => b.id === bookId);
    if (!book || !Array.isArray(book.marketingItems)) return;
    const item = book.marketingItems.find(i => i.id === itemId);
    if (!item || item.date === newDate) return;

    item.date = newDate;
    B().saveLibrary(false);
    renderMarketingWorkspace();
    B().showToast(`הפעילות "${item.title || item.id}" הוזזה לתאריך ${newDate}`, 'success');
  }

  // ==========================================================================
  // VIEW 2: Chronological List / Timeline
  // ==========================================================================
  function renderListView(filteredRecords) {
    const sorted = sortRecordsChronologically(filteredRecords);
    const isAll = B().isAllBooksMarketing();

    if (sorted.length === 0) {
      els.viewContainer.innerHTML = buildEmptyMarketingStateHtml();
      bindEmptyStateButtons();
      return;
    }

    const groups = new Map();
    sorted.forEach(rec => {
      const key = isValidYMD(rec.item.date) ? rec.item.date : '__undated__';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(rec);
    });

    const conflictMap = getConflictDatesMap(filteredRecords);
    const groupsHtml = [];

    groups.forEach((recs, dateKey) => {
      const isConflict = isAll && dateKey !== '__undated__' && conflictMap.get(dateKey) && conflictMap.get(dateKey).size >= 2;
      const headerLabel = dateKey === '__undated__' ? 'ללא תאריך מתוזמן' : formatHebrewDateHeader(dateKey);

      const cardsHtml = recs.map(rec => buildListCardHtml(rec, isAll)).join('');
      groupsHtml.push(`
        <section class="mkt-date-group">
          <div class="mkt-date-group-header ${isConflict ? 'is-conflict' : ''}">
            <span>📅 ${esc(headerLabel)} (${recs.length})</span>
            ${isConflict ? `<span class="mkt-conflict-tag">⚠️ התנגשות תאריך בין ספרים</span>` : ''}
          </div>
          ${cardsHtml}
        </section>
      `);
    });

    els.viewContainer.innerHTML = `<div class="mkt-list-view">${groupsHtml.join('')}</div>`;
    bindActivityCardEvents();
  }

  function buildListCardHtml(rec, showBookBadge) {
    const { item, book } = rec;
    const typeKey = getActivityTypeKey(item.activityType);
    const statusKey = getStatusKey(item.status);
    const colorIdx = getBookColorIndex(book.id);
    const linked = findLinkedSceneInfo(book, item.linkedSceneId);

    const statusOptionsHtml = STATUSES.map(st =>
      `<option value="${esc(st)}" ${item.status === st ? 'selected' : ''}>${esc(st)}</option>`
    ).join('');

    return `
      <article class="mkt-list-card mkt-type-${typeKey}" data-book-id="${esc(book.id)}" data-item-id="${esc(item.id)}">
        <div class="mkt-list-card-top">
          <div class="mkt-list-card-badges">
            <span class="mkt-id-badge">${esc(item.id)}</span>
            ${showBookBadge ? `<span class="mkt-book-pill mkt-book-color-${colorIdx}">${esc(book.title)}</span>` : ''}
            <span class="mkt-type-pill mkt-type-badge-${typeKey}">${esc(item.activityType || 'פוסט')}</span>
            ${item.time ? `<span class="mkt-time-pill">🕒 ${esc(item.time)}</span>` : ''}
            <select class="mkt-status-select-inline mkt-status-${statusKey}" data-book-id="${esc(book.id)}" data-item-id="${esc(item.id)}" aria-label="שינוי סטטוס מהיר">
              ${statusOptionsHtml}
            </select>
          </div>
          <div class="card-actions-menu">
            <button type="button" class="card-btn mkt-dup-btn" data-book-id="${esc(book.id)}" data-item-id="${esc(item.id)}" title="שכפל פעילות">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"><rect x="9" y="9" width="13" height="13" rx="2" stroke-width="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" stroke-width="2"/></svg>
            </button>
            <button type="button" class="card-btn mkt-edit-btn" data-book-id="${esc(book.id)}" data-item-id="${esc(item.id)}" title="ערוך פעילות">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
            </button>
            <button type="button" class="card-btn delete-btn mkt-del-btn" data-book-id="${esc(book.id)}" data-item-id="${esc(item.id)}" title="מחק פעילות">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            </button>
          </div>
        </div>

        <div class="mkt-list-card-title">${esc(item.title || '(ללא כותרת)')}</div>

        <div class="mkt-list-card-details">
          <div class="mkt-detail-item"><strong>קהל יעד:</strong> ${esc(item.audience || '—')}</div>
          <div class="mkt-detail-item"><strong>פלטפורמה:</strong> ${esc(item.platform || '—')}</div>
          ${item.content ? `<div class="mkt-detail-item" style="grid-column: 1 / -1;"><strong>תוכן / דרייב:</strong> ${renderTextWithLinks(item.content)}</div>` : ''}
          ${item.notes ? `<div class="mkt-detail-item" style="grid-column: 1 / -1;"><strong>הערות:</strong> ${renderTextWithLinks(item.notes)}</div>` : ''}
        </div>

        ${linked ? `
          <div>
            <button type="button" class="mkt-spoiler-badge mkt-jump-scene-btn" data-book-id="${esc(book.id)}" data-scene-id="${esc(linked.scene.id)}" title="לחץ למעבר לסצנה המקושרת לבדיקת ספוילרים">
              <span>🔗 סצנה מקושרת (מעקב ספוילרים):</span>
              <strong>#${linked.seq} [${esc(linked.scene.id)}] ${esc(linked.scene.title)}</strong>
            </button>
          </div>
        ` : ''}
      </article>
    `;
  }

  // ==========================================================================
  // VIEW 3: Status Kanban (4 Columns + Drag & Drop)
  // ==========================================================================
  function renderKanbanView(filteredRecords) {
    const isAll = B().isAllBooksMarketing();
    const sorted = sortRecordsChronologically(filteredRecords);

    const colsHtml = STATUSES.map(status => {
      const colRecs = sorted.filter(r => (r.item.status || 'רעיון') === status);
      const statusKey = getStatusKey(status);

      const cardsHtml = colRecs.length === 0
        ? '<div class="mkt-kanban-empty">גרור פעילות לכאן או לחץ + להוספה</div>'
        : colRecs.map(rec => buildKanbanCardHtml(rec, isAll)).join('');

      return `
        <div class="mkt-kanban-col" data-status="${esc(status)}">
          <div class="mkt-kanban-col-header">
            <div class="mkt-kanban-col-title">
              <span class="mkt-status-dot mkt-status-dot-${statusKey}"></span>
              <span>${esc(status)}</span>
              <span class="mkt-kanban-col-count">${colRecs.length}</span>
            </div>
            <button type="button" class="card-btn mkt-kanban-add-btn" data-add-status="${esc(status)}" title="הוסף פעילות בסטטוס '${esc(status)}'">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2"><path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4"/></svg>
            </button>
          </div>
          <div class="mkt-kanban-col-body">
            ${cardsHtml}
          </div>
        </div>
      `;
    }).join('');

    els.viewContainer.innerHTML = `<div class="mkt-kanban-board">${colsHtml}</div>`;

    // Bind add-in-column buttons
    els.viewContainer.querySelectorAll('.mkt-kanban-add-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        openActivityModal(null, { defaultStatus: btn.dataset.addStatus });
      });
    });

    bindActivityCardEvents();

    // Drag & Drop for Kanban cards & columns
    els.viewContainer.querySelectorAll('.mkt-kanban-card').forEach(card => {
      card.addEventListener('dragstart', (e) => {
        mktState.dragPayload = { bookId: card.dataset.bookId, itemId: card.dataset.itemId };
        card.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', JSON.stringify(mktState.dragPayload));
      });
      card.addEventListener('dragend', () => {
        card.classList.remove('dragging');
        mktState.dragPayload = null;
        els.viewContainer.querySelectorAll('.mkt-kanban-col.drag-over').forEach(c => c.classList.remove('drag-over'));
      });
    });

    els.viewContainer.querySelectorAll('.mkt-kanban-col').forEach(col => {
      col.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        col.classList.add('drag-over');
      });
      col.addEventListener('dragleave', (e) => {
        if (!col.contains(e.relatedTarget)) {
          col.classList.remove('drag-over');
        }
      });
      col.addEventListener('drop', (e) => {
        e.preventDefault();
        col.classList.remove('drag-over');
        const targetStatus = col.dataset.status;
        let payload = mktState.dragPayload;
        if (!payload) {
          try { payload = JSON.parse(e.dataTransfer.getData('text/plain')); } catch (err) {}
        }
        if (payload && targetStatus) {
          updateActivityStatus(payload.bookId, payload.itemId, targetStatus);
        }
      });
    });
  }

  function buildKanbanCardHtml(rec, showBookBadge) {
    const { item, book } = rec;
    const typeKey = getActivityTypeKey(item.activityType);
    const colorIdx = getBookColorIndex(book.id);
    const linked = findLinkedSceneInfo(book, item.linkedSceneId);

    return `
      <article class="mkt-kanban-card mkt-type-${typeKey}" draggable="true" data-book-id="${esc(book.id)}" data-item-id="${esc(item.id)}">
        <div class="mkt-kanban-card-top">
          <div style="display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;">
            <span class="mkt-type-pill mkt-type-badge-${typeKey}" style="font-size:0.7rem;padding:1px 7px;">${esc(item.activityType || 'פוסט')}</span>
            <span class="mkt-id-badge" style="font-size:0.68rem;">${esc(item.id)}</span>
          </div>
          ${showBookBadge ? `<span class="mkt-book-pill mkt-book-color-${colorIdx}" style="font-size:0.68rem;padding:1px 6px;">${esc(book.title)}</span>` : ''}
        </div>

        <div class="mkt-kanban-card-title">${esc(item.title || '(ללא כותרת)')}</div>

        <div class="mkt-kanban-card-meta">
          <span>📅 ${item.date ? esc(item.date) : 'ללא תאריך'}${item.time ? ` • 🕒 ${esc(item.time)}` : ''}</span>
          ${item.audience ? `<span>👥 ${esc(item.audience)}</span>` : ''}
          ${item.platform ? `<span>📣 ${esc(item.platform)}</span>` : ''}
        </div>

        ${linked ? `
          <button type="button" class="mkt-spoiler-badge mkt-jump-scene-btn" style="font-size:0.72rem;padding:2px 6px;" data-book-id="${esc(book.id)}" data-scene-id="${esc(linked.scene.id)}" title="עבור לסצנה המקושרת">
            🔗 סצנה #${linked.seq}: ${esc(linked.scene.title)}
          </button>
        ` : ''}

        <div class="mkt-kanban-card-footer">
          <span style="font-size:0.72rem;color:var(--text-dim);">${item.content ? '📄 יש תוכן' : ''}</span>
          <div class="card-actions-menu">
            <button type="button" class="card-btn mkt-dup-btn" data-book-id="${esc(book.id)}" data-item-id="${esc(item.id)}" title="שכפל">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor"><rect x="9" y="9" width="13" height="13" rx="2" stroke-width="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" stroke-width="2"/></svg>
            </button>
            <button type="button" class="card-btn mkt-edit-btn" data-book-id="${esc(book.id)}" data-item-id="${esc(item.id)}" title="ערוך">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
            </button>
            <button type="button" class="card-btn delete-btn mkt-del-btn" data-book-id="${esc(book.id)}" data-item-id="${esc(item.id)}" title="מחק">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            </button>
          </div>
        </div>
      </article>
    `;
  }

  function buildEmptyMarketingStateHtml() {
    const filteredOut = hasActiveFilters();
    return `
      <div class="empty-state" style="display: block;">
        <svg class="empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <rect x="3" y="4" width="18" height="18" rx="2" stroke-width="1.5"/>
          <line x1="16" y1="2" x2="16" y2="6" stroke-width="1.5"/>
          <line x1="8" y1="2" x2="8" y2="6" stroke-width="1.5"/>
          <line x1="3" y1="10" x2="21" y2="10" stroke-width="1.5"/>
        </svg>
        <h3>${filteredOut ? 'לא נמצאו פעילויות שיווק תואמות לסינון' : 'אין עדיין פעילויות שיווק בתצוגה זו'}</h3>
        <p>${filteredOut ? 'נסה לשנות את הסינונים שנבחרו או לנקות את החיפוש.' : 'ניתן להוסיף פעילות חדשה או לייבא ישירות מקובץ האקסל של תזמון השיווק.'}</p>
        <div style="display:flex;gap:0.65rem;justify-content:center;flex-wrap:wrap;margin-top:0.75rem;">
          ${filteredOut
            ? `<button type="button" class="btn btn-secondary" id="btnMktEmptyClear">נקה סינונים</button>`
            : `
              <button type="button" class="btn btn-primary" id="btnMktEmptyAdd">+ פעילות חדשה</button>
              <button type="button" class="btn btn-secondary" id="btnMktEmptyImport">ייבוא מאקסל</button>
            `}
        </div>
      </div>
    `;
  }

  function bindEmptyStateButtons() {
    const clearBtn = document.getElementById('btnMktEmptyClear');
    const addBtn = document.getElementById('btnMktEmptyAdd');
    const impBtn = document.getElementById('btnMktEmptyImport');
    if (clearBtn) clearBtn.addEventListener('click', clearMarketingFilters);
    if (addBtn) addBtn.addEventListener('click', () => openActivityModal(null));
    if (impBtn) impBtn.addEventListener('click', openImportModal);
  }

  function bindActivityCardEvents() {
    els.viewContainer.querySelectorAll('.mkt-edit-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openActivityModal({ bookId: btn.dataset.bookId, itemId: btn.dataset.itemId });
      });
    });

    els.viewContainer.querySelectorAll('.mkt-dup-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        duplicateActivity(btn.dataset.bookId, btn.dataset.itemId);
      });
    });

    els.viewContainer.querySelectorAll('.mkt-del-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteActivity(btn.dataset.bookId, btn.dataset.itemId);
      });
    });

    els.viewContainer.querySelectorAll('.mkt-status-select-inline').forEach(sel => {
      sel.addEventListener('change', (e) => {
        e.stopPropagation();
        updateActivityStatus(sel.dataset.bookId, sel.dataset.itemId, sel.value);
      });
    });

    els.viewContainer.querySelectorAll('.mkt-jump-scene-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        B().jumpToScene(btn.dataset.bookId, btn.dataset.sceneId);
      });
    });
  }

  function updateActivityStatus(bookId, itemId, newStatus) {
    const book = B().getBooks().find(b => b.id === bookId);
    if (!book || !Array.isArray(book.marketingItems)) return;
    const item = book.marketingItems.find(i => i.id === itemId);
    if (!item || item.status === newStatus) return;

    item.status = B().normalizeMarketingStatus(newStatus);
    B().saveLibrary(false);
    renderMarketingWorkspace();
    B().showToast(`סטטוס "${item.title || item.id}" עודכן ל-"${item.status}"`, 'success');
  }

  // ==========================================================================
  // MODAL: Create / Edit / Duplicate / Delete Activity (+ muze Automation)
  // ==========================================================================
  function populateBookSelect(selectedBookId) {
    const books = B().getBooks();
    els.inputBook.innerHTML = books.map(b =>
      `<option value="${esc(b.id)}" ${b.id === selectedBookId ? 'selected' : ''}>${esc(b.title)}</option>`
    ).join('');
  }

  function populateLinkedSceneSelect(bookId, selectedSceneId = '') {
    const book = B().getBooks().find(b => b.id === bookId);
    const scenes = (book && Array.isArray(book.scenes)) ? book.scenes : [];
    const options = ['<option value="">ללא קישור לסצנה</option>'];
    scenes.forEach((sc, idx) => {
      const label = `#${idx + 1} [${sc.id}] ${sc.title}${sc.pov ? ` (${sc.pov})` : ''}`;
      options.push(`<option value="${esc(sc.id)}" ${sc.id === selectedSceneId ? 'selected' : ''}>${esc(label)}</option>`);
    });
    els.inputLinkedScene.innerHTML = options.join('');
    updateLinkedScenePreview();
  }

  function updateLinkedScenePreview() {
    const bookId = els.inputBook.value;
    const sceneId = els.inputLinkedScene.value;
    const book = B().getBooks().find(b => b.id === bookId);
    const linked = findLinkedSceneInfo(book, sceneId);

    if (!linked) {
      els.linkedScenePreview.style.display = 'none';
      els.linkedScenePreview.innerHTML = '';
      return;
    }

    const sc = linked.scene;
    const parts = [`<strong>סצנה #${linked.seq} — ${esc(sc.title)}</strong>`];
    if (sc.revealedInfo) parts.push(`<div><strong>מידע שנחשף (ספוילרים לבדיקה):</strong> ${esc(sc.revealedInfo)}</div>`);
    if (sc.summary) parts.push(`<div><strong>תקציר:</strong> ${esc(sc.summary)}</div>`);
    els.linkedScenePreview.innerHTML = parts.join('');
    els.linkedScenePreview.style.display = 'block';
  }

  function applyMuzeAutomation(activityType) {
    const muzeVal = MUZE_PLATFORMS[activityType];
    if (muzeVal) {
      els.inputPlatform.value = muzeVal;
      if (els.muzeNotice) els.muzeNotice.style.display = 'inline-flex';
    } else {
      if (els.muzeNotice) els.muzeNotice.style.display = 'none';
    }
  }

  function openActivityModal(target = null, defaults = {}) {
    const books = B().getBooks();
    if (!books.length) return;

    const activeBook = B().getActiveBook() || books[0];

    if (target && target.bookId && target.itemId) {
      const book = books.find(b => b.id === target.bookId);
      const item = book && Array.isArray(book.marketingItems)
        ? book.marketingItems.find(i => i.id === target.itemId)
        : null;
      if (!book || !item) return;

      mktState.editing = { bookId: book.id, itemId: item.id };
      els.modalTitle.textContent = `עריכת פעילות שיווק (${item.id})`;
      els.btnDeleteModal.style.display = 'inline-flex';
      els.btnDuplicateModal.style.display = 'inline-flex';

      populateBookSelect(book.id);
      els.inputId.value = item.id || '';
      els.inputStatus.value = B().normalizeMarketingStatus(item.status);
      els.inputDate.value = item.date || '';
      els.inputTime.value = item.time || '';
      els.inputType.value = ACTIVITY_TYPES.includes(item.activityType) ? item.activityType : 'פוסט';
      els.inputAudience.value = item.audience || '';
      els.inputPlatform.value = item.platform || '';
      els.inputTitle.value = item.title || '';
      els.inputContent.value = item.content || '';
      els.inputNotes.value = item.notes || '';
      if (els.muzeNotice) els.muzeNotice.style.display = 'none';

      populateLinkedSceneSelect(book.id, item.linkedSceneId || '');
    } else {
      mktState.editing = null;
      els.modalTitle.textContent = 'פעילות שיווק חדשה';
      els.btnDeleteModal.style.display = 'none';
      els.btnDuplicateModal.style.display = 'none';

      const defaultBookId = activeBook.id;
      populateBookSelect(defaultBookId);
      els.inputId.value = generateNextActivityId();
      els.inputStatus.value = defaults.defaultStatus || 'רעיון';
      els.inputDate.value = defaults.defaultDate || getTodayYMD();
      els.inputTime.value = defaults.defaultTime || '19:00';
      els.inputType.value = defaults.defaultType || 'פוסט';
      els.inputAudience.value = '';
      els.inputPlatform.value = '';
      els.inputTitle.value = '';
      els.inputContent.value = '';
      els.inputNotes.value = '';

      // Trigger muze automation on create
      applyMuzeAutomation(els.inputType.value);
      populateLinkedSceneSelect(defaultBookId, '');
    }

    B().openModal(els.activityModal);
    setTimeout(() => els.inputTitle && els.inputTitle.focus(), 60);
  }

  function handleActivityFormSubmit(e) {
    e.preventDefault();
    const books = B().getBooks();
    const targetBookId = els.inputBook.value;
    const targetBook = books.find(b => b.id === targetBookId);
    if (!targetBook) return;
    if (!Array.isArray(targetBook.marketingItems)) targetBook.marketingItems = [];

    const rawId = els.inputId.value.trim() || generateNextActivityId();
    const title = els.inputTitle.value.trim();
    if (!title) {
      B().showToast('יש להזין כותרת קצרה לפעילות', 'warning');
      return;
    }

    const newRecord = {
      id: rawId,
      bookName: targetBook.title,
      date: els.inputDate.value.trim(),
      time: els.inputTime.value.trim(),
      activityType: els.inputType.value.trim() || 'פוסט',
      audience: els.inputAudience.value.trim(),
      platform: els.inputPlatform.value.trim(),
      status: B().normalizeMarketingStatus(els.inputStatus.value),
      title,
      content: els.inputContent.value.trim(),
      notes: els.inputNotes.value.trim(),
      linkedSceneId: els.inputLinkedScene.value.trim()
    };

    if (mktState.editing) {
      const { bookId: origBookId, itemId: origItemId } = mktState.editing;
      const origBook = books.find(b => b.id === origBookId);
      if (origBook && Array.isArray(origBook.marketingItems)) {
        if (origBook.id === targetBook.id) {
          const idx = origBook.marketingItems.findIndex(i => i.id === origItemId);
          // Avoid ID clash with another item in the same book
          if (newRecord.id !== origItemId && origBook.marketingItems.some(i => i.id === newRecord.id)) {
            B().showToast(`המזהה "${newRecord.id}" כבר קיים בספר זה. בחר מזהה אחר.`, 'warning');
            return;
          }
          if (idx !== -1) origBook.marketingItems[idx] = newRecord;
          else origBook.marketingItems.push(newRecord);
        } else {
          // Moved to a different book
          origBook.marketingItems = origBook.marketingItems.filter(i => i.id !== origItemId);
          if (targetBook.marketingItems.some(i => i.id === newRecord.id)) {
            newRecord.id = generateNextActivityId();
          }
          targetBook.marketingItems.push(newRecord);
        }
      }
      B().showToast(`הפעילות "${newRecord.title}" עודכנה בהצלחה`, 'success');
    } else {
      if (targetBook.marketingItems.some(i => i.id === newRecord.id)) {
        newRecord.id = generateNextActivityId();
      }
      targetBook.marketingItems.push(newRecord);
      B().showToast(`נוספה פעילות שיווק חדשה: "${newRecord.title}"`, 'success');
    }

    B().closeAllModals();
    B().saveLibrary(false);
    B().refreshHeaderUI();
    renderMarketingWorkspace();
  }

  function duplicateActivity(bookId, itemId) {
    const book = B().getBooks().find(b => b.id === bookId);
    if (!book || !Array.isArray(book.marketingItems)) return;
    const orig = book.marketingItems.find(i => i.id === itemId);
    if (!orig) return;

    const copy = {
      ...JSON.parse(JSON.stringify(orig)),
      id: generateNextActivityId(),
      title: orig.title ? `${orig.title} (עותק)` : 'פעילות משוכפלת'
    };

    const idx = book.marketingItems.indexOf(orig);
    book.marketingItems.splice(idx + 1, 0, copy);
    B().saveLibrary(false);
    B().refreshHeaderUI();
    renderMarketingWorkspace();
    B().showToast(`הפעילות שוכפלה כמזהה ${copy.id}`, 'success');
  }

  function deleteActivity(bookId, itemId) {
    const book = B().getBooks().find(b => b.id === bookId);
    if (!book || !Array.isArray(book.marketingItems)) return;
    const item = book.marketingItems.find(i => i.id === itemId);
    if (!item) return;

    if (!confirm(`למחוק את פעילות השיווק "${item.title || item.id}" (${item.id})?`)) {
      return;
    }

    book.marketingItems = book.marketingItems.filter(i => i.id !== itemId);
    B().closeAllModals();
    B().saveLibrary(false);
    B().refreshHeaderUI();
    renderMarketingWorkspace();
    B().showToast(`הפעילות "${item.title || item.id}" נמחקה`, 'info');
  }

  // ==========================================================================
  // MODAL: Date Shift Tool
  // ==========================================================================
  function openShiftModal() {
    const books = B().getBooks();
    const isAll = B().isAllBooksMarketing();
    const activeBook = B().getActiveBook();

    els.shiftBooksList.innerHTML = books.map(b => {
      const checked = (isAll || (activeBook && b.id === activeBook.id)) ? 'checked' : '';
      const count = Array.isArray(b.marketingItems) ? b.marketingItems.length : 0;
      return `
        <label class="mkt-shift-book-check">
          <input type="checkbox" value="${esc(b.id)}" ${checked}>
          <span>${esc(b.title)} (${count})</span>
        </label>
      `;
    }).join('');

    els.shiftBooksList.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      cb.addEventListener('change', updateShiftPreview);
    });

    els.shiftFromDate.value = '';
    els.shiftToDate.value = '';
    els.shiftDays.value = '7';

    updateShiftPreview();
    B().openModal(els.shiftModal);
  }

  function getShiftMatchingItems() {
    const selectedBookIds = Array.from(els.shiftBooksList.querySelectorAll('input[type="checkbox"]:checked'))
      .map(cb => cb.value);
    const fromDate = els.shiftFromDate.value.trim();
    const toDate = els.shiftToDate.value.trim();
    const matches = [];

    B().getBooks().forEach(book => {
      if (!selectedBookIds.includes(book.id)) return;
      (book.marketingItems || []).forEach(item => {
        if (!isValidYMD(item.date)) return;
        if (fromDate && item.date < fromDate) return;
        if (toDate && item.date > toDate) return;
        matches.push({ book, item });
      });
    });

    return matches;
  }

  function updateShiftPreview() {
    const days = parseInt(els.shiftDays.value, 10);
    const matches = getShiftMatchingItems();

    if (!Number.isFinite(days) || days === 0) {
      els.shiftPreview.innerHTML = 'הזן מספר ימים שונה מאפס (חיובי להזזה קדימה, שלילי להזזה אחורה).';
      els.btnApplyShift.disabled = true;
      return;
    }

    if (matches.length === 0) {
      els.shiftPreview.innerHTML = 'לא נמצאו פעילויות מתוזמנות התואמות לספרים ולטווח התאריכים שנבחרו.';
      els.btnApplyShift.disabled = true;
      return;
    }

    const sorted = [...matches].sort((a, b) => a.item.date.localeCompare(b.item.date));
    const sample = sorted[0].item;
    const shiftedSample = shiftDateYMD(sample.date, days);
    const directionText = days > 0 ? `קדימה ב-${days} ימים` : `אחורה ב-${Math.abs(days)} ימים`;

    els.shiftPreview.innerHTML = `
      ייושם שינוי על <strong>${matches.length}</strong> פעילויות (${directionText}).<br>
      דוגמה: <strong>${esc(sample.title || sample.id)}</strong> — מתאריך <code>${sample.date}</code> לתאריך <code>${shiftedSample}</code>.
    `;
    els.btnApplyShift.disabled = false;
  }

  function handleShiftFormSubmit(e) {
    e.preventDefault();
    const days = parseInt(els.shiftDays.value, 10);
    const matches = getShiftMatchingItems();
    if (!Number.isFinite(days) || days === 0 || matches.length === 0) return;

    matches.forEach(({ item }) => {
      item.date = shiftDateYMD(item.date, days);
    });

    B().closeAllModals();
    B().saveLibrary(false);
    renderMarketingWorkspace();
    B().showToast(`הוזזו בהצלחה ${matches.length} פעילויות ב-${days > 0 ? '+' : ''}${days} ימים!`, 'success');
  }

  // ==========================================================================
  // MODAL: Direct Excel Import ("גיליון1" only + computed formula values)
  // ==========================================================================
  function openImportModal() {
    mktState.pendingImportRows = null;
    mktState.pendingImportFileName = '';
    els.excelDropzone.classList.remove('has-file');
    els.excelImportStatus.innerHTML = `נקראת לשונית <strong>"${REQUIRED_SHEET_NAME}"</strong> בלבד, כולל ערכי נוסחאות מחושבים (תאריכים, שעות ופלטפורמות).`;
    els.importPreviewBox.style.display = 'none';
    els.importPreviewBox.innerHTML = '';
    els.btnConfirmImport.disabled = true;
    if (els.excelFileInput) els.excelFileInput.value = '';
    B().openModal(els.importModal);
  }

  async function tryLoadLocalMarketingExcel() {
    if (typeof XLSX === 'undefined') {
      B().showToast('ספריית SheetJS (XLSX) לא נטענה. בדוק חיבור אינטרנט.', 'warning');
      return;
    }

    els.excelImportStatus.textContent = `טוען את "${LOCAL_MARKETING_EXCEL_NAME}" מתיקיית הפרויקט...`;

    const candidateUrls = [
      '/api/marketing-excel',
      LOCAL_MARKETING_EXCEL_NAME,
      encodeURIComponent(LOCAL_MARKETING_EXCEL_NAME)
    ];

    if (window.location.protocol.startsWith('http') && !window.location.hostname.includes('localhost') && window.location.hostname !== '127.0.0.1') {
      candidateUrls.push('http://localhost:8765/api/marketing-excel');
    }

    for (const url of candidateUrls) {
      try {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 3000);
        const resp = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { signal: controller.signal });
        clearTimeout(tid);

        if (resp.ok) {
          const buf = await resp.arrayBuffer();
          if (buf && buf.byteLength > 100) {
            const ok = parseMarketingWorkbookBuffer(buf, LOCAL_MARKETING_EXCEL_NAME);
            if (ok) return;
          }
        }
      } catch (err) {
        // try next URL
      }
    }

    els.excelImportStatus.innerHTML = `לא ניתן לטעון אוטומטית (ייתכן שהעמוד פתוח דרך <code>file://</code> ללא שרת מקומי). בחר את הקובץ <strong>"${LOCAL_MARKETING_EXCEL_NAME}"</strong> מהמחשב:`;
    B().showToast('בחר את קובץ האקסל מהמחשב שלך', 'info');
    if (els.excelFileInput) els.excelFileInput.click();
  }

  function handlePickedExcelFile(file) {
    if (!file) return;
    if (typeof XLSX === 'undefined') {
      B().showToast('ספריית SheetJS (XLSX) לא נטענה.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      parseMarketingWorkbookBuffer(ev.target.result, file.name);
    };
    reader.readAsArrayBuffer(file);
  }

  function getWorksheetCellRawAndFormatted(ws, r, c) {
    const addr = XLSX.utils.encode_cell({ r, c });
    const cell = ws[addr];
    if (!cell) return { raw: '', formatted: '' };
    // SheetJS stores cached formula values in cell.v and formatted text in cell.w
    const raw = (cell.v !== undefined && cell.v !== null) ? cell.v : '';
    const formatted = (cell.w !== undefined && cell.w !== null) ? String(cell.w).trim() : '';
    return { raw, formatted };
  }

  function parseMarketingWorkbookBuffer(arrayBuffer, fileName) {
    try {
      const data = new Uint8Array(arrayBuffer);
      const workbook = XLSX.read(data, { type: 'array', cellFormula: true, cellNF: true, cellDates: false });

      // Strictly read ONLY sheet named "גיליון1"
      if (!workbook.Sheets || !workbook.Sheets[REQUIRED_SHEET_NAME]) {
        els.excelDropzone.classList.remove('has-file');
        els.excelImportStatus.textContent = `שגיאה: הקובץ אינו מכיל לשונית בשם "${REQUIRED_SHEET_NAME}".`;
        B().showToast(`הלשונית "${REQUIRED_SHEET_NAME}" לא נמצאה בקובץ`, 'warning');
        return false;
      }

      const ws = workbook.Sheets[REQUIRED_SHEET_NAME];
      if (!ws['!ref']) {
        els.excelImportStatus.textContent = `הלשונית "${REQUIRED_SHEET_NAME}" ריקה.`;
        return false;
      }

      const range = XLSX.utils.decode_range(ws['!ref']);

      // Read header row (row 0 of range)
      const headerMap = {};
      for (let c = range.s.c; c <= range.e.c; c++) {
        const { raw, formatted } = getWorksheetCellRawAndFormatted(ws, range.s.r, c);
        const h = String(raw || formatted || '').trim().toLowerCase();
        if (!h) continue;
        if (h.includes('מזהה') || h === 'id' || h.includes('(id)')) headerMap.id = c;
        else if (h.includes('שם הספר') || h.includes('ספר')) headerMap.bookName = c;
        else if (h.includes('תאריך')) headerMap.date = c;
        else if (h.includes('שעה')) headerMap.time = c;
        else if (h.includes('סוג פעילות') || h.includes('סוג')) headerMap.activityType = c;
        else if (h.includes('קהל יעד') || h.includes('קהל')) headerMap.audience = c;
        else if (h.includes('פלטפורמה')) headerMap.platform = c;
        else if (h.includes('סטטוס')) headerMap.status = c;
        else if (h.includes('כותרת')) headerMap.title = c;
        else if (h.includes('תוכן') || h.includes('דרייב') || h.includes('קישור')) headerMap.content = c;
        else if (h.includes('הערות')) headerMap.notes = c;
      }

      // Fallback to standard 11-column order A..K if headers matched partially
      const col = {
        id: headerMap.id !== undefined ? headerMap.id : 0,
        bookName: headerMap.bookName !== undefined ? headerMap.bookName : 1,
        date: headerMap.date !== undefined ? headerMap.date : 2,
        time: headerMap.time !== undefined ? headerMap.time : 3,
        activityType: headerMap.activityType !== undefined ? headerMap.activityType : 4,
        audience: headerMap.audience !== undefined ? headerMap.audience : 5,
        platform: headerMap.platform !== undefined ? headerMap.platform : 6,
        status: headerMap.status !== undefined ? headerMap.status : 7,
        title: headerMap.title !== undefined ? headerMap.title : 8,
        content: headerMap.content !== undefined ? headerMap.content : 9,
        notes: headerMap.notes !== undefined ? headerMap.notes : 10
      };

      const parsedRows = [];

      for (let r = range.s.r + 1; r <= range.e.r; r++) {
        const readStr = (cIdx) => {
          const { raw, formatted } = getWorksheetCellRawAndFormatted(ws, r, cIdx);
          const v = (raw !== '' && raw !== null && raw !== undefined) ? String(raw).trim() : formatted;
          return v || '';
        };

        const id = readStr(col.id);
        const bookName = readStr(col.bookName);
        const dateCell = getWorksheetCellRawAndFormatted(ws, r, col.date);
        const timeCell = getWorksheetCellRawAndFormatted(ws, r, col.time);
        const date = parseExcelDateValue(dateCell.raw, dateCell.formatted);
        const time = parseExcelTimeValue(timeCell.raw, timeCell.formatted);
        const activityType = readStr(col.activityType);
        const audience = readStr(col.audience);
        const platform = readStr(col.platform);
        const status = B().normalizeMarketingStatus(readStr(col.status));
        const title = readStr(col.title);
        const content = readStr(col.content);
        const notes = readStr(col.notes);

        // Skip empty template rows (e.g. rows 15-100 with empty VLOOKUP formulas)
        if (!id && !title && !content && !date && !notes && !bookName) continue;

        const targetBook = matchBookByImportedName(bookName);
        const canonicalBookTitle = targetBook
          ? targetBook.title
          : (B().normalizeBookTitleAlias ? B().normalizeBookTitleAlias(bookName) : bookName);
        const wasAliased = Boolean(bookName && canonicalBookTitle && bookName !== canonicalBookTitle);

        parsedRows.push({
          targetBookId: targetBook ? targetBook.id : null,
          targetBookTitle: canonicalBookTitle,
          sourceBookName: bookName,
          wasAliased,
          item: {
            id: id || `MKT-${String(parsedRows.length + 1).padStart(3, '0')}`,
            bookName: canonicalBookTitle,
            date,
            time,
            activityType: activityType || 'פוסט',
            audience,
            platform,
            status,
            title: title || content.slice(0, 50) || `פעילות ${parsedRows.length + 1}`,
            content,
            notes,
            linkedSceneId: ''
          }
        });
      }

      if (parsedRows.length === 0) {
        els.excelDropzone.classList.remove('has-file');
        els.excelImportStatus.textContent = `לא נמצאו שורות פעילות תקינות בלשונית "${REQUIRED_SHEET_NAME}".`;
        els.importPreviewBox.style.display = 'none';
        els.btnConfirmImport.disabled = true;
        return false;
      }

      mktState.pendingImportRows = parsedRows;
      mktState.pendingImportFileName = fileName;

      // Build breakdown by book (noting alias mappings like "שלוש טבעות על צלקת" -> "תופרת הגורלות")
      const countsByBook = new Map();
      const aliasSourcesByBook = new Map();
      const dates = [];
      parsedRows.forEach(row => {
        const key = row.targetBookTitle || 'ספר פעיל';
        countsByBook.set(key, (countsByBook.get(key) || 0) + 1);
        if (row.wasAliased && row.sourceBookName) {
          if (!aliasSourcesByBook.has(key)) aliasSourcesByBook.set(key, new Set());
          aliasSourcesByBook.get(key).add(row.sourceBookName);
        }
        if (isValidYMD(row.item.date)) dates.push(row.item.date);
      });
      dates.sort();

      const breakdownHtml = Array.from(countsByBook.entries())
        .map(([title, cnt]) => {
          const aliases = aliasSourcesByBook.has(title)
            ? ` <span style="color:var(--text-muted);font-size:0.82em;">(שויך אוטומטית מ-"${esc(Array.from(aliasSourcesByBook.get(title)).join('", "'))}")</span>`
            : '';
          return `• <strong>${esc(title)}</strong>${aliases}: ${cnt} פעילויות`;
        })
        .join('<br>');

      els.excelDropzone.classList.add('has-file');
      els.excelImportStatus.innerHTML = `✓ הקובץ <strong>"${esc(fileName)}"</strong> נקרא בהצלחה (לשונית "${REQUIRED_SHEET_NAME}")`;
      els.importPreviewBox.innerHTML = `
        <strong>נמצאו ${parsedRows.length} פעילויות שיווק מוכנות לייבוא:</strong><br>
        ${breakdownHtml}
        ${dates.length ? `<br>טווח תאריכים: <code>${dates[0]}</code> עד <code>${dates[dates.length - 1]}</code>` : ''}
      `;
      els.importPreviewBox.style.display = 'block';
      els.btnConfirmImport.disabled = false;
      return true;
    } catch (err) {
      console.error('Error parsing marketing Excel:', err);
      els.excelDropzone.classList.remove('has-file');
      els.excelImportStatus.textContent = 'שגיאה בקריאת קובץ האקסל. ודא שהקובץ תקין.';
      B().showToast('שגיאה בקריאת קובץ האקסל', 'warning');
      return false;
    }
  }

  function confirmExcelImport() {
    const rows = mktState.pendingImportRows;
    if (!Array.isArray(rows) || rows.length === 0) return;

    const modeRadio = document.querySelector('input[name="mktImportMode"]:checked');
    const mode = modeRadio ? modeRadio.value : 'merge';

    const books = B().getBooks();
    const groupedByBookId = new Map();
    rows.forEach(r => {
      const bId = r.targetBookId || (B().getActiveBook() ? B().getActiveBook().id : books[0].id);
      if (!groupedByBookId.has(bId)) groupedByBookId.set(bId, []);
      groupedByBookId.get(bId).push(r.item);
    });

    let added = 0;
    let updated = 0;
    let earliestDate = null;

    groupedByBookId.forEach((itemsToImport, bookId) => {
      const book = books.find(b => b.id === bookId);
      if (!book) return;
      if (!Array.isArray(book.marketingItems)) book.marketingItems = [];

      itemsToImport.forEach(it => {
        if (isValidYMD(it.date) && (!earliestDate || it.date < earliestDate)) {
          earliestDate = it.date;
        }
      });

      if (mode === 'replace') {
        book.marketingItems = B().sanitizeMarketingItems(itemsToImport, book.title);
        added += book.marketingItems.length;
      } else {
        // Merge by ID (update existing matching ID, append new ones)
        itemsToImport.forEach(newItem => {
          const existingIdx = book.marketingItems.findIndex(x => x.id === newItem.id);
          if (existingIdx !== -1) {
            // Preserve existing linkedSceneId if Excel didn't have one
            const preservedLink = book.marketingItems[existingIdx].linkedSceneId || '';
            book.marketingItems[existingIdx] = { ...newItem, linkedSceneId: preservedLink };
            updated++;
          } else {
            book.marketingItems.push(newItem);
            added++;
          }
        });
        book.marketingItems = B().sanitizeMarketingItems(book.marketingItems, book.title);
      }
    });

    // Navigate calendar to earliest imported date so user sees imported data immediately
    if (earliestDate) {
      const [y, m] = earliestDate.split('-').map(Number);
      mktState.calYear = y;
      mktState.calMonth = m - 1;
    }

    mktState.pendingImportRows = null;
    B().closeAllModals();
    B().saveLibrary(false);
    B().refreshHeaderUI();
    renderMarketingWorkspace();

    if (mode === 'replace') {
      B().showToast(`הייבוא הושלם בהחלפה (${added} פעילויות נטענו מ-"${REQUIRED_SHEET_NAME}")!`, 'success');
    } else {
      B().showToast(`הייבוא הושלם במיזוג (${added} נוספו, ${updated} עודכנו)!`, 'success');
    }
  }

  // ==========================================================================
  // MODAL: Export CSV (UTF-8 with BOM) & JSON
  // ==========================================================================
  function getExportRecords(scope) {
    if (scope === 'all') return sortRecordsChronologically(getAllLibraryRecords());
    if (scope === 'current') return sortRecordsChronologically(getScopeRecords());
    return sortRecordsChronologically(getFilteredRecords());
  }

  function openMarketingExportModal() {
    updateExportCountInfo();
    B().openModal(els.exportModal);
  }

  function updateExportCountInfo() {
    const scope = els.exportScopeSelect.value;
    const recs = getExportRecords(scope);
    els.exportCountInfo.innerHTML = `ייוצאו <strong>${recs.length}</strong> פעילויות שיווק (כולל כל 11 העמודות + קישור לסצנה).`;
  }

  function generateMarketingCsv(records) {
    const headers = [
      'מזהה פעילות (ID)',
      'שם הספר',
      'תאריך',
      'שעה',
      'סוג פעילות',
      'קהל יעד',
      'פלטפורמה',
      'סטטוס ביצוע',
      'כותרת קצרה',
      'תוכן / קישור לדרייב',
      'הערות',
      'מזהה סצנה מקושרת'
    ];

    const escapeCsv = (val) => {
      if (val === null || val === undefined) return '""';
      return `"${String(val).replace(/"/g, '""')}"`;
    };

    const rows = records.map(({ item, book }) => [
      escapeCsv(item.id),
      escapeCsv(item.bookName || book.title),
      escapeCsv(item.date),
      escapeCsv(item.time),
      escapeCsv(item.activityType),
      escapeCsv(item.audience),
      escapeCsv(item.platform),
      escapeCsv(item.status),
      escapeCsv(item.title),
      escapeCsv(item.content),
      escapeCsv(item.notes),
      escapeCsv(item.linkedSceneId)
    ].join(','));

    return [headers.join(','), ...rows].join('\r\n');
  }

  function handleExportCsv() {
    const scope = els.exportScopeSelect.value;
    const recs = getExportRecords(scope);
    const csv = generateMarketingCsv(recs);
    const date = getTodayYMD();
    const prefix = B().isAllBooksMarketing() || scope === 'all'
      ? 'all-books'
      : B().getSafeFilePrefix(B().getActiveBook() ? B().getActiveBook().title : 'marketing');
    // bridge.downloadFile prepends UTF-8 BOM (\uFEFF) when mimeType includes 'csv'
    B().downloadFile(csv, `${prefix}-marketing-${date}.csv`, 'text/csv;charset=utf-8;');
  }

  function handleExportJson() {
    const scope = els.exportScopeSelect.value;
    const recs = getExportRecords(scope);
    const payload = {
      exportedAt: new Date().toISOString(),
      scope,
      count: recs.length,
      items: recs.map(({ item, book }) => ({
        ...item,
        bookId: book.id,
        bookName: item.bookName || book.title
      }))
    };
    const date = getTodayYMD();
    const prefix = B().isAllBooksMarketing() || scope === 'all'
      ? 'all-books'
      : B().getSafeFilePrefix(B().getActiveBook() ? B().getActiveBook().title : 'marketing');
    B().downloadFile(JSON.stringify(payload, null, 2), `${prefix}-marketing-${date}.json`, 'application/json;charset=utf-8;');
  }

  // ==========================================================================
  // Initialization & Event Binding
  // ==========================================================================
  function cacheDom() {
    els.viewContainer = document.getElementById('mktViewContainer');
    els.searchInput = document.getElementById('mktSearchInput');
    els.searchClearBtn = document.getElementById('mktSearchClearBtn');
    els.filterBook = document.getElementById('mktFilterBook');
    els.filterType = document.getElementById('mktFilterType');
    els.filterAudience = document.getElementById('mktFilterAudience');
    els.filterPlatform = document.getElementById('mktFilterPlatform');
    els.filterStatus = document.getElementById('mktFilterStatus');

    els.viewCalendarBtn = document.getElementById('mktViewCalendarBtn');
    els.viewListBtn = document.getElementById('mktViewListBtn');
    els.viewKanbanBtn = document.getElementById('mktViewKanbanBtn');

    els.totalCount = document.getElementById('mktTotalCount');
    els.filteredCountDisplay = document.getElementById('mktFilteredCountDisplay');
    els.conflictBadge = document.getElementById('mktConflictBadge');
    els.activeFilterBadge = document.getElementById('mktActiveFilterBadge');
    els.activeFilterText = document.getElementById('mktActiveFilterText');
    els.clearFiltersBtn = document.getElementById('mktClearFiltersBtn');

    // Header actions
    els.btnAddActivity = document.getElementById('btnMktAddActivity');
    els.btnShiftDates = document.getElementById('btnMktShiftDates');
    els.btnImportExcel = document.getElementById('btnMktImportExcel');
    els.btnExport = document.getElementById('btnMktExport');

    // Activity Modal
    els.activityModal = document.getElementById('mktActivityModal');
    els.modalTitle = document.getElementById('mktModalTitle');
    els.activityForm = document.getElementById('mktActivityForm');
    els.inputId = document.getElementById('mktInputId');
    els.inputBook = document.getElementById('mktInputBook');
    els.inputStatus = document.getElementById('mktInputStatus');
    els.inputDate = document.getElementById('mktInputDate');
    els.inputTime = document.getElementById('mktInputTime');
    els.inputType = document.getElementById('mktInputType');
    els.inputAudience = document.getElementById('mktInputAudience');
    els.inputPlatform = document.getElementById('mktInputPlatform');
    els.muzeNotice = document.getElementById('mktMuzeNotice');
    els.inputTitle = document.getElementById('mktInputTitle');
    els.inputContent = document.getElementById('mktInputContent');
    els.inputNotes = document.getElementById('mktInputNotes');
    els.inputLinkedScene = document.getElementById('mktInputLinkedScene');
    els.linkedScenePreview = document.getElementById('mktLinkedScenePreview');
    els.btnDeleteModal = document.getElementById('btnMktDeleteModal');
    els.btnDuplicateModal = document.getElementById('btnMktDuplicateModal');

    // Shift Modal
    els.shiftModal = document.getElementById('mktShiftModal');
    els.shiftForm = document.getElementById('mktShiftForm');
    els.shiftBooksList = document.getElementById('mktShiftBooksList');
    els.shiftFromDate = document.getElementById('mktShiftFromDate');
    els.shiftToDate = document.getElementById('mktShiftToDate');
    els.shiftDays = document.getElementById('mktShiftDays');
    els.shiftPreview = document.getElementById('mktShiftPreview');
    els.btnApplyShift = document.getElementById('btnMktApplyShift');

    // Import Modal
    els.importModal = document.getElementById('mktImportModal');
    els.excelDropzone = document.getElementById('mktExcelDropzone');
    els.excelFileInput = document.getElementById('mktExcelFileInput');
    els.btnLoadLocalExcel = document.getElementById('btnMktLoadLocalExcel');
    els.btnPickExcelFile = document.getElementById('btnMktPickExcelFile');
    els.excelImportStatus = document.getElementById('mktExcelImportStatus');
    els.importPreviewBox = document.getElementById('mktImportPreviewBox');
    els.btnConfirmImport = document.getElementById('btnMktConfirmImport');

    // Export Modal
    els.exportModal = document.getElementById('mktExportModal');
    els.exportScopeSelect = document.getElementById('mktExportScopeSelect');
    els.exportCountInfo = document.getElementById('mktExportCountInfo');
    els.btnDownloadCsv = document.getElementById('btnMktDownloadCsv');
    els.btnDownloadJson = document.getElementById('btnMktDownloadJson');
  }

  function bindEvents() {
    if (els.searchInput) {
      els.searchInput.addEventListener('input', (e) => {
        mktState.filters.search = e.target.value;
        renderMarketingWorkspace();
      });
    }
    if (els.searchClearBtn) {
      els.searchClearBtn.addEventListener('click', () => {
        if (els.searchInput) els.searchInput.value = '';
        mktState.filters.search = '';
        renderMarketingWorkspace();
      });
    }
    if (els.clearFiltersBtn) {
      els.clearFiltersBtn.addEventListener('click', clearMarketingFilters);
    }

    // View mode switchers
    if (els.viewCalendarBtn) {
      els.viewCalendarBtn.addEventListener('click', () => {
        mktState.viewMode = 'calendar';
        renderMarketingWorkspace();
      });
    }
    if (els.viewListBtn) {
      els.viewListBtn.addEventListener('click', () => {
        mktState.viewMode = 'list';
        renderMarketingWorkspace();
      });
    }
    if (els.viewKanbanBtn) {
      els.viewKanbanBtn.addEventListener('click', () => {
        mktState.viewMode = 'kanban';
        renderMarketingWorkspace();
      });
    }

    // Top marketing action buttons
    if (els.btnAddActivity) els.btnAddActivity.addEventListener('click', () => openActivityModal(null));
    if (els.btnShiftDates) els.btnShiftDates.addEventListener('click', openShiftModal);
    if (els.btnImportExcel) els.btnImportExcel.addEventListener('click', openImportModal);
    if (els.btnExport) els.btnExport.addEventListener('click', openMarketingExportModal);

    // Activity Modal listeners
    if (els.activityForm) els.activityForm.addEventListener('submit', handleActivityFormSubmit);
    if (els.inputType) {
      els.inputType.addEventListener('change', () => {
        applyMuzeAutomation(els.inputType.value);
      });
    }
    if (els.inputPlatform) {
      els.inputPlatform.addEventListener('input', () => {
        if (els.muzeNotice) els.muzeNotice.style.display = 'none';
      });
    }
    if (els.inputBook) {
      els.inputBook.addEventListener('change', () => {
        populateLinkedSceneSelect(els.inputBook.value, '');
      });
    }
    if (els.inputLinkedScene) {
      els.inputLinkedScene.addEventListener('change', updateLinkedScenePreview);
    }
    if (els.btnDeleteModal) {
      els.btnDeleteModal.addEventListener('click', () => {
        if (mktState.editing) {
          deleteActivity(mktState.editing.bookId, mktState.editing.itemId);
        }
      });
    }
    if (els.btnDuplicateModal) {
      els.btnDuplicateModal.addEventListener('click', () => {
        if (mktState.editing) {
          const { bookId, itemId } = mktState.editing;
          B().closeAllModals();
          duplicateActivity(bookId, itemId);
        }
      });
    }

    // Shift Modal listeners
    if (els.shiftForm) els.shiftForm.addEventListener('submit', handleShiftFormSubmit);
    if (els.shiftFromDate) els.shiftFromDate.addEventListener('change', updateShiftPreview);
    if (els.shiftToDate) els.shiftToDate.addEventListener('change', updateShiftPreview);
    if (els.shiftDays) els.shiftDays.addEventListener('input', updateShiftPreview);
    document.querySelectorAll('.mkt-preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        els.shiftDays.value = btn.dataset.days;
        updateShiftPreview();
      });
    });

    // Import Modal listeners
    if (els.btnLoadLocalExcel) els.btnLoadLocalExcel.addEventListener('click', tryLoadLocalMarketingExcel);
    if (els.btnPickExcelFile && els.excelFileInput) {
      els.btnPickExcelFile.addEventListener('click', () => {
        els.excelFileInput.value = '';
        els.excelFileInput.click();
      });
      els.excelFileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) handlePickedExcelFile(file);
      });
    }
    if (els.btnConfirmImport) els.btnConfirmImport.addEventListener('click', confirmExcelImport);

    // Export Modal listeners
    if (els.exportScopeSelect) els.exportScopeSelect.addEventListener('change', updateExportCountInfo);
    if (els.btnDownloadCsv) els.btnDownloadCsv.addEventListener('click', handleExportCsv);
    if (els.btnDownloadJson) els.btnDownloadJson.addEventListener('click', handleExportJson);

    // Close open multi-select filter popovers on outside click
    document.addEventListener('click', closeAllFilterDropdowns);
  }

  function initMarketing() {
    if (marketingInitialized) return;
    marketingInitialized = true;
    cacheDom();
    bindEvents();
    if (B() && B().getActiveTab() === 'marketing') {
      renderMarketingWorkspace();
    }
  }

  window.MarketingCalendar = {
    onContextChanged() {
      if (!B()) return;
      if (!B().isAllBooksMarketing()) {
        mktState.filters.books = [];
      }
      renderMarketingWorkspace();
    },
    render: renderMarketingWorkspace
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMarketing);
  } else {
    initMarketing();
  }
})();
