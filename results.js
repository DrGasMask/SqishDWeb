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
    { title: "ShutterShade Studios (Official Website)", url: "https://www.shuttershadestudios.com/home", desc: "Official home of ShutterShade Studios, creators of games and films." },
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
        fetchGoogleImages(query, currentPage);
    }
}

// --- GOOGLE WEB SEARCH ---
async function fetchGoogleSearch(searchTerm, page) {
    const API_KEY = "AIzaSyDmegfkx8BlF58Z0Sr8zKakDy6Nui8ZFmk";
    const CX = "d62e24b5e35eb494e";

    const start = (page - 1) * RESULTS_PER_PAGE + 1;
    const url = `https://www.googleapis.com/customsearch/v1?key=${API_KEY}&cx=${CX}&q=${encodeURIComponent(searchTerm)}&start=${start}`;

    try {
        const res = await fetch(url);
        const data = await res.json();
        renderGoogleResults(data);
        const total = Number(data.searchInformation?.totalResults || 0);
        if (total) queryText.textContent = `About ${total.toLocaleString()} results (${data.searchInformation.formattedSearchTime} seconds)`;
        renderPagination(data.searchInformation?.totalResults || 0);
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

    const API_KEY = "AIzaSyDmegfkx8BlF58Z0Sr8zKakDy6Nui8ZFmk";
    const CX = "d62e24b5e35eb494e";
    const REQUESTS = IMAGES_PER_PAGE / 10;

    // Fire all requests at once so the page fills faster
    const responses = await Promise.all(
        Array.from({ length: REQUESTS }, async (_, i) => {
            const start = (page - 1) * IMAGES_PER_PAGE + i * 10 + 1;
            const url =
                `https://www.googleapis.com/customsearch/v1?key=${API_KEY}&cx=${CX}` +
                `&q=${encodeURIComponent(searchTerm)}&searchType=image&num=10` +
                `&start=${start}&safe=active`;
            try {
                return await (await fetch(url)).json();
            } catch (err) {
                console.error("Image fetch failed:", err);
                return {};
            }
        })
    );

    const items = responses.flatMap(r => r.items || []);
    if (!items.length) {
        resultsDiv.innerHTML = "<p>No images found.</p>";
        return;
    }

    items.forEach(item => {
        const w = item.image.thumbnailWidth || 150;
        const h = item.image.thumbnailHeight || 150;
        const ratio = Math.min(Math.max(w / h, 0.5), 2.5);

        const box = document.createElement("div");
        box.className = "img-box";
        box.style.flexGrow = Math.round(ratio * 100);
        box.style.flexBasis = `${Math.round(ratio * 200)}px`;

        const thumb = document.createElement("div");
        thumb.className = "img-thumb";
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
        imageGrid.appendChild(box);
    });

    renderPagination(responses[0]?.searchInformation?.totalResults || 0);
}

let currentItem = null;
function openOverlay(item) {
    currentItem = item;
    overlayImg.src = item.link;
    overlayImg.onerror = () => { overlayImg.onerror = null; overlayImg.src = item.image.thumbnailLink; };
    document.getElementById("overlayTitle").textContent = item.title || "";
    const visit = document.getElementById("overlayVisit");
    visit.href = item.image.contextLink || item.link;
    visit.textContent = "🌐 Visit " + (item.displayLink || "page");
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
    toast.t = setTimeout(() => toastEl.classList.remove("show"), 2500);
}

// Try the full image, then the thumbnail (sites often block cross-origin reads)
async function getImageBlob(item) {
    for (const url of [item.link, item.image.thumbnailLink]) {
        try {
            const res = await fetch(url);
            if (res.ok) return await res.blob();
        } catch {}
    }
    return null;
}

document.getElementById("overlayDownload").onclick = async () => {
    if (!currentItem) return;
    toast("Downloading…");
    const blob = await getImageBlob(currentItem);
    if (!blob) {
        window.open(currentItem.link, "_blank", "noopener");
        toast("Site blocks direct download — opened image, right-click to save");
        return;
    }
    const ext = (blob.type.split("/")[1] || "jpg").split("+")[0].replace("jpeg", "jpg");
    const name = (query || "image").replace(/[^\w]+/g, "_").slice(0, 40) + "." + ext;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast("Downloaded");
};

document.getElementById("overlayCopy").onclick = async () => {
    if (!currentItem) return;
    try {
        const blob = await getImageBlob(currentItem);
        if (!blob) throw new Error("blocked");
        // Clipboard only accepts PNG, so convert via canvas
        const bmp = await createImageBitmap(blob);
        const canvas = document.createElement("canvas");
        canvas.width = bmp.width; canvas.height = bmp.height;
        canvas.getContext("2d").drawImage(bmp, 0, 0);
        const png = await new Promise(r => canvas.toBlob(r, "image/png"));
        await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
        toast("Image copied");
    } catch {
        try {
            await navigator.clipboard.writeText(currentItem.link);
            toast("Couldn't copy image — copied its link instead");
        } catch {
            toast("Copy failed");
        }
    }
};
