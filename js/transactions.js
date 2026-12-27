// Transactions module - handles transaction operations and rendering
import { RATES, formatDate, groupTransactions, getDateRange, countMapInc, countMapDec, shiftDateInputValue, shiftTimeInputValue, getTransactionTimestamp, toDateInputValue, toTimeInputValue } from './utils.js';
import { updateCharts, updateChartForRates, updateChartForTags, setLegendClickCallback, setSliceClickCallback, getHiddenCategories, clearHiddenCategories } from './chart.js';
import { Storage } from './storage.js';

function normalizeSearch(value) {
  return value.toLowerCase().replaceAll("ё", "е").replace(/(\d),(?=\d)/g, "$1.");
}

export class TransactionManager {
  constructor(db, ui, modal, navigation) {
    this.db = db;
    this.ui = ui;
    this.modal = modal;
    this.navigation = navigation;
    this.allCategories = null;
    this.allTags = null;
    this.allDescriptions = null;
    this.descriptionCategoryCounts = new Map();
    this.limit = Storage.getLimit();
    this.chartTarget = Storage.getChartTarget();
    this.currentTransactions = [];
    this.loadedLimit = null;
    this.searchTerms = [];
    this.categoryFilter = null;
    this.tagFilter = null;
  }

  async init() {
    await this.db.init();
    
    // Set up legend click callback to update balance
    setLegendClickCallback(() => {
      this.updateBalanceWithHiddenCategories();
    });

    // Clicking a chart item filters the list by category or tag.
    setSliceClickCallback((label) => {
      if (this.chartTarget === "category") this.toggleCategoryFilter(label);
      if (this.chartTarget === "tags") this.toggleTagFilter(label);
    });

    this.setupTransactionSearch();
    this.singleLoadTransactionsRender();
    
    // Wait for categories and tags to load before continuing
    await new Promise((resolve) => {
      this.db.readOnlyTransaction([
        (transactions) => this.loadAllCategories(transactions),
        (transactions) => this.loadAllTags(transactions),
        (transactions) => this.loadAllDescriptions(transactions)
      ], resolve);
    });
  }

  loadAllCategories(transactions) {
    const stored = Storage.loadCategories();
    if (stored) {
      this.allCategories = stored;
      return;
    }

    this.allCategories = new Map();
    transactions.forEach((t) => {
      countMapInc(this.allCategories, t.category);
    });

    Storage.saveCategories(this.allCategories);
  }

  loadAllTags(transactions) {
    const stored = Storage.loadTags();
    if (stored) {
      this.allTags = stored;
      return;
    }

    this.allTags = new Map();
    transactions
      .flatMap((t) => t.tags)
      .forEach((t) => {
        countMapInc(this.allTags, t);
      });

    Storage.saveTags(this.allTags);
  }

  loadAllDescriptions(transactions) {
    this.descriptionCategoryCounts = new Map();
    transactions.forEach((t) => {
      this.incrementDescriptionCategory(t.description, t.category);
    });

    const stored = Storage.loadDescriptions();
    if (stored) {
      this.allDescriptions = stored;
      return;
    }

    this.allDescriptions = new Map();
    transactions.forEach((t) => {
      countMapInc(this.allDescriptions, t.description);
    });

    Storage.saveDescriptions(this.allDescriptions);
  }

  incrementDescriptionCategory(description, category) {
    if (!description || !category) return;
    if (!this.descriptionCategoryCounts.has(description)) {
      this.descriptionCategoryCounts.set(description, new Map());
    }
    countMapInc(this.descriptionCategoryCounts.get(description), category);
  }

  decrementDescriptionCategory(description, category) {
    const categories = this.descriptionCategoryCounts.get(description);
    if (!categories) return;
    countMapDec(categories, category);
    if (categories.size === 0) this.descriptionCategoryCounts.delete(description);
  }

  loadTransactions(transactions) {
    this.currentTransactions = transactions;
    this.loadedLimit = this.limit;
    this.categoryFilter = null;
    this.tagFilter = null;
    this.updateCategoryFilterIndicator();

    // Clear hidden categories when loading new data
    clearHiddenCategories();
    this.renderTransactionsList(this.getVisibleTransactions());

    const chartObject = groupTransactions(transactions, this.chartTarget);
    if (this.chartTarget === "tags" && this.limit === "default-tag") {
      delete chartObject[Storage.getDefaultTag()];
    }

    if (this.chartTarget === "tags") {
      updateCharts(chartObject, "bar");
      updateChartForTags();
    } else {
      updateCharts(chartObject);
    }

    if (this.chartTarget === "rate") {
      updateChartForRates(chartObject);
    }
  }

  renderTransactionsList(transactions) {
    const list = document.getElementById("transactions");

    list.innerHTML = "";

    transactions.sort((a, b) => b.date - a.date);

    if (transactions.length === 0) {
      const emptyLi = document.createElement("li");
      emptyLi.className = "empty-state";
      // The demo button clears the whole DB on load, so it may only appear
      // when the DB is truly empty — an empty *filtered* view doesn't count.
      // The selected period can change before the new data arrives.
      const isFiltered = this.limit !== "all" || this.loadedLimit !== "all" || this.categoryFilter !== null || this.tagFilter !== null;
      if (this.searchTerms.length) {
        emptyLi.textContent = "По вашему запросу ничего не найдено";
        list.appendChild(emptyLi);
      } else if (isFiltered) {
        emptyLi.innerHTML = `<span class="empty-state-icon">📋</span><span>Нет записей по выбранному фильтру</span>`;
        list.appendChild(emptyLi);
      } else {
        const showDemoBtn = !Storage.getDemoMode();
        const demoBtnHtml = showDemoBtn ? `<button type="button" id="empty-state-demo-btn" class="demo-load-btn">Посмотреть на демо-данных</button>` : "";
        emptyLi.innerHTML = `<span class="empty-state-icon">📋</span><span>Записей нет — добавьте первую трату</span>${demoBtnHtml}`;
        list.appendChild(emptyLi);
        if (showDemoBtn) {
          document.getElementById("empty-state-demo-btn").addEventListener("click", () => {
            if (typeof window.loadDemo === "function") window.loadDemo();
          });
        }
      }
    }

    const DAY_NAMES = ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"];
    const MONTH_NAMES = ["января","февраля","марта","апреля","мая","июня","июля","августа","сентября","октября","ноября","декабря"];

    const toDateKey = (ts) => {
      const d = new Date(ts);
      return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    };

    const getSeparatorLabel = (ts) => {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const yesterday = new Date(today.getTime() - 86400000);
      const weekAgo = new Date(today.getTime() - 6 * 86400000);
      const d = new Date(ts);
      const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      const currentYear = now.getFullYear();
      const shortDate = `${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`;
      const fullDate = `${shortDate} ${d.getFullYear()}`;
      const dateStr = d.getFullYear() === currentYear ? shortDate : fullDate;
      if (dayStart.getTime() === today.getTime()) return `Сегодня, ${dateStr}`;
      if (dayStart.getTime() === yesterday.getTime()) return `Вчера, ${dateStr}`;
      if (dayStart >= weekAgo) return `${DAY_NAMES[d.getDay()]}, ${dateStr}`;
      return dateStr;
    };

    const dailySums = new Map();
    transactions.forEach((t) => {
      const key = toDateKey(t.date);
      dailySums.set(key, (dailySums.get(key) || 0) + t.amount);
    });

    let lastDateKey = null;

    transactions.forEach((transaction) => {
      const dateKey = toDateKey(transaction.date);
      if (dateKey !== lastDateKey) {
        lastDateKey = dateKey;
        const sep = document.createElement("li");
        sep.className = "date-separator";
        sep.innerHTML = `<span>${getSeparatorLabel(transaction.date)}</span><span class="date-separator-sum">${dailySums.get(dateKey)} ₽</span>`;
        list.appendChild(sep);
      }

      const tagsHtml = transaction.tags.map(t => `<span class="list-tag">${t}</span>`).join("");

      const li = document.createElement("li");
      li.className = "transaction-li";
      li.style.setProperty("--rate-color", RATES.get(transaction.rate)[1]);
      li.onclick = () => this.openTransactionModal(transaction);
      li.innerHTML = `
        <div>
          <strong>${transaction.description}</strong>
          <div>${transaction.category}${transaction.tags.length !== 0 ? " • " : ""}${tagsHtml}</div>
        </div>
        <div class="transaction-li-right">
          <span style="white-space: nowrap">${transaction.amount} ₽</span>
          <span style="color: ${RATES.get(transaction.rate)[1]}">${RATES.get(transaction.rate)[0]}</span>
        </div>
      `;
      list.appendChild(li);
    });

    this.updateBalanceWithHiddenCategories(transactions);
  }

  setupTransactionSearch() {
    const input = document.getElementById("transaction-search");
    if (!input) return;

    input.addEventListener("input", () => {
      this.searchTerms = normalizeSearch(input.value).match(/\S+/g) || [];
      this.renderTransactionsList(this.getVisibleTransactions());
    });
  }

  getVisibleTransactions() {
    if (!this.categoryFilter && !this.tagFilter && !this.searchTerms.length) return this.currentTransactions;
    return this.currentTransactions.filter(t => {
      if (this.categoryFilter && t.category !== this.categoryFilter) return false;
      if (this.tagFilter && !t.tags.includes(this.tagFilter)) return false;
      if (!this.searchTerms.length) return true;
      const text = normalizeSearch([t.description, t.category, ...t.tags, t.amount].join(" "));
      return this.searchTerms.every(term => text.includes(term));
    });
  }

  toggleCategoryFilter(category) {
    if (this.chartTarget !== "category") return;
    const next = category !== null && category !== this.categoryFilter ? category : null;
    if (next === this.categoryFilter) return;
    this.categoryFilter = next;
    this.updateCategoryFilterIndicator();
    this.renderTransactionsList(this.getVisibleTransactions());
  }

  toggleTagFilter(tag) {
    if (this.chartTarget !== "tags") return;
    const next = tag !== null && tag !== this.tagFilter ? tag : null;
    if (next === this.tagFilter) return;
    this.tagFilter = next;
    this.updateCategoryFilterIndicator();
    this.renderTransactionsList(this.getVisibleTransactions());
  }

  updateCategoryFilterIndicator() {
    const indicator = document.getElementById("category-filter-indicator");
    if (!indicator) return;
    const value = this.categoryFilter || this.tagFilter;
    if (value) {
      const type = document.getElementById("category-filter-type");
      if (type) type.textContent = this.tagFilter ? "Тег" : "Категория";
      document.getElementById("category-filter-label").textContent = value;
      document.getElementById("category-filter-clear").onclick = () => {
        if (this.tagFilter) this.toggleTagFilter(this.tagFilter);
        else this.toggleCategoryFilter(this.categoryFilter);
      };
      indicator.style.display = "";
    } else {
      indicator.style.display = "none";
    }
  }

  updateBalanceWithHiddenCategories(transactions = this.getVisibleTransactions()) {
    const balanceElement = document.getElementById("balance");
    const hiddenCategories = getHiddenCategories();
    
    let balance = 0;
    
    transactions.forEach((transaction) => {
      // Determine which field to check based on chartTarget
      let shouldInclude = true;
      
      if (this.chartTarget === "category") {
        shouldInclude = !hiddenCategories.has(transaction.category);
      } else if (this.chartTarget === "rate") {
        const rateName = RATES.get(transaction.rate)[0];
        shouldInclude = !hiddenCategories.has(rateName);
      } else if (this.chartTarget === "tags") {
        // For tags, include transaction if it has at least one non-hidden tag
        // or if it has no tags and "Без тегов" is not hidden
        if (transaction.tags.length === 0) {
          shouldInclude = !hiddenCategories.has("Без тегов");
        } else {
          shouldInclude = transaction.tags.some(tag => !hiddenCategories.has(tag));
        }
      }
      
      if (shouldInclude) {
        balance += transaction.amount;
      }
    });
    
    balanceElement.textContent = balance;
  }

  openTransactionModal(transaction) {
    this.modal.open(
      transaction.description,
      this.ui.createTransactionModalContent(transaction)
    );
    
    const dateInput = document.getElementById("modal-date-input");
    const timeInput = document.getElementById("modal-time-input");
    const date = new Date(transaction.date);
    
    // Format date as YYYY-MM-DD for date input
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    dateInput.value = `${year}-${month}-${day}`;
    
    // Format time as HH:MM for time input
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    timeInput.value = `${hours}:${minutes}`;

    document.getElementById("modal-date-minus").addEventListener("click", () => {
      dateInput.value = shiftDateInputValue(dateInput.value, -1);
    });
    document.getElementById("modal-date-plus").addEventListener("click", () => {
      dateInput.value = shiftDateInputValue(dateInput.value, 1);
    });

    document.getElementById("modal-time-minus").addEventListener("click", () => {
      timeInput.value = shiftTimeInputValue(timeInput.value, -1);
    });
    document.getElementById("modal-time-plus").addEventListener("click", () => {
      timeInput.value = shiftTimeInputValue(timeInput.value, 1);
    });
    
    document.getElementById("modal-rate-select").value = transaction.rate;

    // Save the main form's tags so they survive the modal interaction.
    // openTransactionModal reuses this.ui.tags for modal-specific new tags,
    // so without this the add-form loses its default tag after any modal opens.
    const savedFormTags = [...this.ui.tags];
    this.ui.clearTags();
    this.ui.clearTagsToRemove();

    // Restore form tags on every close path: save/delete/duplicate buttons AND X/backdrop.
    this.modal.onClose = () => {
      this.ui.clearTags();
      this.ui.clearTagsToRemove();
      savedFormTags.forEach(t => this.ui.tags.push(t));
    };

    this.ui.setupModalAutocomplete(this.allCategories, this.allTags, transaction);
    this.ui.setupModalTagHandling(transaction);

    this.setupModalButtons(transaction);
  }

  setupModalButtons(transaction) {
    document.getElementById("modal-save-btn").addEventListener("click", () => {
      this.saveTransaction(transaction);
    });

    document.getElementById("modal-delete-btn").addEventListener("click", () => {
      this.deleteTransaction(transaction);
    });

    document.getElementById("modal-duplicate-btn").addEventListener("click", () => {
      this.duplicateTransaction(transaction);
    });
  }

  saveTransaction(transaction) {
    const oldDescription = transaction.description;
    const oldCategory = transaction.category;
    const newDescription = document.getElementById("modal-description-input").value.trim();
    if (transaction.description !== newDescription) {
      countMapDec(this.allDescriptions, transaction.description);
      transaction.description = newDescription;
      countMapInc(this.allDescriptions, transaction.description);
      Storage.saveDescriptions(this.allDescriptions);
    }

    const newCategory = document.getElementById("modal-category-input").value.trim();
    if (transaction.category !== newCategory) {
      countMapDec(this.allCategories, transaction.category);
      transaction.category = newCategory;
      countMapInc(this.allCategories, transaction.category);
      Storage.saveCategories(this.allCategories);
    }
    if (oldDescription !== transaction.description || oldCategory !== transaction.category) {
      this.decrementDescriptionCategory(oldDescription, oldCategory);
      this.incrementDescriptionCategory(transaction.description, transaction.category);
    }

    transaction.amount = +document.getElementById("modal-amount-input").value;
    transaction.rate = document.getElementById("modal-rate-select").value;

    this.ui.getTags().forEach((tag) => {
      countMapInc(this.allTags, tag);
    });
    transaction.tags
      .filter((tag) => this.ui.getTagsToRemove().has(tag))
      .forEach((tag) => {
        countMapDec(this.allTags, tag);
      });
    Storage.saveTags(this.allTags);
    transaction.tags = transaction.tags.filter((tag) => !this.ui.getTagsToRemove().has(tag));
    transaction.tags.push(...this.ui.getTags());

    const dateInput = document.getElementById("modal-date-input");
    const timeInput = document.getElementById("modal-time-input");
    
    // Parse date from YYYY-MM-DD format
    const dateParts = dateInput.value.split("-");
    const year = parseInt(dateParts[0]);
    const month = parseInt(dateParts[1]) - 1;
    const day = parseInt(dateParts[2]);
    
    // Parse time from HH:MM format
    const timeParts = timeInput.value.split(":");
    const hour = parseInt(timeParts[0]);
    const minute = parseInt(timeParts[1]);
    const second = new Date(transaction.date).getSeconds();
    
    transaction.date = new Date(year, month, day, hour, minute, second).getTime();

    this.db.updateTransaction(transaction, () => {
      this.singleLoadTransactionsRender();
    });
    
    this.ui.clearTags();
    this.ui.clearTagsToRemove();
    this.modal.close();
  }

  deleteTransaction(transaction) {
    this.db.deleteTransaction(transaction.id, () => {
      this.singleLoadTransactionsRender();
    });
    
    countMapDec(this.allCategories, transaction.category);
    Storage.saveCategories(this.allCategories);

    transaction.tags.forEach((tag) => {
      countMapDec(this.allTags, tag);
    });
    Storage.saveTags(this.allTags);

    countMapDec(this.allDescriptions, transaction.description);
    Storage.saveDescriptions(this.allDescriptions);
    this.decrementDescriptionCategory(transaction.description, transaction.category);

    this.ui.clearTags();
    this.ui.clearTagsToRemove();
    this.modal.close();
  }

  duplicateTransaction(transaction) {
    const toAdd = Object.assign({}, transaction);
    delete toAdd.id;
    toAdd.date = new Date().getTime();
    
    countMapInc(this.allCategories, toAdd.category);
    Storage.saveCategories(this.allCategories);
    
    toAdd.tags.forEach((tag) => {
      countMapInc(this.allTags, tag);
    });
    Storage.saveTags(this.allTags);

    countMapInc(this.allDescriptions, toAdd.description);
    Storage.saveDescriptions(this.allDescriptions);
    this.incrementDescriptionCategory(toAdd.description, toAdd.category);

    this.db.addTransaction(toAdd, () => {
      this.singleLoadTransactionsRender();
    });

    this.ui.clearTags();
    this.ui.clearTagsToRemove();
    this.modal.close();
  }

  readTransactionsForCurrentLimit(callback) {
    if (this.limit === "default-tag") {
      const defaultTag = Storage.getDefaultTag();
      if (defaultTag) {
        this.db.readOnlyTransaction([(transactions) => {
          callback(transactions.filter(t => t.tags && t.tags.includes(defaultTag)));
        }]);
        return;
      }
      this.limit = "all";
      Storage.setLimit("all");
    }

    let customStart = null;
    let customEnd = null;

    if (this.limit === "custom") {
      const startInput = document.getElementById("custom-start-date");
      const endInput = document.getElementById("custom-end-date");

      if (startInput && startInput.value) {
        customStart = startInput.value;
        // If end date is not specified, use today's date
        customEnd = endInput && endInput.value ? endInput.value : new Date().toISOString().split('T')[0];
      }
    }

    const period = getDateRange(this.limit, new Date(), customStart, customEnd);
    if (period.start.getTime() === period.end.getTime()) {
      this.db.readOnlyTransaction([(transactions) => callback(transactions)]);
    } else {
      this.db.readOnlyTransactionByDate(
        [(transactions) => callback(transactions)],
        IDBKeyRange.bound(period.start.getTime(), period.end.getTime(), true, true)
      );
    }
  }

  singleLoadTransactionsRender() {
    this.readTransactionsForCurrentLimit((transactions) => this.loadTransactions(transactions));
  }

  setupTransactionForm() {
    const dateInput = document.getElementById("date-input");
    const timeInput = document.getElementById("time-input");

    document.getElementById("date-minus").addEventListener("click", () => {
      dateInput.value = shiftDateInputValue(dateInput.value, -1);
    });
    document.getElementById("date-plus").addEventListener("click", () => {
      dateInput.value = shiftDateInputValue(dateInput.value, 1);
    });

    document.getElementById("time-minus").addEventListener("click", () => {
      timeInput.value = shiftTimeInputValue(timeInput.value, -1);
    });
    document.getElementById("time-plus").addEventListener("click", () => {
      timeInput.value = shiftTimeInputValue(timeInput.value, 1);
    });

    document.getElementById("transaction-form").addEventListener("submit", (e) => {
      const tagInput = document.getElementById("tag-input");
      if (tagInput.value.trim()) {
        document.getElementById("add-tag").dispatchEvent(new Event("click"));
      }

      e.preventDefault();

      const transaction = {
        description: document.getElementById("description").value.trim(),
        amount: +document.getElementById("amount").value,
        category: document.getElementById("category-input").value.trim(),
        rate: document.getElementById("rate-select").value,
        tags: [...this.ui.getTags()],
        date: getTransactionTimestamp(dateInput.value, timeInput.value),
      };

      const saveTransaction = (latestTransaction) => {
        const isSimilarToLatest = latestTransaction !== null
          && latestTransaction.category === transaction.category
          && latestTransaction.amount === transaction.amount;

        this.db.addTransaction(transaction, () => {
          this.singleLoadTransactionsRender();
          e.target.reset();
          this.ui.clearTags();
          this.ui.renderTags();
          this.ui.initDefaultTag(Storage.getDefaultTag());
          const defaultRate = Storage.getDefaultRate();
          if (defaultRate) document.getElementById('rate-select').value = defaultRate;
          const now = new Date();
          dateInput.value = toDateInputValue(now);
          timeInput.value = toTimeInputValue(now);
          if (isSimilarToLatest) this.showSimilarTransactionNotice(transaction);
        });

        countMapInc(this.allCategories, transaction.category);
        Storage.saveCategories(this.allCategories);

        transaction.tags.forEach((tag) => {
          countMapInc(this.allTags, tag);
        });
        Storage.saveTags(this.allTags);

        countMapInc(this.allDescriptions, transaction.description);
        Storage.saveDescriptions(this.allDescriptions);
        this.incrementDescriptionCategory(transaction.description, transaction.category);

        this.navigation.showPage("home");
      };

      if (typeof this.db.readLatestTransaction === "function") {
        this.db.readLatestTransaction(saveTransaction);
      } else {
        saveTransaction(null);
      }
    });
  }

  showSimilarTransactionNotice(transaction) {
    const notice = document.getElementById("similar-transaction-notice");
    if (!notice) return;
    const message = notice.querySelector(".intent-notice-message");
    if (message) {
      message.textContent = `Добавленная транзакция похожа на предыдущую: совпадают категория «${transaction.category}» и сумма ${transaction.amount} ₽.`;
    }
    notice.classList.add("is-visible");
    clearTimeout(this.similarTransactionNoticeTimer);
    this.similarTransactionNoticeTimer = setTimeout(() => {
      notice.classList.remove("is-visible");
    }, 3000);
  }

  setupLimitSelect() {
    const transactionLimitSelect = document.getElementById("transactions-limit");
    const customPeriodInputs = document.getElementById("custom-period-inputs");
    const startDateInput = document.getElementById("custom-start-date");
    const endDateInput = document.getElementById("custom-end-date");

    const defaultTag = Storage.getDefaultTag();
    if (defaultTag) {
      const option = document.createElement("option");
      option.value = "default-tag";
      option.textContent = defaultTag;
      const customOption = transactionLimitSelect.querySelector('option[value="custom"]');
      transactionLimitSelect.insertBefore(option, customOption);
    } else if (this.limit === "default-tag") {
      this.limit = "all";
      Storage.setLimit("all");
    }

    transactionLimitSelect.value = this.limit;

    // Show/hide custom period inputs based on initial value
    if (this.limit === "custom") {
      customPeriodInputs.style.display = "flex";
      if (!endDateInput.value) {
        endDateInput.value = new Date().toISOString().split('T')[0];
      }
    }
    
    transactionLimitSelect.addEventListener("change", (event) => {
      const value = event.target.value;
      Storage.setLimit(value);
      this.limit = value;
      
      // Show/hide custom period inputs
      if (value === "custom") {
        customPeriodInputs.style.display = "flex";
        if (!endDateInput.value) {
          endDateInput.value = new Date().toISOString().split('T')[0];
        }
      } else {
        customPeriodInputs.style.display = "none";
        this.singleLoadTransactionsRender();
      }
    });
    
    // Add event listeners to date inputs
    const handleDateChange = () => {
      if (this.limit === "custom" && startDateInput.value) {
        this.singleLoadTransactionsRender();
      }
    };
    
    startDateInput.addEventListener("change", handleDateChange);
    endDateInput.addEventListener("change", handleDateChange);
  }

  setupChartTargetSelect() {
    const chartTargetSelect = document.getElementById("chart-target");
    chartTargetSelect.value = this.chartTarget;
    chartTargetSelect.addEventListener("change", (event) => {
      const value = event.target.value;
      Storage.setChartTarget(value);
      this.chartTarget = value;
      this.singleLoadTransactionsRender();
    });
  }

  getTagStats(tag, callback) {
    this.db.readOnlyTransaction([(transactions) => {
      const tagged = transactions.filter(t => t.tags && t.tags.includes(tag));
      callback(tagged.length, tagged.reduce((sum, t) => sum + t.amount, 0));
    }]);
  }

  renameTag(oldTag, newTag, onComplete) {
    this.db.readOnlyTransaction([(transactions) => {
      const toUpdate = transactions.filter(t => t.tags && t.tags.includes(oldTag));
      let remaining = toUpdate.length;

      if (remaining === 0) {
        onComplete && onComplete();
        return;
      }

      toUpdate.forEach(t => {
        const updated = { ...t, tags: [...new Set(t.tags.map(tag => tag === oldTag ? newTag : tag))] };
        this.db.updateTransaction(updated, () => {
          remaining--;
          if (remaining === 0) {
            const oldCount = this.allTags.get(oldTag) || 0;
            this.allTags.delete(oldTag);
            const existingCount = this.allTags.get(newTag) || 0;
            this.allTags.set(newTag, existingCount + oldCount);
            Storage.saveTags(this.allTags);
            this.singleLoadTransactionsRender();
            onComplete && onComplete();
          }
        });
      });
    }]);
  }

  getAllCategories() {
    return this.allCategories;
  }

  getAllTags() {
    return this.allTags;
  }

  getAllDescriptions() {
    return this.allDescriptions;
  }

  getCategoryForDescription(description) {
    const categories = this.descriptionCategoryCounts.get(description);
    if (!categories) return "";

    let result = "";
    let maxCount = 0;
    categories.forEach((count, category) => {
      if (count > maxCount) {
        result = category;
        maxCount = count;
      }
    });
    return result;
  }
}
