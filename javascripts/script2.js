(() => {
    const routes = {
        home: { file: "Home", title: "首页" },
        links: { file: "Links", title: "网址导航" },
        about: { file: "About", title: "关于我们" },
        settings: { file: "Settings", title: "设置" },
        blog:{ file: "Blogs", title: "博客" }
    };
    const data = window.YELINK_DATA || { categories: [], links: [], blog:[] };
    const container = document.querySelector("#view-content");
    let requestId = 0;

    const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[char]));

    const categoryName = (id) => (data.categories.find((item) => item.id === id) || {}).name || id;
    const featuredLinks = data.links.filter((link) => link.featured);
    const featuredBlogs = data.blogs.filter((blog) => blog.featured);
    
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
    
    function cardTemplate(blog) {
        return `
            <a class="link-card" data-search-item data-category="${escapeHtml(blog.category)}" data-keywords="${escapeHtml(blog.keywords)}" href="${escapeHtml(blog.url)}" target="_blank" rel="noopener noreferrer">
                <span class="link-mark" aria-hidden="true">${escapeHtml(blog.mark)}</span>
                <div class="link-info">
                    <h3>${escapeHtml(blog.name)}</h3>
                    <p>${escapeHtml(blog.desc)}</p>
                </div>
                <span class="link-category">${escapeHtml(categoryName(blog.category))}</span>
            </a>`;
    }
    
    function renderLinks(target) {
        const list = target.dataset.render === "featured" ? featuredLinks : data.links;
        target.innerHTML = list.map(cardTemplate).join("");
    }
    
    function renderBlogs(target) {
        const list = target.dataset.render === "featured" ? featuredBlogs : data.blogs;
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
    function renderPageData() {
        container.querySelectorAll("[data-render]").forEach((target) => {
            if (target.dataset.render === "filters") renderFilters(target);
            else renderBlogs(target);
        });
    }
    
    function renderLanding() {
        document.querySelectorAll("[data-stat]").forEach((node) => {
            node.textContent = node.dataset.stat === "categories" ? data.categories.length : data.links.length;
            node.textContent = node.dataset.stat === "categories" ? data.categories.length : data.blogs.length;
        });

        const quick = document.querySelector("[data-quick-links]");
        if (quick) {
            quick.innerHTML = data.links.filter((link) => link.quick).map((link) => `
                <a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">
                    <strong>${escapeHtml(link.name)}</strong>
                    <span>${escapeHtml(link.short || link.desc)}</span>
                </a>`).join("");
        },
            quick.innerHTML = data.blogs.filter((blog) => blog.quick).map((blog) => `
                <a href="${escapeHtml(blog.url)}" target="_blank" rel="noopener noreferrer">
                    <strong>${escapeHtml(blog.name)}</strong>
                    <span>${escapeHtml(blog.short || blog.desc)}</span>
                </a>`).join("");
        }
    }

    async function renderView() {
        const requested = location.hash.slice(1) || "home";
        const routeName = routes[requested] ? requested : "home";
        const route = routes[routeName];
        const currentRequest = ++requestId;

        document.querySelectorAll("[data-route]").forEach((link) => {
            if (link.dataset.route === routeName) link.setAttribute("aria-current", "page");
            else link.removeAttribute("aria-current");
        },
        document.querySelectorAll("[data-route]").forEach((blog) => {
            if (blog.dataset.route === routeName) blog.setAttribute("aria-current", "page");
            else blog.removeAttribute("aria-current");
        });
        container.setAttribute("aria-busy", "true");

        try {
            const response = await fetch(`./view/${route.file}.html`);
            if (!response.ok) throw new Error("页面加载失败");
            const html = await response.text();
            if (currentRequest !== requestId) return;
            container.innerHTML = html;
            renderPageData();
            document.title = `${route.title} · YELINK`;
        } catch {
            if (currentRequest !== requestId) return;
            container.innerHTML = `
                <div class="view-header">
                    <h2>页面暂时无法加载</h2>
                    <p>请通过本地服务器打开项目，或检查网络后重试。</p>
                </div>
                <a class="text-link" href="#home">返回首页</a>`;
        } finally {
            if (currentRequest === requestId) {
                container.removeAttribute("aria-busy");
                document.dispatchEvent(new CustomEvent("yelink:viewchange"));
            }
        }
    }

    renderLanding();
    window.addEventListener("hashchange", renderView);
    renderView();
})();
