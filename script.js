const form = document.getElementById("searchForm");
const input = document.getElementById("searchInput");
const luckyBtn = document.getElementById("luckyBtn");

// More accurate URL detection
function looksLikeURL(text) {
    const pattern = /^(https?:\/\/)?([\w\d-]+\.)+[\w\d]{2,}(\/.*)?$/i;
    return pattern.test(text);
}

form.addEventListener("submit", (e) => {
    e.preventDefault();
    const query = input.value.trim();

    if (!query) return;

    if (looksLikeURL(query)) {
        const url = query.startsWith("http") ? query : "https://" + query;
        window.location.href = url;
    } else {
        window.location.href = `results.html?q=${encodeURIComponent(query)}`;
    }
});

luckyBtn.addEventListener("click", () => {
    const ideas = [
        "sqishdummy",
        "how to be as cool as sqishdummy",
        "cool websites for fun and play",
        "supercalifragilisticexpialidocious meaning"
    ];
    const pick = ideas[Math.floor(Math.random() * ideas.length)];
    window.location.href = `results.html?q=${encodeURIComponent(pick)}`;
});

// --- CUSTOMIZE (paintbrush) ---
const KEY = "sqishCustom";
const defaults = { c1: "#fbe4e6", c2: "#e6f1ff", blur: 0, image: null };
let cfg;
try { cfg = { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; }
catch { cfg = { ...defaults }; }

const bgLayer = document.getElementById("bgLayer");
const panel = document.getElementById("paintPanel");
const c1 = document.getElementById("c1");
const c2 = document.getElementById("c2");
const blur = document.getElementById("blur");
const blurVal = document.getElementById("blurVal");
const bgFile = document.getElementById("bgFile");

function applyCustom() {
    document.body.style.setProperty("--c1", cfg.c1);
    document.body.style.setProperty("--c2", cfg.c2);
    bgLayer.style.backgroundImage = cfg.image ? `url("${cfg.image}")` : "none";
    bgLayer.style.filter = `blur(${cfg.blur}px)`;
    c1.value = cfg.c1; c2.value = cfg.c2;
    blur.value = cfg.blur; blurVal.textContent = cfg.blur + "px";
}
function saveCustom() {
    try { localStorage.setItem(KEY, JSON.stringify(cfg)); }
    catch { alert("That image is too big to save, try a smaller one."); }
}

document.getElementById("paintBtn").addEventListener("click", () => { panel.hidden = !panel.hidden; });
document.addEventListener("keydown", e => { if (e.key === "Escape") panel.hidden = true; });

c1.addEventListener("input", () => { cfg.c1 = c1.value; applyCustom(); saveCustom(); });
c2.addEventListener("input", () => { cfg.c2 = c2.value; applyCustom(); saveCustom(); });
blur.addEventListener("input", () => { cfg.blur = Number(blur.value); applyCustom(); saveCustom(); });

document.getElementById("bgPick").addEventListener("click", () => bgFile.click());
bgFile.addEventListener("change", () => {
    const file = bgFile.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
        const img = new Image();
        img.onload = () => {
            // Shrink so it fits in browser storage
            const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
            const canvas = document.createElement("canvas");
            canvas.width = img.width * scale;
            canvas.height = img.height * scale;
            canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
            cfg.image = canvas.toDataURL("image/jpeg", 0.8);
            applyCustom(); saveCustom();
        };
        img.src = reader.result;
    };
    reader.readAsDataURL(file);
    bgFile.value = "";
});

document.getElementById("bgRemove").addEventListener("click", () => { cfg.image = null; applyCustom(); saveCustom(); });
document.getElementById("ppReset").addEventListener("click", () => { cfg = { ...defaults }; applyCustom(); saveCustom(); });

document.getElementById("ppLight").addEventListener("click", () => { cfg.c1 = "#fbe4e6"; cfg.c2 = "#e6f1ff"; applyCustom(); saveCustom(); });
document.getElementById("ppDark").addEventListener("click", () => { cfg.c1 = "#751f35"; cfg.c2 = "#0d1636"; applyCustom(); saveCustom(); });

applyCustom();
