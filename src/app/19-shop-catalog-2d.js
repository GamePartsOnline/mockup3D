import { getProductThumbnail } from './19-shop-product-thumbs.js';

const SHOP_ITEMS = [
  { key: 'tshirt3D', cat: 'mode', name: 'T-shirt 3D', price: '20,00 €', dim: 'A4 (210 × 297 mm)', badge: 'Populaire', desc: 'Impression recto/verso personnalisée en haute définition.' },
  { key: 'mug11oz', cat: 'deco', name: 'Mug blanc 11 oz', price: '13,00 €', dim: 'Ø 82 × 95 mm (325 ml)', badge: 'Best-seller', desc: 'Céramique de qualité supérieure, résistant au micro-ondes et lave-vaisselle.' },
  { key: 'photoFrame', cat: 'deco', name: 'Poster A4 (Sans cadre)', price: '12,00 €', dim: '210 × 297 mm', badge: 'Art', desc: 'Poster A4 sur papier d\'art satiné 250g, vendu sans cadre.' },
  { key: 'poster', cat: 'deco', name: 'Poster mural 80 × 60 cm', price: '25,00 €', dim: '800 × 600 mm (Sans cadre)', badge: 'Grand format', desc: 'Papier satiné épais 250g, rendu éclatant pour vos œuvres d\'art.' },
  { key: 'cushion', cat: 'deco', name: 'Housse de coussin', price: '17,00 €', dim: '400 × 400 × 150 mm', desc: 'Toucher doux, fermeture éclair invisible, impression 1 ou 2 faces.' },
  { key: 'cap', cat: 'mode', name: 'Casquette 3D', price: '15,00 €', dim: 'Front 120 × 65 mm', desc: 'Casquette réglable avec personnalisation bombée sur la face avant.' },
  { key: 'mousePad', cat: 'bureau', name: 'Tapis de souris', price: '10,00 €', dim: '240 × 200 × 3 mm', desc: 'Surface textile ultra-lisse et base en caoutchouc naturel antidérapant.' },
  { key: 'puzzle', cat: 'jeux', name: 'Puzzle 120 pièces', price: '15,00 €', dim: '280 × 195 × 2 mm', badge: 'Cadeau', desc: '120 pièces découpées avec précision sur carton rigide vernis.' },
  { key: 'pencilCase', cat: 'bureau', name: 'Trousse zippée', price: '11,00 €', dim: '210 × 130 × 10 mm', desc: 'Toile résistante avec fermeture éclair solide pour stylos ou accessoires.' },
  { key: 'coaster', cat: 'deco', name: 'Sous-verre carré', price: '8,00 €', dim: '90 × 90 × 3 mm', desc: 'Finition brillante sublimée avec sous-face liège isolante.' },
  { key: 'coasterRound', cat: 'deco', name: 'Sous-verre rond', price: '8,00 €', dim: 'Ø 90 × 3 mm', desc: 'Format circulaire brillant pour embellir votre table.' },
  { key: 'magnetSquare', cat: 'deco', name: 'Aimant carré 5 × 5 cm', price: '6,00 €', dim: '50 × 50 × 2 mm', desc: 'Bloc acrylique transparent aux coins arrondis, image vue par transparence, dos entièrement aimanté noir.' },
  { key: 'aluPlateA4', cat: 'deco', name: 'Plaque aluminium A4', price: '20,00 €', dim: '297 × 210 × 1 mm', desc: 'Aluminium blanc 1 mm imprimé par sublimation, coins arrondis, rendu brillant et durable, à accrocher au mur.' },
  { key: 'keychainRect', cat: 'bureau', name: 'Porte-clés rectangle', price: '6,00 €', dim: '40 × 60 × 3 mm', desc: 'Polymère Unisub FRP haute résistance avec anneau métal.' },
  { key: 'keychainRound', cat: 'bureau', name: 'Porte-clés rond', price: '6,00 €', dim: 'Ø 63.5 × 2.3 mm', desc: 'Unisub FRP rond, impression éclatante sur deux faces.' },
  { key: 'keychainHeart', cat: 'bureau', name: 'Porte-clés Cœur', price: '6,00 €', dim: '57 × 63 mm', desc: 'Forme cœur romantique avec deux faces imprimables.' },
  { key: 'eventWristband', cat: 'jeux', name: 'Bracelet événementiel', price: '6,50 €', dim: '250 × 20 mm', desc: 'Tissu soyeux résistant à l\'eau avec bague de verrouillage.' },
  { key: 'arcadeCabinet', cat: 'jeux', name: 'Borne d\'Arcade Pro', price: '2290,00 €', dim: '600 × 1700 × 700 mm', badge: 'Prestige', desc: 'Borne 2 joueurs complète avec décoration personnalisée sur mesure.' }
];

export function register(app) {
  app.shopThumbnails = {};
  SHOP_ITEMS.forEach(it => {
    app.shopThumbnails[it.key] = getProductThumbnail(it.key);
  });

  app.applyDefaultProductLogo = async function(productKey = app.currentProductKey) {
    if (!productKey || productKey === 'showcase') return;
    const hasCustomImages = (app.imagesList || []).some(img => !img.isDefaultLogo && img.url !== '/logo-graph2print.png' && !img.id?.startsWith('default-logo-') && !(img.name && img.name.toLowerCase().includes('graph2print')));
    if (hasCustomImages) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = '/logo-graph2print.png';
    try {
      await img.decode();
    } catch (_) {
      await new Promise(r => { img.onload = r; img.onerror = r; });
    }

    app.imagesList = [];

    let defSide = 'both';
    if (productKey === 'tshirt3D') defSide = 'A';
    else if (productKey === 'arcadeCabinet') defSide = 'marquee';
    else if (app.product?.twoSided) defSide = 'A';
    else if (app.product?.zones) defSide = app.product.zones[0]?.id || 'both';

    app.imagesList.push({
      id: `default-logo-${Date.now()}`,
      name: 'Logo Graph2Print',
      url: '/logo-graph2print.png',
      isDefaultLogo: true,
      img,
      scale: 0.85,
      scaleX: 0.85,
      scaleY: 0.85,
      x: 0,
      y: 0,
      rotation: 0,
      fitMode: 'contain',
      repeatPattern: false,
      side: defSide
    });

    app.activeImageIndex = 0;
    app.renderImagesList?.();
    app.syncActiveControls?.();
    app.buildTexture?.();
  };

  app.openShop2D = function() {
    const el = document.querySelector('#shop2DOverlay');
    if (!el) return;
    el.hidden = false;
    document.body.classList.add('modal-open');
    app.renderShop2D?.();
  };

  app.closeShop2D = function() {
    const el = document.querySelector('#shop2DOverlay');
    if (el) {
      el.hidden = true;
      document.body.classList.remove('modal-open');
    }
  };
}

export function initialize(app) {
  const overlay = document.querySelector('#shop2DOverlay');
  const openBtn = document.querySelector('#btnShop2D');
  const closeBtn = document.querySelector('#closeShop2DBtn');
  const grid = document.querySelector('#shop2DGrid');
  const filterBtns = document.querySelectorAll('[data-shop-cat]');
  let currentCat = 'all';
  if (!overlay || !grid) return;

  app.renderShop2D = function(cat = currentCat) {
    currentCat = cat;
    grid.innerHTML = '';
    const available = SHOP_ITEMS.filter(it => app?.isProductActive ? app.isProductActive(it.key) : true);
    const filtered = cat === 'all' ? available : available.filter(it => it.cat === cat);
    filtered.forEach(item => {
      const card = document.createElement('article');
      card.className = 'shop-card';
      const thumb = app.shopThumbnails[item.key] || getProductThumbnail(item.key);
      const displayPrice = (app?.getProductPrice && app.getProductPrice(item.key)) || item.price;
      const prodMeta = (app?.productsConfig || []).find(p => p.key === item.key || p.id === item.key);
      const isComingSoon = !!prodMeta?.comingSoon;
      const stock = prodMeta?.stockQuantity !== undefined ? Number.parseInt(prodMeta.stockQuantity) : 10;
      const badgeLabel = isComingSoon ? 'À venir · Simulation 3D' : item.badge;
      const stockTag = isComingSoon
        ? `<span class="shop-card-stock" style="display:inline-block; font-size:10.5px; font-weight:700; color:#7c3aed; background:#f3e8ff; border:1px solid #d8b4fe; padding:2px 8px; border-radius:4px; margin-top:4px;">Bientôt disponible (simulation)</span>`
        : (stock === 0)
          ? `<span class="shop-card-stock" style="display:inline-block; font-size:10.5px; font-weight:700; color:#d97706; background:#fef3c7; border:1px solid #fde047; padding:2px 8px; border-radius:4px; margin-top:4px;">Sur demande - En réappro</span>`
          : `<span class="shop-card-stock" style="display:inline-block; font-size:10.5px; font-weight:600; color:#059669; margin-top:4px;">✓ En stock</span>`;

      card.innerHTML = `
        <div class="shop-card-badge-wrap">${badgeLabel ? `<span class="shop-badge">${badgeLabel}</span>` : '<span></span>'}</div>
        <div class="shop-thumb-3d-wrap">
          <img src="${thumb}" alt="${item.name}" class="shop-thumb-3d-img" />
          <img src="/logo-graph2print.png" alt="Graph2Print" class="shop-thumb-logo-overlay shop-thumb-logo-${item.key}" />
        </div>
        <div class="shop-card-body">
          <h3 class="shop-card-title">${item.name}</h3>
          <p class="shop-card-desc">${item.desc}</p>
          <div class="shop-card-meta"><span class="shop-card-dim">${item.dim}</span><span class="shop-card-price">${displayPrice}</span></div>
          <div style="margin-top:2px;">${stockTag}</div>
        </div>
        <button type="button" class="shop-card-btn primary" data-product="${item.key}">${isComingSoon ? 'Simuler en 3D' : 'Personnaliser cet objet'}</button>
      `;
      card.onclick = () => {
        app.switchToProduct(item.key);
        app.closeShop2D();
        setTimeout(() => {
          app.applyDefaultProductLogo?.(item.key);
        }, 120);
      };
      grid.appendChild(card);
    });
  };

  app.renderShop2D('all');
  filterBtns.forEach(btn => {
    btn.onclick = () => {
      filterBtns.forEach(b => b.classList.toggle('active', b === btn));
      app.renderShop2D(btn.dataset.shopCat);
    };
  });
  openBtn?.addEventListener('click', app.openShop2D);
  closeBtn?.addEventListener('click', app.closeShop2D);
  document.querySelector('#shopGoShowcaseBtn')?.addEventListener('click', () => {
    app.closeShop2D();
    app.switchToProduct('showcase');
  });
  overlay.addEventListener('click', e => { if (e.target === overlay) app.closeShop2D(); });
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && !overlay.hidden) app.closeShop2D(); });
}
