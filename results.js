// --- SETUP ---
const params = new URLSearchParams(window.location.search);
let query = params.get("q") || "";

const resultsDiv = document.getElementById("results");
const queryText = document.getElementById("queryText");
const paginationDiv = document.getElementById("pagination");

// Top search bar
const topSearchInput = document.getElementById("topSearchInput");
const topSearchForm = document.getElementById("topSearchForm");

// Tabs
const tabs = document.querySelectorAll(".tab");
let activeTab = "web";

// Pagination state
let currentPage = 1;
const RESULTS_PER_PAGE = 10;   // web
const IMAGES_PER_PAGE = 20;    // images

// Pre-fill search
topSearchInput.value = query;
queryText.textContent = "";

// --- SHUTTERSHADE PRIORITY RESULTS ---
const shutterShadeResults = [
    { title: "ShutterShade Studios (Official Website)", url: "https://shuttershadestudios.com/", desc: "Official home of ShutterShade Studios, creators of games and films." },
    { title: "ShutterShade Studios (YouTube)", url: "https://www.youtube.com/@ShutterShadeStudios", desc: "Main YouTube channel for ShutterShade Studios." },
    { title: "ShutterShade Films (YouTube)", url: "https://www.youtube.com/@ShutterShade-Films", desc: "Old film branch of ShutterShade Studios." },
    { title: "ShutterShade Studios (Roblox Group)", url: "https://www.roblox.com/communities/36013916/ShutterShade-Studios#!/about", desc: "Official Roblox group for ShutterShade Studios." },
    { title: "Classic Sandbox (Roblox Game)", url: "https://www.roblox.com/games/133429802296967/Classic-Sandbox", desc: "Sandbox game developed by ShutterShade Studios." }
];

// --- QUERY DETECTION ---
function isShutterShadeQuery(q) {
    const text = q.toLowerCase();
    return text.includes("shuttershade") || text === "sss" || text.includes("shutter shade");
}

// --- TOP SEARCH SUBMIT ---
topSearchForm.addEventListener("submit", e => {
    e.preventDefault();
    const newQuery = topSearchInput.value.trim();
    if (!newQuery) return;
    window.location.href = `results.html?q=${encodeURIComponent(newQuery)}`;
});

// --- TAB SWITCHING ---
tabs.forEach(tab => {
    tab.addEventListener("click", () => {
        tabs.forEach(t => t.classList.remove("active"));
        tab.classList.add("active");
        activeTab = tab.dataset.tab;
        currentPage = 1;
        renderTab();
    });
});

// --- INITIAL LOAD ---
renderTab();

// --- TAB RENDER ---
function renderTab() {
    resultsDiv.innerHTML = "";
    paginationDiv.innerHTML = "";

    if (activeTab === "web") {
        fetchGoogleSearch(query, currentPage);
    } else {
        fetchGoogleImages(query, currentPage).catch(() => { resultsDiv.innerHTML = "<p>Failed to fetch images.</p>"; });
    }
}

// --- SEARCH PROVIDERS (Google -> Brave (optional) -> Wikipedia / Openverse) ---
const API_KEY = "AIzaSyDmegfkx8BlF58Z0Sr8zKakDy6Nui8ZFmk";
const CX = "d62e24b5e35eb494e";
const BRAVE_KEY = "";   // optional backup: paste a Brave Search API key here

const googleUp = () => Date.now() > Number(localStorage.getItem("googleDownUntil") || 0);
const googleDown = () => localStorage.setItem("googleDownUntil", Date.now() + 60 * 60 * 1000); // retry in 1h

const plain = html => new DOMParser().parseFromString(html || "", "text/html").body.textContent;

async function googleCall(extra) {
    const url = `https://www.googleapis.com/customsearch/v1?key=${API_KEY}&cx=${CX}&${extra}`;
    const data = await (await fetch(url)).json();
    if (data.error) {
        if ([429, 403].includes(data.error.code)) googleDown();   // quota used up
        throw new Error(data.error.message);
    }
    return data;
}

async function getWebResults(term, page) {
    const q = encodeURIComponent(term);

    if (googleUp()) {
        try {
            const data = await googleCall(`q=${q}&start=${(page - 1) * RESULTS_PER_PAGE + 1}`);
            return {
                items: (data.items || []).map(i => ({ title: i.title, link: i.link, snippet: i.snippet })),
                total: Number(data.searchInformation?.totalResults || 0),
                source: "Google"
            };
        } catch (e) { console.warn("Google failed:", e.message); }
    }

    if (BRAVE_KEY) {
        try {
            const res = await fetch(
                `https://api.search.brave.com/res/v1/web/search?q=${q}&count=10&offset=${page - 1}`,
                { headers: { "X-Subscription-Token": BRAVE_KEY, "Accept": "application/json" } });
            const data = await res.json();
            if (data.web?.results) return {
                items: data.web.results.map(r => ({ title: plain(r.title), link: r.url, snippet: plain(r.description) })),
                total: 100,
                source: "Brave"
            };
        } catch (e) { console.warn("Brave failed:", e.message); }
    }

    // Unlimited last resort (Wikipedia articles only)
    const res = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}` +
        `&srlimit=10&sroffset=${(page - 1) * 10}&format=json&origin=*`);
    const data = await res.json();
    return {
        items: (data.query?.search || []).map(r => ({
            title: r.title + " - Wikipedia",
            link: "https://en.wikipedia.org/?curid=" + r.pageid,
            snippet: plain(r.snippet)
        })),
        total: data.query?.searchinfo?.totalhits || 0,
        source: "Wikipedia"
    };
}

async function getImageResults(term, page) {
    const q = encodeURIComponent(term);

    if (googleUp()) {
        try {
            const calls = Array.from({ length: IMAGES_PER_PAGE / 10 }, (_, i) =>
                googleCall(`q=${q}&searchType=image&num=10&safe=active&start=${(page - 1) * IMAGES_PER_PAGE + i * 10 + 1}`));
            const responses = await Promise.all(calls);
            return {
                items: responses.flatMap(r => r.items || []),
                total: Number(responses[0].searchInformation?.totalResults || 0),
                source: "Google"
            };
        } catch (e) { console.warn("Google images failed:", e.message); }
    }

    // Unlimited backup: Openverse (openly licensed images)
    const res = await fetch(`https://api.openverse.org/v1/images/?q=${q}&page_size=${IMAGES_PER_PAGE}&page=${page}`);
    const data = await res.json();
    const items = (data.results || []).map(r => {
        let host = "";
        try { host = new URL(r.foreign_landing_url).hostname.replace(/^www\./, ""); } catch {}
        return {
            title: r.title || "",
            link: r.url,
            displayLink: host || r.source || "",
            image: {
                thumbnailLink: r.thumbnail || r.url,
                thumbnailWidth: r.width || 150,
                thumbnailHeight: r.height || 150,
                contextLink: r.foreign_landing_url || r.url
            }
        };
    });
    return { items, total: data.result_count || 0, source: "Openverse" };
}

// --- WEB TAB ---
async function fetchGoogleSearch(searchTerm, page) {
    try {
        const { items, total, source } = await getWebResults(searchTerm, page);
        renderGoogleResults({ items });
        const note = source === "Google" ? "" : ` · backup results from ${source}`;
        queryText.textContent = total ? `About ${total.toLocaleString()} results${note}` : `Results${note}`;
        renderPagination(total);
    } catch {
        resultsDiv.innerHTML = "<p>Failed to fetch results.</p>";
    }
}

// --- RENDER GOOGLE RESULTS ---
function renderGoogleResults(data) {
    resultsDiv.innerHTML = "";

    if (isShutterShadeQuery(query) && currentPage === 1) {
        shutterShadeResults.forEach(r => renderResult(r.title, r.url, r.desc));
    }

    if (data.items) {
        data.items.forEach(item => {
            renderResult(item.title, item.link, item.snippet);
        });
    }
}

// --- RESULT CARD ---
function renderResult(title, url, desc) {
    let host = url, path = "";
    try {
        const u = new URL(url);
        host = u.hostname.replace(/^www\./, "");
        path = (u.pathname + u.search).replace(/^\/$/, "").replace(/\//g, " › ").trim();
    } catch {}

    const div = document.createElement("div");
    div.className = "result";

    const site = document.createElement("div");
    site.className = "result-site";
    const icon = document.createElement("img");
    icon.src = `https://www.google.com/s2/favicons?domain=${host}&sz=64`;
    icon.alt = "";
    const info = document.createElement("div");
    const h = document.createElement("div"); h.className = "host"; h.textContent = host;
    const p = document.createElement("div"); p.className = "path"; p.textContent = host + path;
    info.append(h, p);
    site.append(icon, info);

    const a = document.createElement("a");
    a.className = "title";
    a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
    a.textContent = title;

    const d = document.createElement("p");
    d.textContent = desc || "";

    div.append(site, a, d);
    resultsDiv.appendChild(div);
}

// --- GOOGLE IMAGE SEARCH (justified rows, full-res with thumbnail fallback) ---
async function fetchGoogleImages(searchTerm, page) {
    resultsDiv.innerHTML = `<div class="image-grid" id="imageGrid"></div>`;
    const imageGrid = document.getElementById("imageGrid");

    const { items, total, source } = await getImageResults(searchTerm, page);
    queryText.textContent = source === "Google" ? "" : `Backup results from ${source}`;
    if (!items.length) {
        resultsDiv.innerHTML = "<p>No images found.</p>";
        return;
    }

    imageItems = items.map(item => {
        const w = item.image.thumbnailWidth || 150;
        const h = item.image.thumbnailHeight || 150;
        return { item, ratio: Math.min(Math.max(w / h, 0.5), 2.5) };
    });
    layoutImages();

    renderPagination(total);
}

// --- JUSTIFIED ROW LAYOUT (sizes are set inline, so nothing can overflow) ---
let imageItems = [];

function makeImageBox(o, w, h) {
    const item = o.item;
    const box = document.createElement("div");
    box.className = "img-box";
    box.style.width = Math.floor(w) + "px";

    const thumb = document.createElement("div");
    thumb.className = "img-thumb";
    thumb.style.height = Math.floor(h) + "px";

    const img = document.createElement("img");
    img.alt = item.title;
    img.loading = "lazy";
    img.src = item.link;                       // sharp, full-res
    img.onerror = () => {                      // hotlink blocked? use thumbnail
        img.onerror = null;
        img.src = item.image.thumbnailLink;
    };
    thumb.appendChild(img);

    const src = document.createElement("div");
    src.className = "img-source";
    src.textContent = item.displayLink || "";
    const txt = document.createElement("div");
    txt.className = "img-text";
    txt.textContent = item.title || "";

    box.append(thumb, src, txt);
    box.onclick = () => openOverlay(item);
    return box;
}

function layoutImages() {
    const grid = document.getElementById("imageGrid");
    if (!grid || !imageItems.length) return;
    const W = grid.clientWidth;
    const GAP = 8;
    const TARGET = window.innerWidth < 700 ? 130 : 200;
    grid.innerHTML = "";

    let row = [], sum = 0;
    const flush = last => {
        if (!row.length) return;
        const fit = (W - GAP * (row.length - 1)) / sum;
        const h = last ? Math.min(fit, TARGET) : fit;   // last row keeps normal size
        const r = document.createElement("div");
        r.className = "img-row";
        row.forEach(o => r.appendChild(makeImageBox(o, o.ratio * h, h)));
        grid.appendChild(r);
        row = []; sum = 0;
    };
    imageItems.forEach(o => {
        row.push(o); sum += o.ratio;
        if (sum * TARGET + GAP * (row.length - 1) >= W) flush(false);
    });
    flush(true);
}

let resizeTimer;
window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (activeTab === "images") layoutImages(); }, 150);
});

let currentItem = null;
function openOverlay(item) {
    currentItem = item;
    overlayImg.src = item.link;
    overlayImg.onerror = () => { overlayImg.onerror = null; overlayImg.src = item.image.thumbnailLink; };
    document.getElementById("overlayTitle").textContent = item.title || "";
    const visit = document.getElementById("overlayVisit");
    visit.href = item.image.contextLink || item.link;
    visit.textContent = "🌐 Visit " + (item.displayLink || "page");
    document.getElementById("overlayOpen").href = item.link;
    overlay.style.display = "flex";
}

// --- PAGINATION ---
function renderPagination(totalResults) {
    paginationDiv.innerHTML = "";

    const perPage =
        activeTab === "images" ? IMAGES_PER_PAGE : RESULTS_PER_PAGE;

    const totalPages = Math.min(
        Math.ceil(totalResults / perPage),
        10
    );

    for (let i = 1; i <= totalPages; i++) {
        const btn = document.createElement("button");
        btn.textContent = i;
        btn.className = "page-btn" + (i === currentPage ? " active" : "");

        btn.onclick = () => {
            currentPage = i;
            renderTab();
            window.scrollTo({ top: 0, behavior: "smooth" });
        };

        paginationDiv.appendChild(btn);
    }
}

// --- DARK/LIGHT MODE ---
const themeBtn = document.getElementById("themeToggle");

if (localStorage.getItem("theme") === "dark") {
    document.body.classList.add("dark-mode");
    themeBtn.textContent = "☀️ Light Mode";
}

themeBtn.addEventListener("click", () => {
    document.body.classList.toggle("dark-mode");
    localStorage.setItem(
        "theme",
        document.body.classList.contains("dark-mode") ? "dark" : "light"
    );
    themeBtn.textContent =
        document.body.classList.contains("dark-mode")
            ? "☀️ Light Mode"
            : "🌙 Dark Mode";
});

// --- IMAGE OVERLAY ---
const overlay = document.getElementById("imageOverlay");
const overlayImg = document.getElementById("overlayImage");
document.getElementById("overlayClose").onclick = () => overlay.style.display = "none";
overlay.addEventListener("click", e => { if (e.target === overlay) overlay.style.display = "none"; });
document.addEventListener("keydown", e => { if (e.key === "Escape") overlay.style.display = "none"; });

// --- OVERLAY BUTTONS ---
const toastEl = document.getElementById("toast");
function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => toastEl.classList.remove("show"), 2200);
}

document.getElementById("overlayCopy").onclick = async () => {
    if (!currentItem) return;
    const link = currentItem.link;
    try {
        await navigator.clipboard.writeText(link);
    } catch {
        const t = document.createElement("textarea");   // fallback for non-https
        t.value = link;
        document.body.appendChild(t);
        t.select();
        document.execCommand("copy");
        t.remove();
    }
    toast("Image link copied");
};
