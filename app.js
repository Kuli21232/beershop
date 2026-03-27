/* ========================================
   BEERSHOP — Application Logic
   ======================================== */

// ==================== CONSTANTS ====================
const BEER_ICON = `<svg viewBox="0 0 80 80" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.3">
  <path d="M40 8C26 8 16 18 16 32v24c0 8 6 16 14 16h20c8 0 14-8 14-16V32c0-14-10-24-24-24z"/>
  <path d="M56 28c4 0 8 4 8 10s-4 10-8 10"/>
  <path d="M24 36h32M24 46h32"/>
</svg>`;

const CAMERA_ICON = `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5">
  <rect x="4" y="12" width="40" height="28" rx="4"/>
  <circle cx="24" cy="26" r="8"/>
  <path d="M16 12l2-4h12l2 4"/>
</svg>`;

const TYPE_LABELS = { wheat: 'Пшеничное', filtered: 'Фильтрованное', unfiltered: 'Нефильтрованное', dark: 'Тёмное', white: 'Белое' };

// ==================== IMAGE FILTERS ====================
const IMAGE_FILTERS = {
  none:      { label: 'Оригинал',  apply: () => {} },
  warm:      { label: 'Теплый',    apply: (ctx, w, h) => { ctx.fillStyle='rgba(255,150,50,0.15)'; ctx.fillRect(0,0,w,h); }},
  cool:      { label: 'Холодный',  apply: (ctx, w, h) => { ctx.fillStyle='rgba(50,100,255,0.15)'; ctx.fillRect(0,0,w,h); }},
  vintage:   { label: 'Винтаж',    apply: (ctx, w, h) => {
    ctx.fillStyle='rgba(160,120,60,0.2)'; ctx.fillRect(0,0,w,h);
    const d = ctx.getImageData(0,0,w,h); const p = d.data;
    for(let i=0;i<p.length;i+=4){ const a=p[i]*0.3+p[i+1]*0.59+p[i+2]*0.11; p[i]=p[i]*0.6+a*0.4; p[i+1]=p[i+1]*0.6+a*0.4; p[i+2]=p[i+2]*0.6+a*0.4; }
    ctx.putImageData(d,0,0);
  }},
  sepia:     { label: 'Сепия',     apply: (ctx, w, h) => {
    const d = ctx.getImageData(0,0,w,h); const p = d.data;
    for(let i=0;i<p.length;i+=4){ const r=p[i],g=p[i+1],b=p[i+2]; p[i]=Math.min(255,r*0.393+g*0.769+b*0.189); p[i+1]=Math.min(255,r*0.349+g*0.686+b*0.168); p[i+2]=Math.min(255,r*0.272+g*0.534+b*0.131); }
    ctx.putImageData(d,0,0);
  }},
  grayscale: { label: 'Ч/Б',       apply: (ctx, w, h) => {
    const d = ctx.getImageData(0,0,w,h); const p = d.data;
    for(let i=0;i<p.length;i+=4){ const a=p[i]*0.299+p[i+1]*0.587+p[i+2]*0.114; p[i]=p[i+1]=p[i+2]=a; }
    ctx.putImageData(d,0,0);
  }},
  bright:    { label: 'Яркий',     apply: (ctx, w, h) => {
    const d = ctx.getImageData(0,0,w,h); const p = d.data;
    for(let i=0;i<p.length;i+=4){ p[i]=Math.min(255,p[i]*1.15+10); p[i+1]=Math.min(255,p[i+1]*1.15+10); p[i+2]=Math.min(255,p[i+2]*1.15+10); }
    ctx.putImageData(d,0,0);
  }},
  contrast:  { label: 'Контраст',  apply: (ctx, w, h) => {
    const d = ctx.getImageData(0,0,w,h); const p = d.data; const f=1.4;
    for(let i=0;i<p.length;i+=4){ p[i]=Math.min(255,Math.max(0,f*(p[i]-128)+128)); p[i+1]=Math.min(255,Math.max(0,f*(p[i+1]-128)+128)); p[i+2]=Math.min(255,Math.max(0,f*(p[i+2]-128)+128)); }
    ctx.putImageData(d,0,0);
  }},
  amber:     { label: 'Янтарный',  apply: (ctx, w, h) => {
    ctx.fillStyle='rgba(212,160,24,0.18)'; ctx.fillRect(0,0,w,h);
    const d = ctx.getImageData(0,0,w,h); const p = d.data;
    for(let i=0;i<p.length;i+=4){ p[i]=Math.min(255,p[i]*1.05+8); p[i+1]=Math.min(255,p[i+1]*0.95); p[i+2]=Math.min(255,p[i+2]*0.8); }
    ctx.putImageData(d,0,0);
  }},
};

// ==================== STATE ====================
let products = [];
let galleryItems = [];
let albums = [];
let stores = [];
let adminLoggedIn = false;
let currentLightboxIndex = 0;
let currentReviewRating = 0;

// Filter state for gallery and product forms
let gOriginalImage = null;
let gSelectedFilter = 'none';
let pOriginalImage = null;
let pSelectedFilter = 'none';

// ==================== API HELPERS ====================
const API = '/api';

function authHeaders() {
  const token = localStorage.getItem('authToken');
  return token ? { 'Authorization': 'Bearer ' + token } : {};
}

async function apiFetch(url, options = {}) {
  const headers = { ...authHeaders(), ...options.headers };
  const res = await fetch(API + url, { credentials: 'include', ...options, headers });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `Ошибка ${res.status}`);
  return data;
}

function mapProduct(p) {
  return {
    id: p.id, name: p.name, brewery: p.brewery, type: p.type,
    abv: p.abv, ibu: p.ibu, price: p.price, rating: p.rating,
    ratingCount: p.rating_count, desc: p.description,
    density: p.density || '', shelfLife: p.shelf_life || '',
    color1: p.color1, color2: p.color2, badge: p.badge || '',
    imageUrl: p.image_url,
    imageThumb: p.image_url ? p.image_url.replace('/uploads/full/', '/uploads/thumb/') : null,
    views: p.views || 0,
  };
}

function mapGallery(g) {
  return {
    id: g.id, title: g.title, category: g.category,
    albumId: g.album_id, sortOrder: g.sort_order || 0,
    color1: g.color1, color2: g.color2, height: g.height,
    imageUrl: g.image_url,
    imageThumb: g.image_url ? g.image_url.replace('/uploads/full/', '/uploads/thumb/') : null,
  };
}

// ==================== FILTER HELPERS ====================
function loadImageFromFile(file) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.src = URL.createObjectURL(file);
  });
}

function applyFilterToCanvas(canvas, img, filterName) {
  const ctx = canvas.getContext('2d');
  const maxW = 400;
  const scale = Math.min(1, maxW / img.width);
  canvas.width = img.width * scale;
  canvas.height = img.height * scale;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  IMAGE_FILTERS[filterName].apply(ctx, canvas.width, canvas.height);
}

function getFilteredBlob(img, filterName) {
  return new Promise((resolve, reject) => {
    const MAX_DIM = 1920;
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w > MAX_DIM || h > MAX_DIM) {
      const scale = Math.min(MAX_DIM / w, MAX_DIM / h);
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    IMAGE_FILTERS[filterName].apply(ctx, w, h);
    c.toBlob(blob => {
      if (!blob) return reject(new Error('Не удалось обработать изображение'));
      resolve(blob);
    }, 'image/jpeg', 0.85);
  });
}

function buildFilterStrip(img, stripEl, canvasEl, getFilter, setFilter) {
  stripEl.innerHTML = '';
  for (const [key, filter] of Object.entries(IMAGE_FILTERS)) {
    const thumb = document.createElement('div');
    thumb.className = `filter-thumb${key === getFilter() ? ' active' : ''}`;
    const c = document.createElement('canvas');
    c.width = 64; c.height = 48;
    const tCtx = c.getContext('2d');
    tCtx.drawImage(img, 0, 0, 64, 48);
    IMAGE_FILTERS[key].apply(tCtx, 64, 48);
    const label = document.createElement('span');
    label.textContent = filter.label;
    thumb.appendChild(c);
    thumb.appendChild(label);
    thumb.addEventListener('click', () => {
      setFilter(key);
      stripEl.querySelectorAll('.filter-thumb').forEach(t => t.classList.remove('active'));
      thumb.classList.add('active');
      applyFilterToCanvas(canvasEl, img, key);
    });
    stripEl.appendChild(thumb);
  }
}

// ==================== SITE CONFIG ====================
let siteConfig = {};

async function loadSiteConfig() {
  try {
    siteConfig = await apiFetch('/config');
    applySiteConfig();
  } catch (e) { console.error('Config load failed:', e); }
}

function applySiteConfig() {
  const c = siteConfig;
  const setText = (id, val) => { const el = document.getElementById(id); if (el && val) el.textContent = val; };
  const setHref = (id, val) => { const el = document.getElementById(id); if (el && val) el.href = val; };

  // Hero
  setText('cfg-site-tagline', c.site_tagline);
  setText('cfg-hero-title', c.hero_title);
  setText('cfg-hero-title-accent', c.hero_title_accent);
  setText('cfg-hero-description', c.hero_description);
  setText('cfg-hero-stat1-num', c.hero_stat1_num);
  setText('cfg-hero-stat1-label', c.hero_stat1_label);
  setText('cfg-hero-stat2-num', c.hero_stat2_num);
  setText('cfg-hero-stat2-label', c.hero_stat2_label);
  setText('cfg-hero-stat3-num', c.hero_stat3_num);
  setText('cfg-hero-stat3-label', c.hero_stat3_label);

  // Hero image
  if (c.hero_image) {
    const heroBg = document.querySelector('.hero-banner__bg');
    if (heroBg) heroBg.style.backgroundImage = `url('${c.hero_image}')`;
  }

  // Advantages
  for (let i = 1; i <= 4; i++) {
    setText(`cfg-adv${i}-title`, c[`advantages_${i}_title`]);
    setText(`cfg-adv${i}-desc`, c[`advantages_${i}_desc`]);
  }

  // Footer contacts
  if (c.contact_phone) {
    const phoneEl = document.getElementById('cfg-footer-phone');
    if (phoneEl) { phoneEl.textContent = c.contact_phone; phoneEl.href = 'tel:' + c.contact_phone.replace(/[^\d+]/g, ''); }
  }
  if (c.contact_email) {
    const emailEl = document.getElementById('cfg-footer-email');
    if (emailEl) { emailEl.textContent = c.contact_email; emailEl.href = 'mailto:' + c.contact_email; }
  }
  setText('cfg-footer-address', c.contact_address);
  setText('cfg-footer-text', c.footer_text);

  // Social links
  if (c.social_telegram) setHref('cfg-social-tg', c.social_telegram);
  if (c.social_vk) setHref('cfg-social-vk', c.social_vk);
  if (c.social_instagram) setHref('cfg-social-ig', c.social_instagram);

  // Colors — apply via CSS custom properties
  if (c.color_primary) {
    document.documentElement.style.setProperty('--amber', c.color_primary);
    document.documentElement.style.setProperty('--amber-glow', c.color_primary);
  }
  if (c.color_bg) {
    document.documentElement.style.setProperty('--bg-deep', c.color_bg);
  }
  if (c.color_card) {
    document.documentElement.style.setProperty('--bg-secondary', c.color_card);
  }
}

// ==================== DATA LOADING ====================
async function loadProducts() {
  try { const data = await apiFetch('/products'); products = data.map(mapProduct); } catch (e) { console.error('Failed to load products:', e); }
}
async function loadGallery() {
  try {
    const [gData, aData] = await Promise.all([apiFetch('/gallery'), apiFetch('/albums')]);
    galleryItems = gData.map(mapGallery);
    albums = aData;
  } catch (e) { console.error('Failed to load gallery:', e); }
}
async function loadStores() {
  try { const data = await apiFetch('/stores'); stores = data; } catch (e) { console.error('Failed to load stores:', e); }
}

// ==================== ROUTER ====================
function navigateTo(page, param) {
  window.location.hash = param ? `${page}/${param}` : page;
}

function handleRoute() {
  const validPages = ['home', 'catalog', 'product', 'gallery', 'stores', 'admin'];
  const hash = window.location.hash.slice(1) || 'home';
  const [rawPage, param] = hash.split('/');
  const page = validPages.includes(rawPage) ? rawPage : 'home';

  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav__link').forEach(l => l.classList.remove('active'));

  const targetPage = document.getElementById(`page-${page}`);
  if (targetPage) {
    targetPage.classList.add('active');
    window.scrollTo(0, 0);
    const navLink = document.querySelector(`.nav__link[href="#${page}"]`);
    if (navLink) navLink.classList.add('active');

    if (page === 'home') renderPopularProducts();
    if (page === 'catalog') renderCatalog();
    if (page === 'product' && param) renderProductDetail(parseInt(param));
    if (page === 'gallery') renderGallery();
    if (page === 'stores') renderStores();
    if (page === 'admin') initAdmin();

    setTimeout(initReveal, 100);
  }
  document.getElementById('navLinks').classList.remove('open');
}

window.addEventListener('hashchange', handleRoute);

// ==================== RENDER FUNCTIONS ====================

function createStarHTML(rating, interactive = false, productId = null) {
  let html = '<div class="stars">';
  for (let i = 1; i <= 5; i++) {
    const filled = i <= Math.round(rating) ? 'filled' : '';
    if (interactive) {
      html += `<span class="star ${filled}" data-rating="${i}" onclick="rateProduct(${productId}, ${i})">&#9733;</span>`;
    } else {
      html += `<span class="star ${filled}">&#9733;</span>`;
    }
  }
  return html + '</div>';
}

function createProductCard(product, reveal = true) {
  const imgSrc = product.imageThumb || product.imageUrl;
  return `
    <div class="product-card ${reveal ? 'reveal' : ''}" onclick="navigateTo('product', ${product.id})">
      <div class="product-card__img">
        <div class="product-card__img-inner" style="background: linear-gradient(135deg, ${product.color1}, ${product.color2});">
          ${imgSrc ? `<img src="${imgSrc}" alt="${product.name}" style="width:100%;height:100%;object-fit:cover;position:absolute;top:0;left:0;" onerror="this.style.display='none'">` : BEER_ICON}
        </div>
        ${product.badge ? `<span class="product-card__badge">${product.badge}</span>` : ''}
      </div>
      <div class="product-card__body">
        <p class="product-card__type">${TYPE_LABELS[product.type] || product.type}</p>
        <h3 class="product-card__name">${product.name}</h3>
        <p class="product-card__brewery">${product.brewery}</p>
        <div class="product-card__meta">
          <span class="product-card__abv">ABV <strong>${product.abv}%</strong>${product.density ? ` · Пл. <strong>${product.density}</strong>` : ''}</span>
          ${product.price ? `<span class="product-card__price">${product.price} ₽</span>` : '<span class="product-card__price product-card__price--tbd">Уточняйте</span>'}
        </div>
        <div class="product-card__rating">
          ${createStarHTML(product.rating)}
          <span class="rating-count">${product.rating} (${product.ratingCount})</span>
        </div>
      </div>
    </div>`;
}

function renderPopularProducts() {
  const container = document.getElementById('popularProducts');
  // Show all BS Таганрог products (own brewery) first, then fill to 8
  const ownBeer = products.filter(p => p.brewery && p.brewery.includes('BeerShop'));
  const otherBeer = products.filter(p => !p.brewery || !p.brewery.includes('BeerShop'));
  const display = [...ownBeer, ...otherBeer].slice(0, 8);
  container.innerHTML = display.map(p => createProductCard(p)).join('');
  setTimeout(initReveal, 50);

  // Render stores preview on homepage (first 6 stores with photos)
  renderHomeStoresPreview();
}

function renderHomeStoresPreview() {
  const container = document.getElementById('homeStoresPreview');
  if (!container) return;
  const withPhotos = stores.filter(s => s.image_url);
  const preview = withPhotos.length > 0 ? withPhotos.slice(0, 6) : stores.slice(0, 6);
  container.innerHTML = preview.map(store => `
    <div class="store-preview-card reveal" onclick="navigateTo('stores'); setTimeout(() => focusStore(${stores.indexOf(store)}), 300);">
      <div class="store-preview-card__img">
        ${store.image_url ? `<img src="${store.image_url}" alt="${store.name}" loading="lazy" onerror="this.style.display='none'">` : `<div class="store-preview-card__placeholder"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg></div>`}
      </div>
      <div class="store-preview-card__info">
        <h4 class="store-preview-card__name">${store.name}</h4>
        <p class="store-preview-card__address">${store.address}</p>
        <p class="store-preview-card__hours">${store.hours}</p>
      </div>
    </div>`).join('');
  setTimeout(initReveal, 50);
}

function renderCatalog() {
  const grid = document.getElementById('catalogGrid');
  let filtered = [...products];

  const checkedTypes = document.querySelectorAll('.filter-group input[type="checkbox"]:checked');
  const types = Array.from(checkedTypes).map(cb => cb.value);
  if (!types.includes('all') && types.length > 0) filtered = filtered.filter(p => types.includes(p.type));

  const abvFilter = document.querySelector('input[name="abv"]:checked');
  if (abvFilter) {
    const v = abvFilter.value;
    if (v === 'light') filtered = filtered.filter(p => p.abv < 5);
    else if (v === 'medium') filtered = filtered.filter(p => p.abv >= 5 && p.abv <= 7);
    else if (v === 'strong') filtered = filtered.filter(p => p.abv > 7);
  }

  const sortVal = document.getElementById('sortSelect')?.value || 'popular';
  if (sortVal === 'rating') filtered.sort((a, b) => b.rating - a.rating);
  else if (sortVal === 'price-asc') filtered.sort((a, b) => a.price - b.price);
  else if (sortVal === 'price-desc') filtered.sort((a, b) => b.price - a.price);
  else if (sortVal === 'name') filtered.sort((a, b) => a.name.localeCompare(b.name));
  else filtered.sort((a, b) => b.ratingCount - a.ratingCount);

  grid.innerHTML = filtered.length
    ? filtered.map(p => createProductCard(p)).join('')
    : '<p style="grid-column:1/-1;text-align:center;color:var(--text-muted);padding:60px 0;">Товары не найдены</p>';
  setTimeout(initReveal, 50);
}

async function renderProductDetail(id) {
  const product = products.find(p => p.id === id);
  if (!product) return;

  // Track view (fire-and-forget)
  fetch(API + `/analytics/products/${id}/view`, { method: 'POST', credentials: 'include' }).catch(() => {});

  const detail = document.getElementById('productDetail');
  const fullImg = product.imageUrl;
  detail.innerHTML = `
    <div class="pd__image" style="background: linear-gradient(135deg, ${product.color1}, ${product.color2});">
      ${fullImg ? `<img src="${fullImg}" alt="${product.name}" style="width:100%;height:100%;object-fit:cover;position:absolute;top:0;left:0;">` : BEER_ICON.replace('opacity="0.3"', 'opacity="0.15"')}
    </div>
    <div class="pd__info">
      <p class="pd__type">${TYPE_LABELS[product.type] || product.type}</p>
      <h1 class="pd__name">${product.name}</h1>
      <p class="pd__brewery">${product.brewery}</p>
      <div class="pd__rating-row">
        <span class="pd__rating-num">${product.rating}</span>
        ${createStarHTML(product.rating, true, product.id)}
        <span class="rating-count">(${product.ratingCount} оценок)</span>
      </div>
      <div class="pd__specs">
        <div class="pd__spec"><p class="pd__spec-label">ABV</p><p class="pd__spec-value">${product.abv}%</p></div>
        ${product.density ? `<div class="pd__spec"><p class="pd__spec-label">Плотность</p><p class="pd__spec-value">${product.density}</p></div>` : ''}
        ${product.ibu ? `<div class="pd__spec"><p class="pd__spec-label">IBU</p><p class="pd__spec-value">${product.ibu}</p></div>` : ''}
        <div class="pd__spec"><p class="pd__spec-label">Тип</p><p class="pd__spec-value">${TYPE_LABELS[product.type] || product.type}</p></div>
        ${product.shelfLife ? `<div class="pd__spec"><p class="pd__spec-label">Срок годности</p><p class="pd__spec-value">${product.shelfLife}</p></div>` : ''}
      </div>
      <p class="pd__desc">${product.desc}</p>
      ${product.price ? `<p class="pd__price">${product.price} ₽ <span>/ бутылка</span></p>` : `<p class="pd__price pd__price--tbd">Цена уточняется</p>`}
    </div>`;

  // Load reviews from API
  let productReviews = [];
  try { productReviews = await apiFetch(`/reviews/${id}`); } catch {}

  document.getElementById('productReviews').innerHTML = `
    <div class="reviews__header"><h2 class="reviews__title">Отзывы (${productReviews.length})</h2></div>
    ${productReviews.map(r => `
      <div class="review-card">
        <div class="review__top">
          <div><span class="review__author">${r.author}</span><div style="margin-top:4px">${createStarHTML(r.rating)}</div></div>
          <span class="review__date">${new Date(r.created_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
        </div>
        <p class="review__text">${r.text}</p>
      </div>`).join('')}
    <div class="review-form">
      <h4>Оставить отзыв</h4>
      <div class="review-form__stars" id="reviewStars">
        ${[1,2,3,4,5].map(i => `<span class="star" data-rating="${i}" onclick="setReviewRating(${i})">&#9733;</span>`).join('')}
      </div>
      <input type="text" placeholder="Ваше имя" id="reviewName">
      <textarea placeholder="Ваш отзыв..." id="reviewText"></textarea>
      <button class="btn btn--primary" onclick="submitReview(${id})">Отправить отзыв</button>
    </div>`;
}

function setReviewRating(rating) {
  currentReviewRating = rating;
  document.querySelectorAll('#reviewStars .star').forEach((s, i) => s.classList.toggle('filled', i < rating));
}

async function submitReview(productId) {
  const name = document.getElementById('reviewName').value.trim();
  const text = document.getElementById('reviewText').value.trim();
  if (!name || !text || !currentReviewRating) { alert('Заполните все поля и поставьте оценку'); return; }
  try {
    await apiFetch(`/reviews/${productId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ author: name, rating: currentReviewRating, text }) });
    currentReviewRating = 0;
    await loadProducts();
    renderProductDetail(productId);
  } catch (e) { alert(e.message); }
}

async function rateProduct(productId, rating) {
  try {
    await apiFetch(`/reviews/${productId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ author: 'Аноним', rating, text: 'Оценка' }) });
    await loadProducts();
    renderProductDetail(productId);
  } catch (e) { alert(e.message); }
}

let galleryPage = 0;
const GALLERY_PER_PAGE = 36;
let galleryLoading = false;

function renderGallery() {
  const grid = document.getElementById('galleryGrid');
  grid.innerHTML = '';
  let html = '';

  // Album sliders — horizontal scrollable sections
  if (albums.length > 0) {
    albums.forEach(album => {
      const photos = galleryItems.filter(item => item.albumId === album.id);
      if (!photos.length) return;
      const sliderId = 'slider-' + album.id;
      html += `
      <div class="gallery-section reveal">
        <div class="gallery-section__header">
          <div>
            <h3 class="gallery-section__title">${album.title}</h3>
            ${album.description ? `<p class="gallery-section__desc">${album.description}</p>` : ''}
          </div>
          <span class="gallery-section__count">${photos.length} фото</span>
        </div>
        <div class="gallery-slider-wrap">
          <button class="slider-arrow slider-arrow--left" onclick="scrollSlider('${sliderId}',-1)">&#8249;</button>
          <div class="gallery-slider" id="${sliderId}">
            ${photos.map((item, idx) => {
              const gi = galleryItems.indexOf(item);
              const src = item.imageThumb || item.imageUrl;
              return `<div class="slider-card" onclick="openLightbox(${gi >= 0 ? gi : idx})">
                <div class="slider-card__img" style="background:linear-gradient(135deg,${item.color1||'#2d1f0e'},${item.color2||'#4a3520'})">
                  ${src ? `<img src="${src}" alt="${item.title}" loading="lazy" decoding="async">` : ''}
                </div>
                <p class="slider-card__title">${item.title}</p>
              </div>`;
            }).join('')}
          </div>
          <button class="slider-arrow slider-arrow--right" onclick="scrollSlider('${sliderId}',1)">&#8250;</button>
        </div>
      </div>`;
    });
  }

  // Featured slider — random selection of photos at top
  const unassigned = galleryItems.filter(item => !item.albumId);
  if (unassigned.length > 0 && albums.length === 0) {
    // Shuffle and take up to 15 featured photos
    const shuffled = [...unassigned].sort(() => Math.random() - 0.5);
    const featured = shuffled.slice(0, Math.min(15, shuffled.length));
    const sliderId = 'slider-featured';
    html += `
    <div class="gallery-section reveal">
      <div class="gallery-section__header">
        <h3 class="gallery-section__title">Избранное</h3>
        <span class="gallery-section__count">${unassigned.length} фото в галерее</span>
      </div>
      <div class="gallery-slider-wrap">
        <button class="slider-arrow slider-arrow--left" onclick="scrollSlider('${sliderId}',-1)">&#8249;</button>
        <div class="gallery-slider" id="${sliderId}">
          ${featured.map(item => {
            const gi = galleryItems.indexOf(item);
            const src = item.imageThumb || item.imageUrl;
            return `<div class="slider-card" onclick="openLightbox(${gi})">
              <div class="slider-card__img" style="background:linear-gradient(135deg,${item.color1||'#2d1f0e'},${item.color2||'#4a3520'})">
                ${src ? `<img src="${src}" alt="${item.title}" loading="lazy" decoding="async">` : ''}
              </div>
              <p class="slider-card__title">${item.title}</p>
            </div>`;
          }).join('')}
        </div>
        <button class="slider-arrow slider-arrow--right" onclick="scrollSlider('${sliderId}',1)">&#8250;</button>
      </div>
    </div>`;
  }

  // All photos masonry grid
  const allPhotos = galleryItems;
  if (allPhotos.length > 0) {
    if (albums.length > 0 || unassigned.length > 0) {
      html += '<div class="gallery-divider reveal"><span>Все фото</span></div>';
    }
    html += '<div class="gallery-masonry" id="galleryMasonry"></div>';
  }

  if (!allPhotos.length) {
    html = '<div class="gallery-empty reveal"><p>Галерея пуста</p></div>';
  }

  grid.innerHTML = html;

  // Infinite scroll for all photos
  if (allPhotos.length > 0) {
    galleryPage = 0;
    const masonry = document.getElementById('galleryMasonry');
    loadGalleryPage(masonry, allPhotos);
    const onScroll = () => {
      if (galleryLoading) return;
      if (window.innerHeight + window.scrollY >= document.body.offsetHeight - 600) {
        loadGalleryPage(masonry, allPhotos);
      }
    };
    window.removeEventListener('scroll', window._galleryScroll);
    window._galleryScroll = onScroll;
    window.addEventListener('scroll', onScroll, { passive: true });
  }
  setTimeout(initReveal, 50);
}

function scrollSlider(id, dir) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollBy({ left: dir * 320, behavior: 'smooth' });
}

function loadGalleryPage(container, items) {
  const catLabels = { store: 'Магазин', event: 'Мероприятие', product: 'Продукция' };
  const start = galleryPage * GALLERY_PER_PAGE;
  const slice = items.slice(start, start + GALLERY_PER_PAGE);
  if (!slice.length) return;
  galleryLoading = true;

  const html = slice.map((item, idx) => {
    const globalIdx = galleryItems.indexOf(item);
    const src = item.imageThumb || item.imageUrl;
    return `
    <div class="gallery-item reveal" onclick="openLightbox(${globalIdx >= 0 ? globalIdx : start + idx})" style="cursor:pointer">
      <div class="gallery-item__img" style="background:linear-gradient(135deg, ${item.color1 || '#2d1f0e'}, ${item.color2 || '#4a3520'});">
        ${src ? `<img src="${src}" alt="${item.title}" loading="lazy" decoding="async">` : CAMERA_ICON}
      </div>
      <div class="gallery-item__overlay">
        <div><p class="gallery-item__title">${item.title}</p><p class="gallery-item__cat">${catLabels[item.category] || ''}</p></div>
      </div>
    </div>`;
  }).join('');
  container.insertAdjacentHTML('beforeend', html);
  galleryPage++;
  galleryLoading = false;
  setTimeout(initReveal, 50);
}

let storesMap = null;
let storesMarkers = [];

function renderStores() {
  const grid = document.getElementById('storesGrid');
  // Group stores by city
  const groups = {};
  stores.forEach((store, i) => {
    const city = store.city || 'Другое';
    if (!groups[city]) groups[city] = [];
    groups[city].push({ ...store, _index: i });
  });
  // Sort: Таганрог first, then alphabetically
  const sortedCities = Object.keys(groups).sort((a, b) => {
    if (a === 'Таганрог') return -1;
    if (b === 'Таганрог') return 1;
    return a.localeCompare(b, 'ru');
  });

  grid.innerHTML = sortedCities.map(city => {
    const cityStores = groups[city];
    return `
      <div class="stores-city-group">
        <h3 class="stores-city-group__title">${city} <span class="stores-city-group__count">${cityStores.length} ${cityStores.length === 1 ? 'магазин' : cityStores.length < 5 ? 'магазина' : 'магазинов'}</span></h3>
        <div class="stores-grid">
          ${cityStores.map(store => `
            <div class="store-card reveal" data-store-id="${store.id}" onclick="focusStore(${store._index})">
              ${store.image_url ? `<div class="store-card__photo"><img src="${store.image_url}" alt="${store.name}" loading="lazy" onerror="this.parentElement.style.display='none'"></div>` : ''}
              <h3 class="store-card__name">${store.name}</h3>
              <div class="store-card__row"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg><div><p>${store.address}</p></div></div>
              <div class="store-card__row"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg><span>${store.hours}</span></div>
              <div class="store-card__row"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg><a href="tel:${store.phone}">${store.phone}</a></div>
            </div>`).join('')}
        </div>
      </div>`;
  }).join('');
  setTimeout(initReveal, 50);
  setTimeout(initStoresMap, 500);
}

function initStoresMap() {
  try {
    if (typeof L === 'undefined') { console.error('Leaflet not loaded'); return; }
    const mapContainer = document.getElementById('storesMap');
    if (!mapContainer) return;

    // Prevent double init
    if (storesMap) {
      try { storesMap.remove(); } catch(e) {}
      storesMap = null;
    }
    storesMarkers = [];

    const storesWithCoords = stores.filter(s => s.lat && s.lng);

    storesMap = L.map('storesMap').setView([47.2200, 38.9100], 12);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19
    }).addTo(storesMap);

    const beerIcon = L.divIcon({
      className: 'beer-marker',
      html: '<svg viewBox="0 0 36 44" width="36" height="44"><path d="M18 0C8 0 0 8 0 18c0 13 18 26 18 26s18-13 18-26C36 8 28 0 18 0z" fill="#d4a018"/><circle cx="18" cy="16" r="10" fill="#1a1208"/><text x="18" y="20.5" text-anchor="middle" fill="#f5c842" font-size="12" font-weight="bold" font-family="Manrope,sans-serif">B</text></svg>',
      iconSize: [36, 44],
      iconAnchor: [18, 44],
      popupAnchor: [0, -44]
    });

    storesWithCoords.forEach(store => {
      const imgBase = '';
      const photoHtml = store.image_url
        ? `<div style="width:100%;height:80px;margin-bottom:8px;border-radius:6px;overflow:hidden;"><img src="${imgBase}${store.image_url}" style="width:100%;height:100%;object-fit:cover;" alt=""></div>`
        : '';
      const popupContent =
        `<div class="store-balloon">${photoHtml}<div class="store-balloon__name">${store.name}</div><div class="store-balloon__address">${store.address}, ${store.city}</div><div class="store-balloon__hours">${store.hours}</div>${store.phone ? `<div class="store-balloon__phone"><a href="tel:${store.phone}">${store.phone}</a></div>` : ''}</div>`;

      const marker = L.marker([store.lat, store.lng], { icon: beerIcon })
        .bindPopup(popupContent, { className: 'beer-popup', maxWidth: 260 })
        .on('click', () => highlightStoreCard(store.id))
        .addTo(storesMap);
      marker._storeId = store.id;
      storesMarkers.push(marker);
    });

    setTimeout(() => {
      if (!storesMap) return;
      storesMap.invalidateSize();
      if (storesWithCoords.length > 1) {
        const bounds = L.latLngBounds(storesWithCoords.map(s => [s.lat, s.lng]));
        storesMap.fitBounds(bounds, { padding: [50, 50] });
      }
    }, 300);
  } catch(e) {
    console.error('Map init error:', e);
  }
}

function focusStore(index) {
  const store = stores[index];
  if (!store) return;

  highlightStoreCard(store.id);

  if (storesMap && store.lat && store.lng) {
    storesMap.setView([store.lat, store.lng], 15, { animate: true, duration: 0.4 });
    const marker = storesMarkers.find(m => m._storeId === store.id);
    if (marker) marker.openPopup();
  }

  document.getElementById('storesMap')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function highlightStoreCard(storeId) {
  document.querySelectorAll('.store-card').forEach(c => c.classList.remove('store-card--active'));
  const card = document.querySelector(`.store-card[data-store-id="${storeId}"]`);
  if (card) card.classList.add('store-card--active');
}

// ==================== LIGHTBOX ====================
function openLightbox(index) {
  currentLightboxIndex = index;
  updateLightbox();
  document.getElementById('lightbox').classList.add('active');
  document.body.style.overflow = 'hidden';
}
function closeLightbox() {
  document.getElementById('lightbox').classList.remove('active');
  document.body.style.overflow = '';
}
function lightboxNav(dir) {
  currentLightboxIndex = (currentLightboxIndex + dir + galleryItems.length) % galleryItems.length;
  updateLightbox();
}
function updateLightbox() {
  const item = galleryItems[currentLightboxIndex];
  const imgEl = document.getElementById('lightboxImg');
  const fullSrc = item.imageUrl;
  if (fullSrc) {
    imgEl.style.background = 'transparent';
    imgEl.innerHTML = `<img src="${fullSrc}" alt="${item.title}" style="max-width:100%;max-height:80vh;object-fit:contain;">`;
  } else {
    imgEl.style.background = `linear-gradient(135deg, ${item.color1}, ${item.color2})`;
    imgEl.innerHTML = CAMERA_ICON;
  }
  document.getElementById('lightboxCaption').textContent = item.title;
}

document.addEventListener('keydown', (e) => {
  if (!document.getElementById('lightbox').classList.contains('active')) return;
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowLeft') lightboxNav(-1);
  if (e.key === 'ArrowRight') lightboxNav(1);
});

// ==================== ADMIN ====================
async function initAdmin() {
  if (adminLoggedIn) { showAdminDashboard(); return; }
  if (!localStorage.getItem('authToken')) return;
  try {
    const res = await fetch(API + '/auth/me', { credentials: 'include', headers: authHeaders() });
    if (res.ok) { adminLoggedIn = true; showAdminDashboard(); }
    else localStorage.removeItem('authToken');
  } catch {}
}

document.getElementById('adminLoginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('adminEmail').value;
  const password = document.getElementById('adminPassword').value;
  const errorEl = document.getElementById('adminLoginError');
  errorEl.style.display = 'none';
  try {
    const loginData = await apiFetch('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    if (loginData.token) localStorage.setItem('authToken', loginData.token);
    adminLoggedIn = true;
    showAdminDashboard();
  } catch (e) { errorEl.textContent = e.message; errorEl.style.display = 'block'; }
});

async function showAdminDashboard() {
  document.getElementById('adminLogin').style.display = 'none';
  document.getElementById('adminDashboard').style.display = 'block';
  await Promise.all([loadProducts(), loadGallery(), loadStores()]);
  renderAdminProducts();
  renderAdminGallery();
  renderAdminStores();
}

async function logoutAdmin() {
  try { await fetch(API + '/auth/logout', { method: 'POST', credentials: 'include', headers: authHeaders() }); } catch {}
  localStorage.removeItem('authToken');
  adminLoggedIn = false;
  document.getElementById('adminLogin').style.display = 'flex';
  document.getElementById('adminDashboard').style.display = 'none';
  document.getElementById('adminEmail').value = '';
  document.getElementById('adminPassword').value = '';
}

// Admin tabs
document.querySelectorAll('.admin-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    document.querySelectorAll('.admin-content').forEach(c => c.style.display = 'none');
    document.getElementById(`tab-${tab.dataset.tab}`).style.display = 'block';
    if (tab.dataset.tab === 'stores') renderAdminStores();
    if (tab.dataset.tab === 'analytics') loadAnalytics();
  });
});

// ==================== ADMIN PRODUCTS ====================
function renderAdminProducts() {
  document.getElementById('adminProductsBody').innerHTML = products.map(p => `
    <tr>
      <td>${p.name}</td>
      <td>${TYPE_LABELS[p.type] || p.type}</td>
      <td>${p.abv}%</td>
      <td>${p.density || '—'}</td>
      <td>${p.price ? p.price + ' ₽' : '—'}</td>
      <td>${p.rating}</td>
      <td class="actions">
        <button class="btn-edit" onclick="editProduct(${p.id})">Изменить</button>
        <button class="btn-delete" onclick="deleteProduct(${p.id})">Удалить</button>
      </td>
    </tr>`).join('');
}

function openProductModal(product = null) {
  document.getElementById('productModal').style.display = 'block';
  document.getElementById('galleryModal').style.display = 'none';
  document.getElementById('storeModal').style.display = 'none';
  document.getElementById('modalOverlay').classList.add('active');
  document.getElementById('pFilterSection').style.display = 'none';
  document.getElementById('pImage').value = '';
  pOriginalImage = null;
  pSelectedFilter = 'none';

  if (product) {
    document.getElementById('productModalTitle').textContent = 'Редактировать товар';
    document.getElementById('productId').value = product.id;
    document.getElementById('pName').value = product.name;
    document.getElementById('pBrewery').value = product.brewery;
    document.getElementById('pType').value = product.type;
    document.getElementById('pAbv').value = product.abv;
    document.getElementById('pIbu').value = product.ibu;
    document.getElementById('pPrice').value = product.price;
    document.getElementById('pDensity').value = product.density || '';
    document.getElementById('pShelfLife').value = product.shelfLife || '';
    document.getElementById('pDesc').value = product.desc;
    document.getElementById('pColor1').value = product.color1;
    document.getElementById('pColor2').value = product.color2;
  } else {
    document.getElementById('productModalTitle').textContent = 'Добавить товар';
    document.getElementById('productForm').reset();
    document.getElementById('productId').value = '';
  }
}

function editProduct(id) {
  const product = products.find(p => p.id === id);
  if (product) openProductModal(product);
}

// Product image filter preview
document.getElementById('pImage').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  const section = document.getElementById('pFilterSection');
  if (!file) { section.style.display = 'none'; return; }
  const img = await loadImageFromFile(file);
  pOriginalImage = img;
  pSelectedFilter = 'none';
  section.style.display = 'block';
  const canvas = document.getElementById('pPreviewCanvas');
  applyFilterToCanvas(canvas, img, 'none');
  buildFilterStrip(img, document.getElementById('pFilterStrip'), canvas, () => pSelectedFilter, (f) => { pSelectedFilter = f; });
});

document.getElementById('productForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button[type="submit"]');
  const id = document.getElementById('productId').value;
  const formData = new FormData();

  formData.append('name', document.getElementById('pName').value);
  formData.append('brewery', document.getElementById('pBrewery').value);
  formData.append('type', document.getElementById('pType').value);
  formData.append('abv', document.getElementById('pAbv').value);
  formData.append('ibu', document.getElementById('pIbu').value || '0');
  formData.append('price', document.getElementById('pPrice').value || '0');
  formData.append('density', document.getElementById('pDensity').value);
  formData.append('shelf_life', document.getElementById('pShelfLife').value);
  formData.append('description', document.getElementById('pDesc').value);
  formData.append('color1', document.getElementById('pColor1').value);
  formData.append('color2', document.getElementById('pColor2').value);

  const MAX_FILE_SIZE = 5 * 1024 * 1024;
  if (pOriginalImage && pSelectedFilter !== 'none') {
    const blob = await getFilteredBlob(pOriginalImage, pSelectedFilter);
    if (blob.size > MAX_FILE_SIZE) { alert('Изображение слишком большое. Максимум 5MB.'); return; }
    formData.append('image', blob, 'product-filtered.jpg');
  } else if (document.getElementById('pImage').files[0]) {
    const file = document.getElementById('pImage').files[0];
    if (file.size > MAX_FILE_SIZE) { alert('Файл слишком большой. Максимум 5MB.'); return; }
    formData.append('image', file);
  }

  btn.disabled = true; btn.textContent = 'Сохранение...';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const url = id ? `${API}/products/${id}` : `${API}/products`;
    const res = await fetch(url, { method: id ? 'PUT' : 'POST', credentials: 'include', headers: authHeaders(), body: formData, signal: controller.signal });
    if (!res.ok) { const d = await res.json().catch(() => null); throw new Error(d?.error || `Ошибка ${res.status}`); }
    closeModal();
    await loadProducts();
    renderAdminProducts();
  } catch (err) {
    if (err.name === 'AbortError') alert('Превышено время ожидания. Попробуйте снова.');
    else alert(err.message);
  }
  finally { clearTimeout(timeout); btn.disabled = false; btn.textContent = 'Сохранить'; }
});

async function deleteProduct(id) {
  if (!confirm('Удалить этот товар?')) return;
  try { await apiFetch(`/products/${id}`, { method: 'DELETE' }); await loadProducts(); renderAdminProducts(); } catch (err) { alert(err.message); }
}

// ==================== ADMIN GALLERY ====================
function renderAdminGallery() {
  document.getElementById('adminGalleryGrid').innerHTML = galleryItems.map(item => `
    <div class="admin-gallery-item" style="background: linear-gradient(135deg, ${item.color1}, ${item.color2});">
      ${(item.imageThumb || item.imageUrl)
        ? `<img src="${item.imageThumb || item.imageUrl}" alt="" style="width:100%;height:100%;object-fit:cover;" onerror="this.style.display='none'">`
        : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;">${CAMERA_ICON}</div>`}
      <button class="admin-gallery-item__del" onclick="deleteGalleryItem(${item.id})">&times;</button>
    </div>`).join('');
}

function openGalleryModal() {
  document.getElementById('productModal').style.display = 'none';
  document.getElementById('galleryModal').style.display = 'block';
  document.getElementById('storeModal').style.display = 'none';
  document.getElementById('modalOverlay').classList.add('active');
  document.getElementById('gFilterSection').style.display = 'none';
  document.getElementById('gImage').value = '';
  gOriginalImage = null;
  gSelectedFilter = 'none';
}

// Gallery image filter preview
document.getElementById('gImage').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  const section = document.getElementById('gFilterSection');
  if (!file) { section.style.display = 'none'; return; }
  const img = await loadImageFromFile(file);
  gOriginalImage = img;
  gSelectedFilter = 'none';
  section.style.display = 'block';
  const canvas = document.getElementById('gPreviewCanvas');
  applyFilterToCanvas(canvas, img, 'none');
  buildFilterStrip(img, document.getElementById('gFilterStrip'), canvas, () => gSelectedFilter, (f) => { gSelectedFilter = f; });
});

document.getElementById('galleryForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button[type="submit"]');
  const formData = new FormData();

  formData.append('title', document.getElementById('gTitle').value);
  formData.append('category', document.getElementById('gCategory').value);
  formData.append('color1', document.getElementById('gColor1').value);
  formData.append('color2', document.getElementById('gColor2').value);

  const MAX_FILE_SIZE = 5 * 1024 * 1024;
  if (gOriginalImage && gSelectedFilter !== 'none') {
    const blob = await getFilteredBlob(gOriginalImage, gSelectedFilter);
    if (blob.size > MAX_FILE_SIZE) { alert('Изображение слишком большое. Максимум 5MB.'); return; }
    formData.append('image', blob, 'gallery-filtered.jpg');
  } else if (document.getElementById('gImage').files[0]) {
    const file = document.getElementById('gImage').files[0];
    if (file.size > MAX_FILE_SIZE) { alert('Файл слишком большой. Максимум 5MB.'); return; }
    formData.append('image', file);
  }

  btn.disabled = true; btn.textContent = 'Загрузка...';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(API + '/gallery', { method: 'POST', credentials: 'include', headers: authHeaders(), body: formData, signal: controller.signal });
    if (!res.ok) { const d = await res.json().catch(() => null); throw new Error(d?.error || `Ошибка ${res.status}`); }
    closeModal();
    document.getElementById('galleryForm').reset();
    document.getElementById('gFilterSection').style.display = 'none';
    gOriginalImage = null; gSelectedFilter = 'none';
    await loadGallery();
    renderAdminGallery();
  } catch (err) {
    if (err.name === 'AbortError') alert('Превышено время ожидания. Попробуйте снова.');
    else alert(err.message);
  }
  finally { clearTimeout(timeout); btn.disabled = false; btn.textContent = 'Добавить'; }
});

async function deleteGalleryItem(id) {
  if (!confirm('Удалить это фото?')) return;
  try { await apiFetch(`/gallery/${id}`, { method: 'DELETE' }); await loadGallery(); renderAdminGallery(); } catch (err) { alert(err.message); }
}

// ==================== ADMIN STORES ====================
function renderAdminStores() {
  document.getElementById('adminStoresBody').innerHTML = stores.map(s => `
    <tr>
      <td>${s.name}</td>
      <td>${s.address}, ${s.city}</td>
      <td>${s.phone || '—'}</td>
      <td>${s.hours || '—'}</td>
      <td>${s.lat && s.lng ? s.lat.toFixed(4) + ', ' + s.lng.toFixed(4) : '—'}</td>
      <td class="actions">
        <button class="btn-edit" onclick="editStore(${s.id})">Изменить</button>
        <button class="btn-delete" onclick="deleteStore(${s.id})">Удалить</button>
      </td>
    </tr>`).join('');
}

function openStoreModal(store = null) {
  document.getElementById('productModal').style.display = 'none';
  document.getElementById('galleryModal').style.display = 'none';
  document.getElementById('storeModal').style.display = 'block';
  document.getElementById('modalOverlay').classList.add('active');

  const preview = document.getElementById('sImagePreview');
  preview.innerHTML = '';

  if (store) {
    document.getElementById('storeModalTitle').textContent = 'Редактировать магазин';
    document.getElementById('storeId').value = store.id;
    document.getElementById('sName').value = store.name;
    document.getElementById('sAddress').value = store.address;
    document.getElementById('sCity').value = store.city;
    document.getElementById('sPhone').value = store.phone || '';
    document.getElementById('sHours').value = store.hours || '';
    document.getElementById('sMetro').value = store.metro || '';
    document.getElementById('sLat').value = store.lat || '';
    document.getElementById('sLng').value = store.lng || '';
    if (store.image_url) {
      preview.innerHTML = `<img src="${store.image_url}" style="max-width:200px;border-radius:8px;border:1px solid var(--border);">`;
    }
  } else {
    document.getElementById('storeModalTitle').textContent = 'Добавить магазин';
    document.getElementById('storeForm').reset();
    document.getElementById('storeId').value = '';
    document.getElementById('sCity').value = 'Таганрог';
  }
}

function editStore(id) {
  const store = stores.find(s => s.id === id);
  if (store) openStoreModal(store);
}

document.getElementById('storeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button[type="submit"]');
  const id = document.getElementById('storeId').value;

  const formData = new FormData();
  formData.append('name', document.getElementById('sName').value);
  formData.append('address', document.getElementById('sAddress').value);
  formData.append('city', document.getElementById('sCity').value);
  formData.append('phone', document.getElementById('sPhone').value);
  formData.append('hours', document.getElementById('sHours').value);
  formData.append('metro', document.getElementById('sMetro').value);
  formData.append('lat', document.getElementById('sLat').value || '');
  formData.append('lng', document.getElementById('sLng').value || '');
  const imageFile = document.getElementById('sImage').files[0];
  if (imageFile) formData.append('image', imageFile);

  btn.disabled = true; btn.textContent = 'Сохранение...';
  try {
    const url = id ? `/stores/${id}` : '/stores';
    const resp = await fetch(`/api${url}`, {
      method: id ? 'PUT' : 'POST',
      credentials: 'include',
      headers: authHeaders(),
      body: formData
    });
    if (!resp.ok) { const err = await resp.json(); throw new Error(err.error); }
    closeModal();
    await loadStores();
    renderAdminStores();
  } catch (err) { alert(err.message); }
  finally { btn.disabled = false; btn.textContent = 'Сохранить'; }
});

async function deleteStore(id) {
  if (!confirm('Удалить этот магазин?')) return;
  try {
    await apiFetch(`/stores/${id}`, { method: 'DELETE' });
    await loadStores();
    renderAdminStores();
  } catch (err) { alert(err.message); }
}

function closeModal() {
  document.getElementById('modalOverlay').classList.remove('active');
}

// ==================== ANALYTICS ====================
async function loadAnalytics() {
  try {
    const data = await apiFetch('/analytics/summary');
    renderAnalytics(data);
  } catch (e) {
    console.error('Failed to load analytics:', e);
  }
}

function renderAnalytics(data) {
  // Summary cards
  document.getElementById('analyticsSummary').innerHTML = [
    { num: data.totalProducts, label: 'Товаров' },
    { num: data.totalGallery, label: 'Фото' },
    { num: data.totalReviews, label: 'Отзывов' },
    { num: data.totalViews, label: 'Просмотров' },
    { num: data.avgRating, label: 'Средний рейтинг' },
  ].map(s => `<div class="stat-card"><span class="stat-card__num">${s.num}</span><span class="stat-card__label">${s.label}</span></div>`).join('');

  // Top viewed
  document.getElementById('topViewedBody').innerHTML = data.topViewed.map(p => `
    <tr><td>${p.name}</td><td>${TYPE_LABELS[p.type] || p.type}</td><td>${p.views}</td><td>${p.rating}</td></tr>`).join('') || '<tr><td colspan="4" style="text-align:center;color:var(--text-muted)">Нет данных</td></tr>';

  // Top rated
  document.getElementById('topRatedBody').innerHTML = data.topRated.map(p => `
    <tr><td>${p.name}</td><td>${TYPE_LABELS[p.type] || p.type}</td><td>${p.rating}</td><td>${p.rating_count}</td></tr>`).join('') || '<tr><td colspan="4" style="text-align:center;color:var(--text-muted)">Нет данных</td></tr>';

  // Views chart
  renderBarChart('viewsChart', data.viewsByDay);

  // Reviews chart
  renderBarChart('reviewsChart', data.reviewsByDay);

  // Types distribution
  renderTypesChart('typesChart', data.typeDistribution);
}

function renderBarChart(containerId, dayData) {
  const container = document.getElementById(containerId);
  if (!dayData.length) {
    container.innerHTML = '<p style="color:var(--text-muted);text-align:center;width:100%;padding:40px 0;">Нет данных</p>';
    return;
  }
  const max = Math.max(...dayData.map(d => d.count), 1);
  container.innerHTML = dayData.map(d => {
    const h = Math.max(2, (d.count / max) * 120);
    const dateStr = new Date(d.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
    return `<div class="chart-bar-wrap">
      <span class="chart-value">${d.count}</span>
      <div class="chart-bar" style="height:${h}px"></div>
      <span class="chart-label">${dateStr}</span>
    </div>`;
  }).join('');
}

function renderTypesChart(containerId, typeData) {
  const container = document.getElementById(containerId);
  if (!typeData.length) { container.innerHTML = '<p style="color:var(--text-muted)">Нет данных</p>'; return; }
  const max = Math.max(...typeData.map(t => t.count), 1);
  container.innerHTML = typeData.map(t => {
    const pct = (t.count / max) * 100;
    return `<div class="type-bar-row">
      <span class="type-label">${TYPE_LABELS[t.type] || t.type}</span>
      <div class="type-bar"><div class="type-bar-fill" style="width:${pct}%">${t.count}</div></div>
    </div>`;
  }).join('');
}

// ==================== CATALOG FILTERS ====================
document.addEventListener('change', (e) => {
  if (e.target.closest('.catalog__filters')) {
    if (e.target.value === 'all' && e.target.type === 'checkbox') {
      if (e.target.checked) document.querySelectorAll('.filter-group input[type="checkbox"]').forEach(cb => { if (cb.value !== 'all') cb.checked = false; });
    } else if (e.target.type === 'checkbox' && e.target.value !== 'all') {
      document.querySelector('.filter-group input[value="all"]').checked = false;
      if (!document.querySelectorAll('.filter-group input[type="checkbox"]:checked:not([value="all"])').length)
        document.querySelector('.filter-group input[value="all"]').checked = true;
    }
    renderCatalog();
  }
});
document.getElementById('sortSelect')?.addEventListener('change', renderCatalog);

// ==================== BUBBLES ====================
function createBubbles() {
  const container = document.getElementById('bubbles');
  for (let i = 0; i < 6; i++) {
    const b = document.createElement('div'); b.classList.add('bubble');
    const size = 6 + Math.random() * 16;
    b.style.width = size + 'px'; b.style.height = size + 'px';
    b.style.left = Math.random() * 100 + '%';
    b.style.animationDuration = (18 + Math.random() * 20) + 's';
    b.style.animationDelay = Math.random() * 15 + 's';
    b.style.willChange = 'transform, opacity';
    container.appendChild(b);
  }
}

// ==================== SCROLL & NAV ====================
function initScroll() {
  const nav = document.getElementById('nav');
  let ticking = false;
  window.addEventListener('scroll', () => {
    if (!ticking) {
      requestAnimationFrame(() => {
        nav.classList.toggle('nav--scrolled', window.scrollY > 50);
        ticking = false;
      });
      ticking = true;
    }
  }, { passive: true });
}

document.getElementById('burger').addEventListener('click', () => { document.getElementById('navLinks').classList.toggle('open'); });
document.querySelectorAll('.nav__link').forEach(link => { link.addEventListener('click', () => { document.getElementById('navLinks').classList.remove('open'); }); });

// ==================== REVEAL ON SCROLL ====================
function initReveal() {
  const reveals = document.querySelectorAll('.reveal:not(.visible)');
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry, i) => {
      if (entry.isIntersecting) {
        setTimeout(() => entry.target.classList.add('visible'), i * 80);
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
  reveals.forEach(el => observer.observe(el));
}

// ==================== LIVE UPDATES (SSE) ====================
function initSSE() {
  const es = new EventSource(API + '/events');
  es.onmessage = async (e) => {
    try {
      const msg = JSON.parse(e.data);
      if (msg.channel === 'connected') return;
      if (msg.channel === 'products') { await loadProducts(); renderCurrentPage(); }
      else if (msg.channel === 'gallery') { await loadGallery(); renderCurrentPage(); }
      else if (msg.channel === 'stores') { await loadStores(); renderCurrentPage(); }
      else if (msg.channel === 'config') { await loadSiteConfig(); }
    } catch {}
  };
  es.onerror = () => { es.close(); setTimeout(initSSE, 5000); };
}

function renderCurrentPage() {
  const hash = (location.hash || '#home').slice(1).split('/');
  const page = hash[0] || 'home';
  if (page === 'home') { renderPopularProducts(); renderHomeStoresPreview(); initReveal(); }
  else if (page === 'catalog') renderCatalog();
  else if (page === 'gallery') renderGallery();
  else if (page === 'stores') renderStores();
}

// ==================== INIT ====================
document.addEventListener('DOMContentLoaded', async () => {
  createBubbles();
  initScroll();
  await Promise.all([loadProducts(), loadGallery(), loadStores(), loadSiteConfig()]);
  handleRoute();
  initReveal();
  initSSE();
});
