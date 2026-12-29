/* ============================================================
   COOLO — Pastilles sans sucre
   Moteur de scroll 3D sur canvas + interface e-commerce
   ------------------------------------------------------------
   CONFIGURATION DES FRAMES (facilement modifiable)
   ============================================================ */

const FRAME_PREFIX = "frames/ezgif-frame-";
const FRAME_EXT = ".jpg";
const FRAME_PAD = 3; // 001, 002, ..., 150
const TOTAL_FRAMES = 150;
const KEY_FRAMES = [1, 38, 75, 113, 150]; // Pastèque, Citron, Menthe fraîche, Myrtille, Pêche

/* Point focal du mode "cover" (0..1) */
const FOCAL_DESKTOP = { x: 0.50, y: 0.50 }; // Paysage
const FOCAL_MOBILE = { x: 0.68, y: 0.55 };  // Portrait : garde la boîte visible
const MOBILE_BREAKPOINT = 768;

/* Chargement & lissage */
const CONCURRENCY = 6;   // requêtes simultanées max en arrière-plan
const SMOOTHING = 0.12;  // interpolation currentFrame -> targetFrame

/* Commerce */
const PRICE_PER_BOX = 1900; // FCFA
const CART_STORAGE_KEY = "coolo-cart-v1";

/* Les 5 saveurs (ordre = KEY_FRAMES) */
const FLAVORS = [
  {
    name: "PASTÈQUE",
    subtitle: "FRAÎCHE",
    bg: "#F9B3B3",
    pastille: "#F7A8B8",
    badge: "SANS SUCRE",
    desc: "Pastèque juteuse, touche menthe fraîche et zéro sucre. 50 pastilles en boîte de poche."
  },
  {
    name: "CITRON",
    subtitle: "ACIDULÉ",
    bg: "#FCE354",
    pastille: "#FFF08A",
    badge: "EXTRA PEPS",
    desc: "Citron acidulé avec un coup de frais mentholé, zéro sucre. 50 pastilles en boîte de poche."
  },
  {
    name: "MENTHE",
    subtitle: "GLACIALE",
    bg: "#8EE6C5",
    pastille: "#A6F0D4",
    badge: "GLACIAL",
    desc: "Menthe verte intense, effet glaçon immédiat et zéro sucre. 50 pastilles en boîte de poche."
  },
  {
    name: "MYRTILLE",
    subtitle: "DOUCE",
    bg: "#A9B4F7",
    pastille: "#C5CEFA",
    badge: "NOUVEAUTÉ",
    desc: "Myrtille mûre, finale douce mentholée et zéro sucre. 50 pastilles en boîte de poche."
  },
  {
    name: "PÊCHE",
    subtitle: "VELOUTÉE",
    bg: "#FBC299",
    pastille: "#FFD1B0",
    badge: "DOUCEUR",
    desc: "Pêche sucrée, brise menthe légère et zéro sucre. 50 pastilles en boîte de poche."
  }
];

/* ============================================================
   RÉFÉRENCES DOM
   ============================================================ */

const canvas = document.getElementById("scroll-canvas");
const ctx = canvas.getContext("2d");
const productCard = document.getElementById("product-card");
const flavorCounter = document.getElementById("flavor-counter");
const titleLine1 = document.getElementById("title-line-1");
const titleLine2 = document.getElementById("title-line-2");
const flavorDesc = document.getElementById("flavor-desc");
const starBadgeText = document.getElementById("star-badge-text");
const flavorDots = Array.from(document.querySelectorAll(".flavor-dot"));
const qtyValue = document.getElementById("qty-value");
const addPrice = document.getElementById("add-price");
const cartCount = document.getElementById("cart-count");
const cartDrawer = document.getElementById("cart-drawer");
const cartOverlay = document.getElementById("cart-overlay");
const cartItems = document.getElementById("cart-items");
const cartEmpty = document.getElementById("cart-empty");
const cartFooter = document.getElementById("cart-footer");
const cartSubtotal = document.getElementById("cart-subtotal");
const orderForm = document.getElementById("order-form");
const orderSuccess = document.getElementById("order-success");
const orderRecap = document.getElementById("order-recap");
const orderRef = document.getElementById("order-ref");
const modalOverlay = document.getElementById("modal-overlay");
const toast = document.getElementById("toast");

const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const prefersReducedMotion = () => reducedMotionQuery.matches;

/* ============================================================
   MOTEUR CANVAS — RETINA + MODE "COVER" AVEC POINT FOCAL
   ============================================================ */

let canvasW = 0;
let canvasH = 0;
let needsRedraw = true;

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2); // Retina plafonné à 2
  canvasW = window.innerWidth;
  canvasH = window.innerHeight;
  canvas.width = Math.round(canvasW * dpr);
  canvas.height = Math.round(canvasH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  needsRedraw = true;
  drawCurrent();
}

function frameUrl(n) {
  return FRAME_PREFIX + String(n).padStart(FRAME_PAD, "0") + FRAME_EXT;
}

function drawImageCover(img) {
  const isMobile = window.innerWidth <= MOBILE_BREAKPOINT;
  const focal = isMobile ? FOCAL_MOBILE : FOCAL_DESKTOP;
  const scale = Math.max(canvasW / img.naturalWidth, canvasH / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  const dx = (canvasW - dw) * focal.x;
  const dy = (canvasH - dh) * focal.y;
  ctx.clearRect(0, 0, canvasW, canvasH);
  ctx.drawImage(img, dx, dy, dw, dh);
}

/* ============================================================
   CHARGEMENT PRIORITAIRE (optimisé 4G ~15 Mo)
   1) KEY_FRAMES[0]  2) les 4 autres KEY_FRAMES  3) le reste (concurrence 6)
   ============================================================ */

const imageCache = new Map();      // frame -> HTMLImageElement chargée
const loadedFrames = new Set();    // frames prêtes à dessiner
const loadingPromises = new Map(); // évite les doublons de requête

function loadFrame(n) {
  if (loadingPromises.has(n)) return loadingPromises.get(n);
  const promise = new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      imageCache.set(n, img);
      loadedFrames.add(n);
      needsRedraw = true;
      resolve(img);
    };
    img.onerror = () => resolve(null); // frame absente : le fond saveur reste affiché
    img.src = frameUrl(n);
  });
  loadingPromises.set(n, promise);
  return promise;
}

function minDistanceToKeyFrame(n) {
  return Math.min(...KEY_FRAMES.map((kf) => Math.abs(kf - n)));
}

async function preloadRest() {
  const queue = [];
  for (let i = 1; i <= TOTAL_FRAMES; i++) {
    if (!KEY_FRAMES.includes(i)) queue.push(i);
  }
  // Les frames proches des KEY_FRAMES d'abord : meilleur confort pendant le scroll
  queue.sort((a, b) => minDistanceToKeyFrame(a) - minDistanceToKeyFrame(b));

  async function worker() {
    while (queue.length > 0) {
      const n = queue.shift();
      await loadFrame(n);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}

async function initLoading() {
  await loadFrame(KEY_FRAMES[0]); // Priorité 1 : affichée immédiatement
  drawCurrent();
  await Promise.all(KEY_FRAMES.slice(1).map((n) => loadFrame(n))); // Priorité 2
  drawCurrent();
  preloadRest(); // Priorité 3 : arrière-plan, sans bloquer
}

/* Frame chargée la plus proche (jamais d'écran vide) */
function nearestLoadedFrame(target) {
  if (loadedFrames.size === 0) return null;
  if (loadedFrames.has(target)) return target;
  for (let d = 1; d < TOTAL_FRAMES; d++) {
    if (loadedFrames.has(target - d)) return target - d;
    if (loadedFrames.has(target + d)) return target + d;
  }
  return null;
}

function drawCurrent() {
  const target = Math.round(currentFrameFloat);
  const n = nearestLoadedFrame(target);
  if (n === null) return;
  const img = imageCache.get(n);
  if (img) drawImageCover(img);
}

/* ============================================================
   SCROLL + LISSAGE (requestAnimationFrame, 0.12)
   ============================================================ */

let targetFrameFloat = 1;
let currentFrameFloat = 1;
let activeFlavorIndex = 0;

function updateTargetFromScroll() {
  const scrollable = document.documentElement.scrollHeight - window.innerHeight;
  const progress = scrollable > 0 ? window.scrollY / scrollable : 0;
  const clamped = Math.min(1, Math.max(0, progress));
  targetFrameFloat = 1 + clamped * (TOTAL_FRAMES - 1);
}

function nearestFlavorIndex(frameFloat) {
  let best = 0;
  let bestDist = Infinity;
  KEY_FRAMES.forEach((kf, i) => {
    const d = Math.abs(kf - frameFloat);
    if (d < bestDist) { bestDist = d; best = i; }
  });
  return best;
}

function rafLoop() {
  if (prefersReducedMotion()) {
    currentFrameFloat = targetFrameFloat;
  } else {
    currentFrameFloat += (targetFrameFloat - currentFrameFloat) * SMOOTHING;
  }

  if (Math.abs(targetFrameFloat - currentFrameFloat) > 0.01 || needsRedraw) {
    drawCurrent();
    needsRedraw = false;
  }

  // Synchronisation automatique de la saveur active
  const idx = nearestFlavorIndex(currentFrameFloat);
  if (idx !== activeFlavorIndex) setActiveFlavor(idx);

  requestAnimationFrame(rafLoop);
}

/* ============================================================
   INTERFACE PRODUIT — SAVEURS, QUANTITÉ, ACCORDÉON
   ============================================================ */

let switchTimer = null;

function setActiveFlavor(index) {
  if (index === activeFlavorIndex && productCard.dataset.ready === "1") return;
  activeFlavorIndex = index;
  const flavor = FLAVORS[index];

  // Fond de secours + variables CSS de la saveur
  document.body.dataset.flavor = String(index);

  // Pastilles du sélecteur
  flavorDots.forEach((dot, i) => {
    const isActive = i === index;
    dot.classList.toggle("is-active", isActive);
    if (isActive) dot.setAttribute("aria-current", "true");
    else dot.removeAttribute("aria-current");
  });

  // Transition fluide des textes
  clearTimeout(switchTimer);
  productCard.classList.add("is-switching");
  switchTimer = setTimeout(() => {
    flavorCounter.textContent = String(index + 1).padStart(2, "0") + " / 05";
    titleLine1.textContent = flavor.name;
    titleLine2.textContent = flavor.subtitle;
    flavorDesc.textContent = flavor.desc;
    starBadgeText.innerHTML = flavor.badge.replace(" ", "<br>");
    productCard.classList.remove("is-switching");
  }, prefersReducedMotion() ? 0 : 180);

  productCard.dataset.ready = "1";
}

function scrollToFlavor(index) {
  const scrollable = document.documentElement.scrollHeight - window.innerHeight;
  const y = ((KEY_FRAMES[index] - 1) / (TOTAL_FRAMES - 1)) * scrollable;
  window.scrollTo({ top: y, behavior: prefersReducedMotion() ? "auto" : "smooth" });
}

/* Sélecteur de saveurs : clic + flèches */
flavorDots.forEach((dot) => {
  dot.addEventListener("click", () => scrollToFlavor(Number(dot.dataset.index)));
});
document.getElementById("flavor-prev").addEventListener("click", () => {
  scrollToFlavor(Math.max(0, activeFlavorIndex - 1));
});
document.getElementById("flavor-next").addEventListener("click", () => {
  scrollToFlavor(Math.min(FLAVORS.length - 1, activeFlavorIndex + 1));
});

/* Touches ArrowUp / ArrowDown */
document.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const tag = (e.target.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select" || e.target.isContentEditable) return;
  if (cartDrawer.classList.contains("is-open") || document.querySelector(".modal.is-open")) return;
  e.preventDefault();
  const delta = e.key === "ArrowDown" ? 1 : -1;
  scrollToFlavor(Math.min(FLAVORS.length - 1, Math.max(0, activeFlavorIndex + delta)));
});

/* Quantité + prix */
let qty = 1;

function formatPrice(n) {
  return n.toLocaleString("fr-FR").replace(/ /g, " ") + " FCFA";
}

function updateQtyUI() {
  qtyValue.textContent = String(qty);
  addPrice.textContent = formatPrice(PRICE_PER_BOX * qty);
}

document.getElementById("qty-minus").addEventListener("click", () => {
  qty = Math.max(1, qty - 1);
  updateQtyUI();
});
document.getElementById("qty-plus").addEventListener("click", () => {
  qty = Math.min(99, qty + 1);
  updateQtyUI();
});

/* Accordéon ingrédients & nutrition */
const accordion = document.getElementById("accordion");
const accordionBtn = document.getElementById("accordion-btn");
accordionBtn.addEventListener("click", () => {
  const isOpen = accordion.classList.toggle("open");
  accordionBtn.setAttribute("aria-expanded", String(isOpen));
});

/* ============================================================
   PANIER « MA BOÎTE » — localStorage, sans backend
   ============================================================ */

function loadCart() {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((i) => FLAVORS[i.flavorIndex] && i.qty > 0) : [];
  } catch {
    return [];
  }
}

function saveCart(cart) {
  try { localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart)); } catch { /* stockage indisponible */ }
}

function cartTotalQty(cart) {
  return cart.reduce((sum, item) => sum + item.qty, 0);
}

function renderCart() {
  const cart = loadCart();

  cartCount.textContent = String(cartTotalQty(cart));
  cartItems.innerHTML = "";
  cartEmpty.hidden = cart.length > 0;
  cartFooter.hidden = cart.length === 0;

  cart.forEach((item) => {
    const flavor = FLAVORS[item.flavorIndex];

    const row = document.createElement("article");
    row.className = "cart-item";

    const dot = document.createElement("div");
    dot.className = "cart-item-dot";
    dot.style.setProperty("--c", flavor.pastille);
    dot.textContent = "Coolo";

    const info = document.createElement("div");
    info.className = "cart-item-info";
    const title = document.createElement("h4");
    title.textContent = flavor.name + " " + flavor.subtitle;
    const unit = document.createElement("p");
    unit.textContent = formatPrice(PRICE_PER_BOX) + " / boîte";

    const qtyWrap = document.createElement("div");
    qtyWrap.className = "cart-item-qty";
    const minus = document.createElement("button");
    minus.type = "button";
    minus.textContent = "−";
    minus.setAttribute("aria-label", "Diminuer la quantité de " + flavor.name);
    const qtySpan = document.createElement("span");
    qtySpan.textContent = String(item.qty);
    const plus = document.createElement("button");
    plus.type = "button";
    plus.textContent = "+";
    plus.setAttribute("aria-label", "Augmenter la quantité de " + flavor.name);
    qtyWrap.append(minus, qtySpan, plus);

    minus.addEventListener("click", () => changeCartQty(item.flavorIndex, -1));
    plus.addEventListener("click", () => changeCartQty(item.flavorIndex, 1));

    info.append(title, unit, qtyWrap);

    const right = document.createElement("div");
    right.className = "cart-item-right";
    const total = document.createElement("div");
    total.className = "cart-item-total";
    total.textContent = formatPrice(PRICE_PER_BOX * item.qty);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "cart-item-remove";
    remove.textContent = "Retirer";
    remove.addEventListener("click", () => removeFromCart(item.flavorIndex));
    right.append(total, remove);

    row.append(dot, info, right);
    cartItems.appendChild(row);
  });

  const subtotal = cart.reduce((sum, item) => sum + PRICE_PER_BOX * item.qty, 0);
  cartSubtotal.textContent = formatPrice(subtotal);
}

function changeCartQty(flavorIndex, delta) {
  const cart = loadCart();
  const item = cart.find((i) => i.flavorIndex === flavorIndex);
  if (!item) return;
  item.qty += delta;
  const next = item.qty <= 0 ? cart.filter((i) => i.flavorIndex !== flavorIndex) : cart;
  saveCart(next);
  renderCart();
}

function removeFromCart(flavorIndex) {
  saveCart(loadCart().filter((i) => i.flavorIndex !== flavorIndex));
  renderCart();
}

function addToCart(flavorIndex, amount) {
  const cart = loadCart();
  const item = cart.find((i) => i.flavorIndex === flavorIndex);
  if (item) item.qty += amount;
  else cart.push({ flavorIndex, qty: amount });
  saveCart(cart);
  renderCart();
  cartCount.classList.remove("pop");
  void cartCount.offsetWidth; // relance l'animation
  cartCount.classList.add("pop");
}

document.getElementById("add-btn").addEventListener("click", () => {
  addToCart(activeFlavorIndex, qty);
  showToast(FLAVORS[activeFlavorIndex].name + " " + FLAVORS[activeFlavorIndex].subtitle + " ajouté à Ma boîte");
  openDrawer();
});

/* Ouverture / fermeture du tiroir */
function openDrawer() {
  orderSuccess.hidden = true;
  orderForm.hidden = false;
  cartDrawer.hidden = false;
  cartOverlay.hidden = false;
  requestAnimationFrame(() => {
    cartDrawer.classList.add("is-open");
    cartOverlay.classList.add("is-visible");
  });
  document.body.classList.add("no-scroll");
}

function closeDrawer() {
  cartDrawer.classList.remove("is-open");
  cartOverlay.classList.remove("is-visible");
  document.body.classList.remove("no-scroll");
  setTimeout(() => {
    cartDrawer.hidden = true;
    cartOverlay.hidden = true;
  }, prefersReducedMotion() ? 0 : 400);
}

document.getElementById("cart-open").addEventListener("click", openDrawer);
document.getElementById("cart-close").addEventListener("click", closeDrawer);
cartOverlay.addEventListener("click", closeDrawer);

/* Récapitulatif de commande (sans backend) */
orderForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!orderForm.checkValidity()) {
    orderForm.reportValidity();
    return;
  }
  const cart = loadCart();
  if (cart.length === 0) return;

  const name = document.getElementById("order-name").value.trim();
  const phone = document.getElementById("order-phone").value.trim();
  const city = document.getElementById("order-city").value.trim();
  const address = document.getElementById("order-address").value.trim();
  const subtotal = cart.reduce((sum, item) => sum + PRICE_PER_BOX * item.qty, 0);

  orderRef.textContent = "COOLO-" + Date.now().toString(36).toUpperCase();

  orderRecap.innerHTML = "";
  const lines = cart.map((item) => {
    const f = FLAVORS[item.flavorIndex];
    return item.qty + " × " + f.name + " " + f.subtitle + " — " + formatPrice(PRICE_PER_BOX * item.qty);
  });
  const recapText = document.createElement("div");
  recapText.textContent = lines.join("\n");
  recapText.style.whiteSpace = "pre-line";
  const recapMeta = document.createElement("div");
  recapMeta.innerHTML = "";
  const strong = document.createElement("strong");
  strong.textContent = name + " — " + phone;
  const addr = document.createElement("span");
  addr.textContent = city + ", " + address;
  const totalLine = document.createElement("span");
  totalLine.textContent = "Total à payer à la livraison : " + formatPrice(subtotal);
  recapMeta.append(strong, addr, document.createElement("br"), totalLine);
  orderRecap.append(recapText, recapMeta);

  orderForm.hidden = true;
  orderSuccess.hidden = false;

  saveCart([]);
  renderCart();
});

document.getElementById("new-order-btn").addEventListener("click", () => {
  orderForm.reset();
  closeDrawer();
});

/* ============================================================
   NAVIGATION + MODALES
   ============================================================ */

const navLinks = Array.from(document.querySelectorAll(".nav-link"));
const modals = {
  story: document.getElementById("modal-story"),
  delivery: document.getElementById("modal-delivery")
};

function setActiveNav(name) {
  navLinks.forEach((link) => link.classList.toggle("is-active", link.dataset.nav === name));
}

function openModal(name) {
  const modal = modals[name];
  if (!modal) return;
  modalOverlay.hidden = false;
  modal.hidden = false;
  requestAnimationFrame(() => {
    modalOverlay.classList.add("is-visible");
    modal.classList.add("is-open");
  });
  document.body.classList.add("no-scroll");
  setActiveNav(name);
}

function closeModals() {
  Object.values(modals).forEach((modal) => {
    modal.classList.remove("is-open");
    setTimeout(() => { modal.hidden = true; }, prefersReducedMotion() ? 0 : 300);
  });
  modalOverlay.classList.remove("is-visible");
  document.body.classList.remove("no-scroll");
  setTimeout(() => { modalOverlay.hidden = true; }, prefersReducedMotion() ? 0 : 300);
}

navLinks.forEach((link) => {
  link.addEventListener("click", () => {
    const name = link.dataset.nav;
    if (name === "saveurs") {
      setActiveNav("saveurs");
      scrollToFlavor(0);
    } else {
      openModal(name);
    }
  });
});

document.querySelectorAll("[data-close-modal]").forEach((btn) => {
  btn.addEventListener("click", closeModals);
});
modalOverlay.addEventListener("click", closeModals);

document.getElementById("logo-link").addEventListener("click", (e) => {
  e.preventDefault();
  setActiveNav("saveurs");
  scrollToFlavor(0);
});

/* Échap ferme tiroir + modales */
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (document.querySelector(".modal.is-open")) closeModals();
  else if (cartDrawer.classList.contains("is-open")) closeDrawer();
});

/* ============================================================
   TOAST
   ============================================================ */

let toastTimer = null;
function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2400);
}

/* ============================================================
   INITIALISATION
   ============================================================ */

window.addEventListener("scroll", updateTargetFromScroll, { passive: true });
window.addEventListener("resize", resizeCanvas);
window.addEventListener("orientationchange", () => setTimeout(resizeCanvas, 60));

resizeCanvas();
updateTargetFromScroll();
updateQtyUI();
renderCart();
setActiveFlavor(0);
initLoading();
requestAnimationFrame(rafLoop);
