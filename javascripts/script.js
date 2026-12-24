(() => {
    const root = document.documentElement;
    const storageKey = "yelink-settings";
    const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
    const DAY_START = 6;
    const DAY_END = 18;
    let settings = { theme: "time", compact: false };
    let styleScheme = "glass";
    let activeCategory = "all";

    try {
        styleScheme = localStorage.getItem("yelink-style-scheme") || "glass";
    } catch {}
    root.dataset.styleScheme = ["glass", "ink", "sand"].includes(styleScheme) ? styleScheme : "glass";

    document.querySelectorAll("[data-style-scheme]").forEach((button) => {
        button.setAttribute("aria-pressed", String(button.dataset.styleScheme === root.dataset.styleScheme));
    });

    const isDaytime = () => {
        const hour = new Date().getHours();
        return hour >= DAY_START && hour < DAY_END;
    };
    const prefersDark = () => settings.theme === "dark"
        || (settings.theme === "time" && !isDaytime())
        || (settings.theme === "system" && systemDark.matches);

    try {
        const saved = JSON.parse(localStorage.getItem(storageKey));
        if (saved) settings = { ...settings, ...saved };
    } catch {}

    function applySettings() {
        const dark = prefersDark();
        root.dataset.theme = dark ? "dark" : "light";
        root.classList.toggle("compact", settings.compact);

        const themeToggle = document.querySelector("#theme-toggle");
        if (themeToggle) themeToggle.textContent = dark ? "浅色模式" : "深色模式";

        document.querySelectorAll("[data-theme-choice]").forEach((button) => {
            button.setAttribute("aria-pressed", String(button.dataset.themeChoice === settings.theme));
        });
        const compact = document.querySelector("#compact-mode");
        if (compact) compact.checked = settings.compact;
    }

    function saveSettings(message = "设置已保存") {
        try { localStorage.setItem(storageKey, JSON.stringify(settings)); } catch {}
        applySettings();
        const status = document.querySelector("#settings-status");
        if (status) status.textContent = message;
    }

    function filterItems() {
        const input = document.querySelector("#site-search");
        const items = [...document.querySelectorAll("#view-content [data-search-item]")];
        if (!input || !items.length) return;

        const query = input.value.trim().toLowerCase();
        let visible = 0;
        items.forEach((item) => {
            const keywords = `${item.textContent} ${item.dataset.keywords || ""}`.toLowerCase();
            const matchesQuery = keywords.includes(query);
            const matchesCategory = activeCategory === "all" || item.dataset.category === activeCategory;
            item.hidden = !(matchesQuery && matchesCategory);
            if (!item.hidden) visible++;
        });

        const empty = document.querySelector("#view-content [data-search-empty]");
        if (empty) empty.hidden = visible > 0;
    }

    document.addEventListener("click", (event) => {
        if (event.target.closest("#theme-toggle")) {
            settings.theme = root.dataset.theme === "dark" ? "light" : "dark";
            saveSettings();
            return;
        }

        const themeChoice = event.target.closest("[data-theme-choice]");
        if (themeChoice) {
            settings.theme = themeChoice.dataset.themeChoice;
            saveSettings();
            return;
        }

        const styleChoice = event.target.closest("[data-style-scheme]");
        if (styleChoice) {
            styleScheme = styleChoice.dataset.styleScheme;
            root.dataset.styleScheme = styleScheme;
            try { localStorage.setItem("yelink-style-scheme", styleScheme); } catch {}
            document.querySelectorAll("[data-style-scheme]").forEach((button) => {
                button.setAttribute("aria-pressed", String(button === styleChoice));
            });
            return;
        }

        const filter = event.target.closest("[data-filter]");
        if (filter) {
            activeCategory = filter.dataset.filter;
            document.querySelectorAll("[data-filter]").forEach((button) => {
                button.setAttribute("aria-pressed", String(button === filter));
            });
            filterItems();
            return;
        }

        if (event.target.closest("#reset-settings")) {
            settings = { theme: "time", compact: false };
            saveSettings("已恢复默认设置");
        }
    });

    document.addEventListener("change", (event) => {
        if (event.target.id === "compact-mode") {
            settings.compact = event.target.checked;
            saveSettings();
        }
    });

    document.addEventListener("input", (event) => {
        if (event.target.id === "site-search") filterItems();
    });

    const searchForm = document.querySelector("#search-form");
    if (searchForm) {
        searchForm.addEventListener("submit", (event) => {
            event.preventDefault();
            filterItems();
        });
    }

    document.addEventListener("keydown", (event) => {
        const search = document.querySelector("#site-search");
        const isTyping = event.target.matches("input, textarea, select, [contenteditable='true']");
        if (event.key === "/" && !isTyping && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault();
            if (search) search.focus();
        }
        if (search && event.key === "Escape" && document.activeElement === search) {
            search.value = "";
            filterItems();
            search.blur();
        }
    });

    document.addEventListener("yelink:viewchange", () => {
        activeCategory = "all";
        const search = document.querySelector("#site-search");
        if (search) search.value = "";
        applySettings();
        filterItems();
    });

    systemDark.addEventListener("change", () => {
        if (settings.theme === "system") applySettings();
    });

    const PIXEL_DIGITS = {
        "0": ["111", "101", "101", "101", "111"],
        "1": ["010", "110", "010", "010", "111"],
        "2": ["111", "001", "111", "100", "111"],
        "3": ["111", "001", "111", "001", "111"],
        "4": ["101", "101", "111", "001", "001"],
        "5": ["111", "100", "111", "001", "111"],
        "6": ["111", "100", "111", "101", "111"],
        "7": ["111", "001", "001", "010", "010"],
        "8": ["111", "101", "111", "101", "111"],
        "9": ["111", "101", "111", "001", "111"],
        ":": ["0", "1", "0", "1", "0"]
    };
    let clockText = "";

    function renderClock(text) {
        const digits = document.querySelector("#pixel-digits");
        if (!digits) return;
        digits.innerHTML = text.split("").map((char) => {
            const pattern = PIXEL_DIGITS[char];
            if (!pattern) return "";
            const cells = pattern.map((row) => row.split("").map((bit) => `<span${bit === "1" ? ' class="on"' : ""}></span>`).join("")).join("");
            return `<span class="pixel-digit${pattern[0].length === 1 ? " pixel-separator" : ""}">${cells}</span>`;
        }).join("");
    }

    function updateClock() {
        const now = new Date();
        const text = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

        if (text !== clockText) {
            clockText = text;
            renderClock(text);
            const greeting = document.querySelector("#greeting");
            if (greeting) {
                const hour = now.getHours();
                greeting.textContent = hour < 12 ? "上午好" : hour < 18 ? "下午好" : "晚上好";
            }
        }

        const clock = document.querySelector("#pixel-clock");
        if (clock) {
            clock.setAttribute("aria-label", `当前时间 ${text}`);
            const caption = document.querySelector("#clock-caption");
            if (caption) caption.textContent = `${isDaytime() ? "日间模式" : "夜间模式"} · 按时间自动切换`;
        }

        if (settings.theme === "time") {
            const dark = prefersDark();
            if (root.dataset.theme !== (dark ? "dark" : "light")) applySettings();
        }
    }

    const currentDate = document.querySelector("#current-date");
    if (currentDate) {
        currentDate.textContent = new Intl.DateTimeFormat("zh-CN", {
            month: "long", day: "numeric", weekday: "long"
        }).format(new Date());
    }
    const currentYear = document.querySelector("#current-year");
    if (currentYear) currentYear.textContent = new Date().getFullYear();
    applySettings();
    updateClock();
    setInterval(updateClock, 1000);
})();
