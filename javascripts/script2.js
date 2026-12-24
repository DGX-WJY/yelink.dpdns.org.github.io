(() => {
    const routes = {
        home: { file: "Home", title: "首页" },
        links: { file: "Links", title: "网址导航" },
        blogs: { file: "Blogs", title: "博客" },
        about: { file: "About", title: "关于我们" },
        settings: { file: "Settings", title: "设置" }
    };
    const data = {
        categories: window.YELINK_LINK_CATEGORIES || [],
        links: window.YELINK_LINKS || []

    };
    const container = document.querySelector("#view-content");
    let requestId = 0;
    const routerScript = [...document.scripts].find((script) => /(?:^|\/)script2\.js(?:$|\?)/.test(script.src));
    const appBaseUrl = routerScript ? new URL("../", routerScript.src) : new URL("./", location.href);
    const appIndexUrl = new URL("index.html", appBaseUrl);

    const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[char]));
    const linkTemplate = (link) => {
        return `<a class="link-card" data-search-item data-category="${escapeHtml(link.category)}" data-keywords="${escapeHtml(link.keywords)}" href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">`;
    };
    const linkCardTemplate = (link) => {
        return `            <span class="link-mark" aria-hidden="true">${escapeHtml(link.mark)}</span>
                <div class="link-info">
                    <h3>${escapeHtml(link.name)}</h3>
                    <p class="link-desc">${escapeHtml(link.desc)}</p>
                </div>  `;
    };

    const categoryName = (id) => (data.categories.find((item) => item.id === id) || {}).name || id;
    const featuredLinks = data.links.filter((link) => link.featured);

    function cardTemplate(link) {
        return `
            <a class="link-card" data-search-item data-category="${escapeHtml(link.category)}" data-keywords="${escapeHtml(link.keywords)}" href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">
                <span class="link-mark" aria-hidden="true">${escapeHtml(link.mark)}</span>
                <div class="link-info">
                    <h3>${escapeHtml(link.name)}</h3>
                    <p>${escapeHtml(link.desc)}</p>
                </div>
                <span class="link-category">${escapeHtml(categoryName(link.category))}</span>
            </a>`;
    }

    function renderLinks(target) {
        const list = target.dataset.render === "featured" ? featuredLinks : data.links;
        target.innerHTML = list.map(cardTemplate).join("");
    }

    function renderFilters(target) {
        target.innerHTML = [{ id: "all", name: "全部" }, ...data.categories]
            .map((category) => `<button type="button" data-filter="${escapeHtml(category.id)}" aria-pressed="${category.id === "all"}">${escapeHtml(category.name)}</button>`)
            .join("");
    }

    function renderPageData() {
        container.querySelectorAll("[data-render]").forEach((target) => {
            if (target.dataset.render === "filters") renderFilters(target);
            else renderLinks(target);
        });
    }

    function renderLanding() {
        document.querySelectorAll("[data-stat]").forEach((node) => {
            node.textContent = node.dataset.stat === "categories" ? data.categories.length : data.links.length;
        });

        const quick = document.querySelector("[data-quick-links]");
        if (quick) {
            quick.innerHTML = data.links.filter((link) => link.quick).map((link) => `
                <a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">
                    <strong>${escapeHtml(link.name)}</strong>
                    <span>${escapeHtml(link.short || link.desc)}</span>
                </a>`).join("");
        }
    }

    const scriptPromises = new Map();
    function loadScript(src) {
        if (scriptPromises.has(src)) return scriptPromises.get(src);
        const promise = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = src;
            script.onload = resolve;
            script.onerror = () => reject(new Error(`无法加载组件：${src}`));
            document.head.appendChild(script);
        });
        scriptPromises.set(src, promise);
        return promise;
    }

    async function openBlogDocument(post) {
        const output = document.querySelector("#blog-view-output");
        const title = document.querySelector("#blog-view-title");
        if (!output || !title) return;
        title.textContent = post.name;
        output.className = "";
        output.innerHTML = '<p class="document-status">正在加载文档…</p>';
        const format = (post.format || post.url.split(".").pop()).toLowerCase();
        const url = new URL(post.url, appBaseUrl).href;
        try {
            if (format === "pdf") {
                output.innerHTML = `<iframe class="document-frame" title="${escapeHtml(post.name)}" src="${escapeHtml(url)}"></iframe>`;
            } else if (format === "md" || format === "markdown") {
                await loadScript("https://cdn.jsdelivr.net/npm/marked@12.0.0/marked.min.js");
                const response = await fetch(url);
                if (!response.ok) throw new Error("Markdown 文件读取失败");
                output.className = "document-markdown";
                output.innerHTML = window.marked.parse(await response.text());
            } else if (format === "docx") {
                await loadScript("https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js");
                const response = await fetch(url);
                if (!response.ok) throw new Error("DOCX 文件读取失败");
                const result = await window.mammoth.convertToHtml({ arrayBuffer: await response.arrayBuffer() });
                output.className = "document-markdown";
                output.innerHTML = result.value;
            } else if (format === "pptx") {
                await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js");
                const response = await fetch(url);
                if (!response.ok) throw new Error("PPTX 文件读取失败");
                const zip = await window.JSZip.loadAsync(await response.arrayBuffer());
                const slides = Object.keys(zip.files)
                    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
                    .sort((a, b) => Number(a.match(/slide(\d+)/i)[1]) - Number(b.match(/slide(\d+)/i)[1]));
                const rendered = [];
                for (const file of slides) {
                    const xml = await zip.file(file).async("text");
                    const doc = new DOMParser().parseFromString(xml, "application/xml");
                    rendered.push([...doc.getElementsByTagNameNS("*", "t")].map((node) => node.textContent.trim()).filter(Boolean));
                }
                output.className = "document-slides";
                output.innerHTML = rendered.map((texts, index) => `
                    <article class="document-slide"><h4>幻灯片 ${index + 1}</h4>${texts.map((text) => `<p>${escapeHtml(text)}</p>`).join("")}</article>`).join("");
            } else {
                throw new Error(`暂不支持的文档格式：${format}`);
            }
        } catch (error) {
            output.innerHTML = `<p class="document-status">${escapeHtml(error.message || "文档加载失败")}</p>`;
        }
        setupReaderPagination();
    }

    function setupReaderPagination() {
        const output = document.querySelector("#blog-view-output");
        const prev = document.querySelector("#reader-prev");
        const next = document.querySelector("#reader-next");
        const pageInput = document.querySelector("#reader-page");
        const pageCount = document.querySelector("#reader-page-count");
        if (!output || !prev || !next || !pageInput || !pageCount) return;
        if (output.querySelector("iframe")) {
            pageInput.value = "1";
            pageCount.textContent = "/ 1";
            prev.disabled = true;
            next.disabled = true;
            return;
        }
        const blocks = [...output.children];
        if (!blocks.length) {
            pageCount.textContent = "/ 1";
            prev.disabled = next.disabled = true;
            return;
        }
        const size = blocks.length > 12 ? 4 : blocks.length;
        const pages = [];
        for (let i = 0; i < blocks.length; i += size) pages.push(blocks.slice(i, i + size));
        let current = 0;
        const render = () => {
            output.innerHTML = "";
            (pages[current] || []).forEach((block) => output.appendChild(block));
            pageInput.value = String(current + 1);
            pageInput.max = String(pages.length);
            pageCount.textContent = `/ ${pages.length}`;
            prev.disabled = current === 0;
            next.disabled = current >= pages.length - 1;
        };
        prev.onclick = () => { if (current > 0) { current--; render(); } };
        next.onclick = () => { if (current < pages.length - 1) { current++; render(); } };
        pageInput.onchange = () => {
            const requested = Number(pageInput.value);
            current = Math.max(0, Math.min(pages.length - 1, requested - 1));
            render();
        };
        render();
    }

    function initBlogView() {
        const blogs = [...(window.YELINK_BLOGS || [])].sort((a, b) => b.date.localeCompare(a.date));
        const categories = window.YELINK_BLOG_CATEGORIES || [];
        const filters = document.querySelector("#blog-view-filters");
        if (!filters) return;
        filters.innerHTML = [{ id: "all", name: "全部" }, ...categories]
            .map((category) => `<button type="button" data-filter="${escapeHtml(category.id)}" aria-pressed="${category.id === "all"}">${escapeHtml(category.name)}</button>`).join("");
        let mode = "month";
        let timelineIndex = 0;

        const renderTimeline = () => {
            const query = (document.querySelector("#blog-view-search")?.value || "").trim().toLowerCase();
            const active = filters.querySelector("[aria-pressed='true']")?.dataset.filter || "all";
            const filtered = blogs.filter((blog) => {
                const text = `${blog.name} ${blog.desc} ${(blog.tags || []).join(" ")} ${blog.keywords || ""}`.toLowerCase();
                return text.includes(query) && (active === "all" || blog.category === active);
            });
            const groups = new Map();
            filtered.forEach((blog) => {
                const [year, month] = blog.date.split("-");
                const key = mode === "year" ? year : `${year}-${month}`;
                if (!groups.has(key)) groups.set(key, { year, month, blogs: [] });
                groups.get(key).blogs.push(blog);
            });
            const groupEntries = [...groups.entries()];
            timelineIndex = Math.max(0, Math.min(timelineIndex, groupEntries.length - 1));
            const visible = groupEntries.length ? [groupEntries[timelineIndex]] : [];
            document.querySelector("#blog-view-timeline").innerHTML = visible.map(([key, group]) => `
                <details class="timeline-group" open>
                    <summary><time datetime="${escapeHtml(key)}">${mode === "year" ? `${escapeHtml(group.year)}年` : `${escapeHtml(group.year)}年${escapeHtml(Number(group.month))}月`}</time><span>${group.blogs.length} 篇</span></summary>
                    <div class="timeline-list">
                        ${group.blogs.map((blog) => `
                            <article class="timeline-card">
                                <button class="timeline-node" type="button" data-blog-name="${escapeHtml(blog.name)}">
                                    <span class="timeline-dot" aria-hidden="true"></span>
                                    <time datetime="${escapeHtml(blog.date)}">${escapeHtml(blog.date.slice(5).replace("-", "/"))}</time>
                                    <strong>${escapeHtml(blog.name)}</strong>
                                </button>
                            </article>`).join("")}
                    </div>
                </details>`).join("");
            const pagination = document.querySelector("#blog-timeline-pagination");
            if (pagination) {
                pagination.hidden = groupEntries.length === 0;
                const label = pagination.querySelector("[data-timeline-label]");
                const prev = pagination.querySelector("[data-timeline-prev]");
                const next = pagination.querySelector("[data-timeline-next]");
                if (label) label.textContent = visible.length ? (mode === "year" ? `${visible[0][1].year}年` : `${visible[0][1].year}年${Number(visible[0][1].month)}月`) : "";
                if (prev) prev.disabled = timelineIndex <= 0;
                if (next) next.disabled = timelineIndex >= groupEntries.length - 1;
            }
        };

        filters.addEventListener("click", (event) => {
            const button = event.target.closest("[data-filter]");
            if (!button) return;
            filters.querySelectorAll("[data-filter]").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
            renderTimeline();
        });
        document.querySelector("#blog-view-search").addEventListener("input", renderTimeline);
        document.querySelector("[data-timeline-prev]").addEventListener("click", () => {
            timelineIndex = Math.max(0, timelineIndex - 1);
            renderTimeline();
        });
        document.querySelector("[data-timeline-next]").addEventListener("click", () => {
            timelineIndex += 1;
            renderTimeline();
        });
        document.querySelectorAll("[data-timeline-mode]").forEach((button) => {
            button.addEventListener("click", () => {
                mode = button.dataset.timelineMode;
                timelineIndex = 0;
                document.querySelectorAll("[data-timeline-mode]").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
                renderTimeline();
            });
        });
        document.querySelector("#blog-view-timeline").addEventListener("click", (event) => {
            const node = event.target.closest("[data-blog-name]");
            if (node) openBlogDocument(blogs.find((blog) => blog.name === node.dataset.blogName));
        });
        let recommendIndex = 0;
        const recommendContainer = document.querySelector("#blog-view-recommendations");
        const renderRecommendations = () => {
            const pages = [];
            for (let i = 0; i < blogs.length; i += 3) pages.push(blogs.slice(i, i + 3));
            recommendIndex = Math.max(0, Math.min(recommendIndex, pages.length - 1));
            recommendContainer.innerHTML = (pages[recommendIndex] || []).map((blog) => `
                <button class="recommendation-card" type="button" data-blog-name="${escapeHtml(blog.name)}">
                    <span class="recommendation-date">${escapeHtml(blog.date)}</span>
                    <strong>${escapeHtml(blog.name)}</strong>
                    <span>${escapeHtml(blog.desc)}</span>
                </button>`).join("");
            const pagination = document.querySelector("#blog-recommend-pagination");
            if (pagination) {
                pagination.hidden = pages.length <= 1;
                pagination.querySelector("[data-recommend-label]").textContent = `${recommendIndex + 1} / ${pages.length}`;
                pagination.querySelector("[data-recommend-prev]").disabled = recommendIndex === 0;
                pagination.querySelector("[data-recommend-next]").disabled = recommendIndex >= pages.length - 1;
            }
        };
        document.querySelector("[data-recommend-prev]").addEventListener("click", () => {
            recommendIndex = Math.max(0, recommendIndex - 1);
            renderRecommendations();
        });
        document.querySelector("[data-recommend-next]").addEventListener("click", () => {
            recommendIndex += 1;
            renderRecommendations();
        });
        document.querySelector("#blog-view-recommendations").addEventListener("click", (event) => {
            const card = event.target.closest("[data-blog-name]");
            if (card) openBlogDocument(blogs.find((blog) => blog.name === card.dataset.blogName));
        });
        renderRecommendations();
        renderTimeline();
    }

    function routeFromLocation() {
        const fallbackPath = new URLSearchParams(location.search).get("__yelink_path");
        const queryRoute = new URLSearchParams(location.search).get("route");
        if (queryRoute && routes[queryRoute]) return queryRoute;
        const path = fallbackPath || location.pathname;
        const parts = decodeURIComponent(path).split("/").filter(Boolean);
        const indexPosition = parts.findIndex((part) => part.toLowerCase() === "index.html");
        const segment = indexPosition >= 0
            ? parts[indexPosition + 1]
            : parts[parts.length - 1];
        if (!segment || segment.toLowerCase() === "index.html") return "home";
        return routes[segment.toLowerCase()] ? segment.toLowerCase() : "home";
    }

    function routeUrl(routeName) {
        const url = new URL(appIndexUrl.href);
        url.searchParams.set("route", routeName);
        url.hash = "";
        url.pathname = appIndexUrl.pathname;
        return url;
    }

    function canonicalizeRouteLinks() {
        document.querySelectorAll("[data-route]").forEach((link) => {
            const routeName = link.dataset.route;
            if (routes[routeName]) {
                link.setAttribute("href", `${routeUrl(routeName).pathname}${routeUrl(routeName).search}`);
            }
        });
    }

    async function renderView(routeName = routeFromLocation()) {
        const route = routes[routeName] ? routes[routeName] : routes.home;
        const currentRequest = ++requestId;
        document.body.dataset.pageRoute = routes[routeName] ? routeName : "home";
        const isBlog = (routes[routeName] ? routeName : "home") === "blogs";
        const timelinePanel = document.querySelector("#blog-timeline-panel");
        const recommendPanel = document.querySelector("#blog-recommend-panel");
        if (timelinePanel) timelinePanel.hidden = !isBlog;
        if (recommendPanel) recommendPanel.hidden = !isBlog;

        document.querySelectorAll("[data-route]").forEach((link) => {
            if (link.dataset.route === (routes[routeName] ? routeName : "home")) link.setAttribute("aria-current", "page");
            else link.removeAttribute("aria-current");
        });
        container.setAttribute("aria-busy", "true");

        try {
            const response = await fetch(new URL(`view/${route.file}.html`, appBaseUrl));
            if (!response.ok) throw new Error("页面加载失败");
            const html = await response.text();
            if (currentRequest !== requestId) return;
            container.innerHTML = html;
            renderPageData();
            if (routeName === "blogs") initBlogView();
            document.title = `${route.title} · YELINK`;
        } catch {
            if (currentRequest !== requestId) return;
            container.innerHTML = `
                <div class="view-header">
                    <h2>页面暂时无法加载</h2>
                    <p>请通过本地服务器打开项目，或检查网络后重试。</p>
                </div>
                <a class="text-link" href="${routeUrl("home").pathname}" data-route="home">返回首页</a>`;
        } finally {
            if (currentRequest === requestId) {
                container.removeAttribute("aria-busy");
                document.dispatchEvent(new CustomEvent("yelink:viewchange"));
            }
        }
    }

    function navigate(routeName) {
        if (!routes[routeName]) routeName = "home";
        const url = routeUrl(routeName);
        if (`${location.pathname}${location.search}${location.hash}` !== `${url.pathname}${url.search}${url.hash}`) {
            history.pushState({ route: routeName }, "", `${url.pathname}${url.search}`);
        }
        renderView(routeName);
        requestAnimationFrame(() => {
            const nav = document.querySelector(".main-nav");
            if (nav) {
                const navTop = nav.getBoundingClientRect().top + window.scrollY;
                window.scrollTo({ top: Math.max(0, navTop), behavior: "smooth" });
            } else {
                window.scrollTo({ top: 0, behavior: "smooth" });
            }
        });
    }

    document.addEventListener("click", (event) => {
        const link = event.target.closest("[data-route]");
        if (link && !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
            event.preventDefault();
            navigate(link.dataset.route);
            return;
        }
    });
    window.addEventListener("popstate", () => renderView(routeFromLocation()));

    const fallbackPath = new URLSearchParams(location.search).get("__yelink_path");
    if (fallbackPath) {
        const routeMatch = fallbackPath.match(/\/([^/]+)\/?$/);
        const routeName = routeMatch && routes[routeMatch[1]] ? routeMatch[1] : "home";
        history.replaceState({ route: routeName }, "", routeUrl(routeName).pathname);
    }

    canonicalizeRouteLinks();
    renderLanding();
    renderView();
})();
