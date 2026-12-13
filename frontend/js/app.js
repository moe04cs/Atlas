// ==========================================================================
// File: js/app.js
// Arabic Slang Atlas - Main Client Controller
// ==========================================================================

const state = {
    activeDialectCode: "ALL",
    currentSearchQuery: "",
    currentScope: "all",
    currentSort: "az",
    dialects: [],
    entries: [],
    map: null,
    markers: [],
    insightsChart: null,
    chartMode: "tone" // "tone" or "dialect"
};

// --------------------------------------------------------------------------
// 1. Utility: Debounce for Live Search
// --------------------------------------------------------------------------
function debounce(func, delay = 300) {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => func.apply(this, args), delay);
    };
}

// --------------------------------------------------------------------------
// 2. Theme Management (Light / Dark Mode)
// --------------------------------------------------------------------------
function initTheme() {
    const savedTheme = localStorage.getItem("slang_atlas_theme") || "light";
    document.documentElement.setAttribute("data-theme", savedTheme);
    updateThemeButtonText(savedTheme);

    const themeBtn = document.getElementById("themeToggleBtn");
    if (themeBtn) {
        themeBtn.addEventListener("click", () => {
            const currentTheme = document.documentElement.getAttribute("data-theme");
            const newTheme = currentTheme === "dark" ? "light" : "dark";
            document.documentElement.setAttribute("data-theme", newTheme);
            localStorage.setItem("slang_atlas_theme", newTheme);
            updateThemeButtonText(newTheme);
        });
    }
}

function updateThemeButtonText(theme) {
    const themeBtn = document.getElementById("themeToggleBtn");
    if (!themeBtn) return;
    themeBtn.textContent = theme === "dark" ? "الوضع الفاتح" : "الوضع الداكن";
}

// --------------------------------------------------------------------------
// 3. Card Grid Rendering & Sorting
// --------------------------------------------------------------------------
function getSortedAndScopedEntries() {
    let list = [...state.entries];

    // Apply local scope refinement if user selected term-only or meaning-only
    const q = state.currentSearchQuery.toLowerCase();
    if (q && state.currentScope === "term") {
        list = list.filter(e => e.headword?.toLowerCase().includes(q));
    } else if (q && state.currentScope === "meaning") {
        list = list.filter(e =>
            (e.definitionAr && e.definitionAr.toLowerCase().includes(q)) ||
            (e.glossEn && e.glossEn.toLowerCase().includes(q))
        );
    }

    // Apply sort order
    if (state.currentSort === "az") {
        list.sort((a, b) => a.headword.localeCompare(b.headword, "ar"));
    } else if (state.currentSort === "za") {
        list.sort((a, b) => b.headword.localeCompare(a.headword, "ar"));
    } else if (state.currentSort === "random") {
        list.sort(() => Math.random() - 0.5);
    }

    return list;
}

function renderCards(entries) {
    const grid = document.getElementById("termsGrid");
    if (!grid) return;

    grid.innerHTML = "";

    // Update live stats strip
    const countEl = document.getElementById("statEntriesCount");
    const dialectsCountEl = document.getElementById("statDialectsCount");
    if (countEl) countEl.textContent = entries.length;
    if (dialectsCountEl) dialectsCountEl.textContent = state.dialects.length;

    // Show "Did you mean?" if top fuzzy match differs from typed query
    const dymBox = document.getElementById("didYouMeanBox");
    if (dymBox) {
        if (state.currentSearchQuery && entries.length > 0 && entries[0].headword !== state.currentSearchQuery) {
            dymBox.innerHTML = `هل تقصد: <button type="button" id="dymSuggestionBtn">${entries[0].headword}</button> ؟`;
            dymBox.style.display = "block";
            document.getElementById("dymSuggestionBtn")?.addEventListener("click", () => {
                const input = document.getElementById("globalSearchInput");
                if (input) input.value = entries[0].headword;
                state.currentSearchQuery = entries[0].headword;
                loadAndRenderEntries();
            });
        } else {
            dymBox.style.display = "none";
        }
    }

    if (!entries || entries.length === 0) {
        const emptyState = document.createElement("div");
        emptyState.className = "placeholder-text";
        emptyState.textContent = "لا توجد مصطلحات مطابقة للبحث أو الفلتر المحدد.";
        grid.appendChild(emptyState);
        return;
    }

    entries.forEach(item => {
        const card = document.createElement("article");
        card.className = "slang-card";

        // Top Row: Headword + Tone Badge
        const header = document.createElement("div");
        header.className = "card-top";

        const termTitle = document.createElement("h3");
        termTitle.className = "card-term";
        termTitle.textContent = item.headword;
        header.appendChild(termTitle);

        if (item.tone) {
            const toneBadge = document.createElement("span");
            toneBadge.className = "badge-tone";
            toneBadge.textContent = item.tone;
            header.appendChild(toneBadge);
        }
        card.appendChild(header);

        // Arabic Definition
        if (item.definitionAr) {
            const meaning = document.createElement("p");
            meaning.className = "card-meaning";
            meaning.textContent = item.definitionAr;
            card.appendChild(meaning);
        }

        // English Gloss (shown cleanly even when Arabic definition exists)
        if (item.glossEn) {
            const gloss = document.createElement("p");
            gloss.className = "card-gloss-en";
            gloss.textContent = item.glossEn;
            card.appendChild(gloss);
        }

        // Example Sentence
        if (item.exampleText) {
            const example = document.createElement("blockquote");
            example.className = "card-example";
            example.textContent = item.exampleText;
            card.appendChild(example);
        }

        // MSA Equivalent
        if (item.msaTranslation) {
            const msa = document.createElement("p");
            msa.className = "card-msa";
            msa.innerHTML = `<strong>الفصحى:</strong> `;
            msa.appendChild(document.createTextNode(item.msaTranslation));
            card.appendChild(msa);
        }

        // Footer: Dialect Tag Chips
        const footer = document.createElement("footer");
        footer.className = "card-footer";
        const tagsWrap = document.createElement("div");
        tagsWrap.className = "dialect-tags";

        const names = (item.dialectNamesAr && item.dialectNamesAr.length > 0)
            ? item.dialectNamesAr
            : ["عام"];

        names.slice(0, 5).forEach(name => {
            const tag = document.createElement("span");
            tag.className = "dialect-tag";
            tag.textContent = name;
            tagsWrap.appendChild(tag);
        });

        if (names.length > 5) {
            const more = document.createElement("span");
            more.className = "dialect-tag";
            more.textContent = `+${names.length - 5}`;
            tagsWrap.appendChild(more);
        }

        footer.appendChild(tagsWrap);
        card.appendChild(footer);
        grid.appendChild(card);
    });
}


// --------------------------------------------------------------------------
// 4. Data Loading & Filter Badge
// --------------------------------------------------------------------------
async function loadAndRenderEntries() {
    state.entries = await fetchEntries(
        state.currentSearchQuery,
        state.activeDialectCode
    );
    renderCards(getSortedAndScopedEntries());
    updateFilterBadge();
    renderInsights();
}

function updateFilterBadge() {
    const badge = document.getElementById("activeFilterBadge");
    const filterName = document.getElementById("filterName");
    const scopeStat = document.getElementById("statActiveScope");
    if (!badge || !filterName) return;

    if (state.activeDialectCode !== "ALL") {
        const dialect = state.dialects.find(d => d.code === state.activeDialectCode);
        const label = dialect ? dialect.nameAr : state.activeDialectCode;
        filterName.textContent = label;
        badge.style.display = "inline-flex";
        if (scopeStat) scopeStat.textContent = label;
    } else {
        filterName.textContent = "";
        badge.style.display = "none";
        if (scopeStat) scopeStat.textContent = "جميع المناطق";
    }
}

// --------------------------------------------------------------------------
// 5. Leaflet Map Initialization & Interactive Markers
// --------------------------------------------------------------------------
function initMap(dialects) {
    const mapContainer = document.getElementById("map");
    if (!mapContainer || typeof L === "undefined") return;

    state.map = L.map("map").setView([26.8206, 38.3804], 4);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: "OpenStreetMap contributors"
    }).addTo(state.map);

    renderMapMarkers(dialects);
}

function renderMapMarkers(dialects) {
    if (!state.map) return;

    state.markers.forEach(m => state.map.removeLayer(m));
    state.markers = [];

    // Only plot dialects that have coordinates (REGIONAL & LOCAL nodes)
    const mappable = dialects.filter(d => d.lat !== null && d.lng !== null);

    mappable.forEach(d => {
        const marker = L.marker([d.lat, d.lng]).addTo(state.map);
        marker.bindPopup(`<b>${d.nameAr}</b><br>${d.nameEn}`);

        marker.on("click", () => {
            selectDialect(d.code);
        });

        state.markers.push(marker);
    });
}

function selectDialect(code) {
    state.activeDialectCode = (state.activeDialectCode === code) ? "ALL" : code;
    updatePillStyles();
    loadAndRenderEntries();
}

function updatePillStyles() {
    const pills = document.querySelectorAll("#countryPillsContainer .pill");
    pills.forEach(pill => {
        const pillCode = pill.getAttribute("data-code");
        pill.classList.toggle("active", pillCode === state.activeDialectCode);
    });
}

// --------------------------------------------------------------------------
// 6. Country Filter Pills (Populated from REGIONAL Dialects)
// --------------------------------------------------------------------------
function renderCountryPills(dialects) {
    const container = document.getElementById("countryPillsContainer");
    if (!container) return;

    container.innerHTML = "";

    // "All" Button
    const allBtn = document.createElement("button");
    allBtn.className = "pill active";
    allBtn.textContent = "الكل";
    allBtn.setAttribute("data-code", "ALL");
    allBtn.addEventListener("click", () => selectDialect("ALL"));
    container.appendChild(allBtn);

    // Show REGIONAL (country-level) dialects as floating pills
    const countries = dialects.filter(d => d.dialectLevel === "REGIONAL");

    countries.forEach(country => {
        const pill = document.createElement("button");
        pill.className = "pill";
        pill.textContent = country.nameAr;
        pill.setAttribute("data-code", country.code);
        pill.addEventListener("click", () => selectDialect(country.code));
        container.appendChild(pill);
    });
}

// --------------------------------------------------------------------------
// 7. Search Input, Scope & Sort Listeners
// --------------------------------------------------------------------------
function initControls() {
    const searchInput = document.getElementById("globalSearchInput");
    const searchBtn = document.getElementById("searchSubmitBtn");
    const scopeSelect = document.getElementById("searchScopeSelect");
    const sortSelect = document.getElementById("sortSelect");
    const clearFilterBtn = document.getElementById("clearFilterBtn");
    const chartToggleBtn = document.getElementById("chartToggleBtn");

    if (searchInput) {
        const debouncedFetch = debounce(() => {
            state.currentSearchQuery = searchInput.value.trim();
            loadAndRenderEntries();
        }, 300);

        searchInput.addEventListener("input", debouncedFetch);
    }

    if (searchBtn && searchInput) {
        searchBtn.addEventListener("click", () => {
            state.currentSearchQuery = searchInput.value.trim();
            loadAndRenderEntries();
        });
    }

    if (scopeSelect) {
        scopeSelect.addEventListener("change", () => {
            state.currentScope = scopeSelect.value;
            renderCards(getSortedAndScopedEntries());
        });
    }

    if (sortSelect) {
        sortSelect.addEventListener("change", () => {
            state.currentSort = sortSelect.value;
            renderCards(getSortedAndScopedEntries());
        });
    }

    if (clearFilterBtn) {
        clearFilterBtn.addEventListener("click", () => selectDialect("ALL"));
    }

    if (chartToggleBtn) {
        chartToggleBtn.addEventListener("click", () => {
            state.chartMode = state.chartMode === "tone" ? "dialect" : "tone";
            chartToggleBtn.textContent = state.chartMode === "tone" ? "عرض حسب المناطق" : "عرض حسب النبرة";
            const titleEl = document.getElementById("chartTitleText");
            if (titleEl) {
                titleEl.textContent = state.chartMode === "tone"
                    ? "توزيع الكلمات حسب النبرة"
                    : "توزيع الكلمات حسب المناطق";
            }
            renderInsights();
        });
    }
}

// --------------------------------------------------------------------------
// 8. Insights Section (Featured Terms & Chart.js)
// --------------------------------------------------------------------------
function renderInsights() {
    const popularContainer = document.getElementById("popularTermsList");
    const chartCanvas = document.getElementById("insightsChart");

    if (popularContainer && state.entries.length > 0) {
        const featured = state.entries.slice(0, 6).map(e => {
            const place = e.dialectNamesAr?.[0] ? ` (${e.dialectNamesAr[0]})` : "";
            return `${e.headword}${place}`;
        });
        popularContainer.innerHTML = `<p class="placeholder-text">${featured.join(" • ")}</p>`;
    }

    if (chartCanvas && typeof Chart !== "undefined") {
        const counts = {};

        state.entries.forEach(entry => {
            if (state.chartMode === "tone") {
                const key = entry.tone || "غير محدد";
                counts[key] = (counts[key] || 0) + 1;
            } else {
                (entry.dialectNamesAr || []).forEach(name => {
                    counts[name] = (counts[name] || 0) + 1;
                });
            }
        });

        // Take top 8 categories so the chart stays clean
        const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8);
        const labels = sorted.map(([k]) => k);
        const dataValues = sorted.map(([, v]) => v);

        if (state.insightsChart) {
            state.insightsChart.destroy();
        }

        state.insightsChart = new Chart(chartCanvas, {
            type: "doughnut",
            data: {
                labels,
                datasets: [{
                    data: dataValues,
                    backgroundColor: [
                        "#0284c7", "#10b981", "#f59e0b", "#ef4444",
                        "#8b5cf6", "#ec4899", "#14b8a6", "#64748b"
                    ]
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: "bottom",
                        labels: { font: { family: "Cairo" } }
                    }
                }
            }
        });
    }
}
// --------------------------------------------------------------------------
// 8.5. Add Slang Modal Controller (POST /api/entries)
// --------------------------------------------------------------------------
function populateModalDialects(dialects) {
    const select = document.getElementById("entryDialectId");
    if (!select) return;

    select.innerHTML = '<option value="">اختر المنطقة...</option>';

    // Group cities under their country (REGIONAL -> LOCAL) for easy selection
    const countries = dialects.filter(d => d.dialectLevel === "REGIONAL");

    countries.forEach(country => {
        const group = document.createElement("optgroup");
        group.label = country.nameAr;

        // Option for the country itself
        const countryOpt = document.createElement("option");
        countryOpt.value = country.dialectId;
        countryOpt.textContent = `${country.nameAr} (عام)`;
        group.appendChild(countryOpt);

        // Options for cities inside that country
        const cities = dialects.filter(
            d => d.dialectLevel === "LOCAL" && d.parentDialectId === country.dialectId
        );
        cities.forEach(city => {
            const cityOpt = document.createElement("option");
            cityOpt.value = city.dialectId;
            cityOpt.textContent = `${city.nameAr} - ${country.nameAr}`;
            group.appendChild(cityOpt);
        });

        select.appendChild(group);
    });
}

function initAddWordModal() {
    const modal = document.getElementById("addWordModal");
    const openBtn = document.getElementById("openAddWordModalBtn");
    const closeBtn = document.getElementById("closeAddWordModalBtn");
    const cancelBtn = document.getElementById("cancelAddWordBtn");
    const form = document.getElementById("addWordForm");
    const feedback = document.getElementById("addWordFeedback");
    const submitBtn = document.getElementById("submitAddWordBtn");

    if (!modal || !openBtn || !form) return;

    const openModal = async () => {
        feedback.style.display = "none";
        modal.style.display = "flex";
        modal.setAttribute("aria-hidden", "false");

        const select = document.getElementById("entryDialectId");
        if (select && select.options.length <= 1) {
            if (!state.dialects || state.dialects.length === 0) {
                state.dialects = await fetchDialects();
            }
            populateModalDialects(state.dialects);
        }

        document.getElementById("entryHeadword")?.focus();
    };

    const closeModal = () => {
        modal.style.display = "none";
        modal.setAttribute("aria-hidden", "true");
        form.reset();
        feedback.style.display = "none";
    };

    openBtn.addEventListener("click", openModal);
    closeBtn?.addEventListener("click", closeModal);
    cancelBtn?.addEventListener("click", closeModal);

    // Close when clicking the dark backdrop outside the dialog
    modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
    });

    // Close on Escape key
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && modal.style.display === "flex") closeModal();
    });

    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        feedback.style.display = "none";

        const dialectIdVal = parseInt(document.getElementById("entryDialectId").value, 10);
        if (!dialectIdVal) {
            feedback.className = "form-feedback error";
            feedback.textContent = "يرجى اختيار اللهجة أو المنطقة.";
            feedback.style.display = "block";
            return;
        }

        const payload = {
            headword: document.getElementById("entryHeadword").value.trim(),
            definitionAr: document.getElementById("entryDefinitionAr").value.trim(),
            glossEn: document.getElementById("entryGlossEn").value.trim() || null,
            tone: document.getElementById("entryTone").value || null,
            dialectId: dialectIdVal,
            exampleText: document.getElementById("entryExampleText").value.trim() || null,
            msaTranslation: document.getElementById("entryMsaTranslation").value.trim() || null,
            createdBy: "community_user"
        };

        submitBtn.disabled = true;
        submitBtn.textContent = "جاري الحفظ...";

        try {
            await createEntry(payload);

            feedback.className = "form-feedback success";
            feedback.textContent = "تم إرسال المصطلح بنجاح! سيظهر في المعجم بعد مراجعته والموافقة عليه.";
            feedback.style.display = "block";

            // Refresh cards & insights
            await loadAndRenderEntries();

            setTimeout(() => {
                closeModal();
            }, 1500);
        } catch (error) {
            feedback.className = "form-feedback error";
            feedback.textContent = `تعذر حفظ المصطلح: ${error.message}`;
            feedback.style.display = "block";
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = "حفظ المصطلح";
        }
    });
}
// --------------------------------------------------------------------------
// 9. Application Lifecycle Entry Point
// --------------------------------------------------------------------------
document.addEventListener("DOMContentLoaded", async () => {
    initTheme();
    initControls();
    initAddWordModal();

    state.dialects = await fetchDialects();

    initMap(state.dialects);
    renderCountryPills(state.dialects);
    populateModalDialects(state.dialects);

    await loadAndRenderEntries();
});