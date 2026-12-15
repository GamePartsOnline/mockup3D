import { formatCleanTitle } from './21-catalog-categories.js';

export function register(app) {
  app.catalogImages = []; app.activeCatalogCategory = 'all'; app.activeSubcategory = 'all';
  app.addImageFromUrl = function(url, name, opt = {}) {
    return new Promise(resolve => {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => {
        const hadDefaultLogo = (app.imagesList || []).some(i => i.isDefaultLogo || i.url === '/logo-graph2print.png' || i.id?.startsWith('default-logo-') || (i.name && i.name.toLowerCase().includes('graph2print')));
        if (hadDefaultLogo) {
          app.imagesList = (app.imagesList || []).filter(i => !i.isDefaultLogo && i.url !== '/logo-graph2print.png' && !i.id?.startsWith('default-logo-') && !(i.name && i.name.toLowerCase().includes('graph2print')));
        }
        const used = new Set(app.imagesList.map(i => i.side));
        let defSide = 'both';
        if (app.currentProductKey === 'arcadeCabinet') defSide = (used.has('left') && !used.has('right')) ? 'right' : 'sides';
        else if (app.product.zones) defSide = app.product.zones.find(z => !used.has(z.id))?.id || app.product.zones[0].id;
        else if (app.product.twoSided) defSide = (used.has('A') && !used.has('B')) ? 'B' : (used.size === 0 ? 'A' : 'both');
        else if (app.currentProductKey === 'tshirt3D') defSide = (used.has('A') && !used.has('B')) ? 'B' : ((used.has('A') && !used.has('heart')) ? 'heart' : 'A');
        const fullBleed = ['mousePad', 'coaster', 'coasterRound', 'magnetSquare', 'aluPlateA4', 'puzzle', 'poster', 'cushion', 'photoFrame', 'pencilCase'].includes(app.currentProductKey);
        const newItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: name || 'Visuel', img,
          sourceUrl: url && url !== '/logo-graph2print.png' ? url : '',
          scale: opt.scale || 1, scaleX: opt.scale || 1, scaleY: opt.scale || 1, x: opt.x || 0, y: opt.y || 0, rotation: opt.rotation || 0,
          fitMode: opt.fitMode || (opt.repeatPattern || fullBleed ? 'cover' : 'contain'), repeatPattern: !!opt.repeatPattern, repeatCount: opt.repeatCount || 3, side: opt.side || defSide
        };
        app.imagesList.push(newItem);
        // Détourage automatique désactivé par défaut pour préserver les nuances de gris et dégradés
        if (opt.removeWhite === true) {
          app.autoKnockoutWhiteIfOpaque?.(newItem);
        }
        app.activeImageIndex = app.imagesList.length - 1;
        app.renderImagesList(); app.syncActiveControls(); app.buildTexture();
        app.setOverlayVisible(document.querySelector('#showTransformFrame')?.checked || false);
        if (!opt.silent) app.showToast(`Visuel "${name}" appliqué`);
        resolve(true);
      };
      img.onerror = () => { if (!opt.silent) app.showToast('Erreur chargement'); resolve(false); };
      img.src = url; }); };
  app.loadCatalogImageDirect = function(url, name, opt = {}) {
    return app.addImageFromUrl(url, name, opt);
  };
}

export function initialize(app) {
  const explorer = document.querySelector('#catalogExplorer'), openBtn = document.querySelector('#openCatalogBtn'), closeBtn = document.querySelector('#closeExplorerBtn');
  const fsBtn = document.querySelector('#toggleCatalogFullscreenBtn');
  const grid = document.querySelector('#catalogGrid'), addBtn = document.querySelector('#adminAddLibraryBtn'), addInput = document.querySelector('#adminLibraryInput');
  const catSelect = document.querySelector('#catalogCategorySelect'), searchInput = document.querySelector('#catalogSearchInput');
  const emptyTrashBtn = document.querySelector('#emptyTrashBtn'), batchApproveBtn = document.querySelector('#batchApproveBtn'), batchPrivateBtn = document.querySelector('#batchPrivateBtn');
  if (app.clientMode && addBtn) addBtn.style.display = 'none';

  const CATALOG_PAGE_SIZE = 24;
  let catalogPage = 1;

  fsBtn?.addEventListener('click', () => {
    explorer?.classList.toggle('is-fullscreen');
    const isFs = explorer?.classList.contains('is-fullscreen');
    if (fsBtn) {
      fsBtn.textContent = isFs ? 'Réduire' : 'Plein écran';
      fsBtn.title = isFs ? 'Réduire la vue latérale' : 'Basculer en plein écran';
    }
  });

  openBtn?.addEventListener('click', () => {
    if (explorer) {
      explorer.hidden = false;
      explorer.removeAttribute('hidden');
      explorer.classList.add('is-fullscreen');
      if (fsBtn) {
        fsBtn.textContent = 'Réduire';
        fsBtn.title = 'Réduire la vue latérale';
      }
    }
    catalogPage = 1;
    app.activeCatalogCategory = 'all';
    app.activeSubcategory = 'all'; loadCatalog();
  });
  closeBtn?.addEventListener('click', () => { if (explorer) { explorer.hidden = true; explorer.setAttribute('hidden', ''); } });
  searchInput?.addEventListener('input', () => { catalogPage = 1; renderCatalog(); });

  setTimeout(() => {
    if (window.location.hash === '#catalog' || window.location.search.includes('catalog')) {
      openBtn?.click();
    }
  }, 400);

  async function loadCatalog() {
    await app.loadCatalogCategories?.();
    try {
      const res = await fetch('/api/catalog-images');
      if (res.ok) { const list = await res.json(); if (Array.isArray(list)) app.catalogImages = list; }
    } catch {}
    renderCatalog();
  }
  async function persistCatalog() {
    try {
      const res = await fetch('/api/catalog-images', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(app.catalogImages) });
      if (res.ok) { const data = await res.json(); if (Array.isArray(data.items)) app.catalogImages = data.items; }
    } catch {}
    renderCatalog();
  }
  app.persistCatalog = persistCatalog;
  app.renderCatalog = renderCatalog;
  app.loadCatalog = loadCatalog;

  function updateCategoryDropdown(activeItems, trashCount, pendingCount, privateCount) {
    if (!catSelect) return;
    const curVal = app.activeCatalogCategory, curSub = app.activeSubcategory;
    const hasProduct = app.currentProductKey && app.currentProductKey !== 'showcase';
    const scopedActive = hasProduct ? activeItems.filter(x => (app.isVisualCompatible ? app.isVisualCompatible(x, app.currentProductKey) : true)) : activeItems;

    let html = `<option value="all">Tous les visuels (${scopedActive.length})</option>`;
    if (!app.clientMode) {
      html += `<option value="pending" ${curVal === 'pending' ? 'selected' : ''} style="color:#d97706;font-weight:700;">Nouveaux à valider (${pendingCount})</option>`;
      html += `<option value="private" ${curVal === 'private' ? 'selected' : ''} style="color:#6366f1;font-weight:700;">Visuels privés studio (${privateCount})</option>`;
    }

    const cats = (app.catalogCategories || []).slice().sort((a, b) => (typeof a === 'string' ? a : a.name).localeCompare(typeof b === 'string' ? b : b.name, 'fr', { sensitivity: 'base' }));
    cats.forEach(cat => {
      const name = typeof cat === 'string' ? cat : cat.name;
      const subs = ((typeof cat === 'object' && Array.isArray(cat.subs)) ? cat.subs.slice() : []).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));
      const catCount = scopedActive.filter(x => x.category === name || x.category2 === name || (Array.isArray(x.categories) && x.categories.includes(name))).length;
      if (catCount > 0) {
        html += `<option value="cat:${name}" ${curVal === name && curSub === 'all' ? 'selected' : ''}>${name} (${catCount})</option>`;
        subs.forEach(s => {
          const subCount = scopedActive.filter(x => (x.category === name || x.category2 === name || (Array.isArray(x.categories) && x.categories.includes(name))) && (x.subcategory || '').toLowerCase() === s.toLowerCase()).length;
          if (subCount > 0) html += `<option value="sub:${name}:${s}" ${curVal === name && curSub.toLowerCase() === s.toLowerCase() ? 'selected' : ''}>&nbsp;&nbsp;└ ${s} (${subCount})</option>`;
        });
      }
    });
    if (!app.clientMode) {
      html += `<option value="trash" ${curVal === 'trash' ? 'selected' : ''} style="color:#ef4444;font-weight:700;">Corbeille (${trashCount})</option>`;
    }
    catSelect.innerHTML = html;
  }

  function renderCatalog() {
    if (!grid) return;
    grid.innerHTML = '';
    const q = (searchInput?.value || '').toLowerCase().trim();
    const isTrash = app.activeCatalogCategory === 'trash', isPending = app.activeCatalogCategory === 'pending', isPrivate = app.activeCatalogCategory === 'private';
    if (emptyTrashBtn) emptyTrashBtn.style.display = (isTrash && !app.clientMode) ? 'inline-block' : 'none';

    const activeItems = app.catalogImages.filter(x => x.status === 'approved');
    const trashItems = app.catalogImages.filter(x => x.status === 'trash');
    const pendingItems = app.catalogImages.filter(x => x.status === 'pending');
    const privateItems = app.catalogImages.filter(x => x.status === 'private');
    updateCategoryDropdown(activeItems, trashItems.length, pendingItems.length, privateItems.length);

    let baseList = isTrash ? trashItems : isPending ? pendingItems : isPrivate ? privateItems : app.clientMode ? activeItems : app.catalogImages.filter(x => x.status !== 'trash');
    const filtered = baseList.filter(item => {
      if (isTrash || isPending || isPrivate) return !q || item.name.toLowerCase().includes(q);
      if (app.clientMode && (item.status === 'pending' || item.status === 'private')) return false;

      // FILTRE STRICT : impossible de voir l'image si le produit n'est pas sélectionné
      if (app.currentProductKey && app.currentProductKey !== 'showcase') {
        if (app.isVisualCompatible && !app.isVisualCompatible(item, app.currentProductKey)) {
          return false;
        }
      }

      if (app.activeCatalogCategory !== 'all' && app.activeCatalogCategory !== 'current_product') {
        const matchesCat = item.category === app.activeCatalogCategory ||
          item.category2 === app.activeCatalogCategory ||
          (Array.isArray(item.categories) && item.categories.includes(app.activeCatalogCategory));
        if (!matchesCat) return false;
      }
      if (app.activeSubcategory && app.activeSubcategory !== 'all' && (item.subcategory || '').toLowerCase() !== app.activeSubcategory.toLowerCase()) return false;
      return !q || item.name.toLowerCase().includes(q) || (item.category || '').toLowerCase().includes(q) || (item.category2 || '').toLowerCase().includes(q) || (item.subcategory || '').toLowerCase().includes(q);
    });

    if (batchApproveBtn && batchPrivateBtn) {
      const showBatch = !app.clientMode && (isPending || isPrivate) && filtered.length > 0;
      batchApproveBtn.style.display = showBatch ? 'inline-block' : 'none';
      batchPrivateBtn.style.display = showBatch ? 'inline-block' : 'none';
      batchApproveBtn.onclick = async () => { filtered.forEach(it => { it.status = 'approved'; }); await persistCatalog(); app.showToast(`${filtered.length} visuel(s) validé(s)`); };
      batchPrivateBtn.onclick = async () => { filtered.forEach(it => { it.status = 'private'; }); await persistCatalog(); app.showToast(`${filtered.length} visuel(s) en privé`); };
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / CATALOG_PAGE_SIZE));
    if (catalogPage > totalPages) catalogPage = totalPages;
    if (catalogPage < 1) catalogPage = 1;
    const startIdx = (catalogPage - 1) * CATALOG_PAGE_SIZE;
    const pageItems = filtered.slice(startIdx, startIdx + CATALOG_PAGE_SIZE);

    pageItems.forEach(item => {
      const card = document.createElement('div'); card.className = 'catalog-item-card';
      const thumb = document.createElement('img'); thumb.src = item.url; thumb.alt = item.name; thumb.loading = 'lazy'; thumb.decoding = 'async'; card.appendChild(thumb);
      const title = document.createElement('span'); title.className = 'catalog-item-name'; title.textContent = item.name;
      if (!app.clientMode) {
        title.style.cursor = 'pointer'; title.title = 'Cliquer pour renommer rapidement';
        title.onclick = async e => {
          e.stopPropagation();
          const n = await app.customPrompt?.(`Nouveau nom pour "${item.name}" :`, item.name, { title: 'Renommer le visuel' });
          if (n && n.trim() && n.trim() !== item.name) { item.name = n.trim(); await persistCatalog(); app.showToast(`Renommé en "${item.name}"`); }
        };
      }
      card.appendChild(title);
      const subInfo = document.createElement('span'); subInfo.className = 'catalog-item-subcat';
      subInfo.textContent = item.subcategory ? `${item.category} › ${item.subcategory}` : (item.category || 'Nouveau'); card.appendChild(subInfo);
      const badgeType = isTrash ? ['Corbeille', '#ef4444'] : item.status === 'pending' ? ['À valider', '#f59e0b'] : item.status === 'private' ? ['Privé', '#6366f1'] : (item.isNew || item.category === 'Nouveau') ? ['Nouveau', '#10b981'] : item.repeatPattern ? ['Motif', ''] : null;
      if (badgeType) { const b = document.createElement('span'); b.className = 'catalog-item-badge'; if (badgeType[1]) b.style.background = badgeType[1]; b.textContent = badgeType[0]; card.appendChild(b); }

      const canEdit = !app.clientMode || window.location.pathname.startsWith('/admin') || ['localhost', '127.0.0.1'].includes(window.location.hostname);
      if (canEdit) {
        if (isTrash) {
          const act = document.createElement('div'); act.style.cssText = 'display:flex;gap:4px;margin-top:6px;width:100%;';
          const resBtn = document.createElement('button'); resBtn.className = 'cat-btn-sm'; resBtn.style.cssText = 'flex:1;background:#10b981;color:#fff;'; resBtn.textContent = 'Restaurer';
          resBtn.onclick = async e => { e.stopPropagation(); item.status = 'approved'; await persistCatalog(); app.showToast(`"${item.name}" restauré`); };
          const delBtn = document.createElement('button'); delBtn.className = 'cat-btn-sm cat-btn-danger'; delBtn.textContent = '✕'; delBtn.title = 'Supprimer';
          delBtn.onclick = async e => {
            e.stopPropagation();
            const ok = await app.customConfirm?.(`Supprimer définitivement "${item.name}" ?`, { danger: true, confirmText: 'Supprimer' });
            if (ok) { app.catalogImages = app.catalogImages.filter(x => x.id !== item.id); await persistCatalog(); }
          };
          act.append(resBtn, delBtn); card.appendChild(act);
        } else {
          const topActions = document.createElement('div'); topActions.style.cssText = 'position:absolute;top:6px;right:6px;display:flex;gap:4px;';
          if (item.status === 'pending') {
            const okBtn = document.createElement('button'); okBtn.type = 'button'; okBtn.className = 'cat-btn-sm'; okBtn.style.cssText = 'background:#10b981;color:#fff;font-weight:700;padding:2px 6px;';
            okBtn.textContent = '✓'; okBtn.title = 'Valider et publier';
            okBtn.onclick = async e => { e.stopPropagation(); item.status = 'approved'; await persistCatalog(); app.showToast(`"${item.name}" validé`); };
            const privBtn = document.createElement('button'); privBtn.type = 'button'; privBtn.className = 'cat-btn-sm'; privBtn.style.cssText = 'background:#fef3c7;color:#92400e;border-color:#fde047;font-weight:700;padding:2px 6px;';
            privBtn.textContent = 'Privé'; privBtn.title = 'Passer en privé';
            privBtn.onclick = async e => { e.stopPropagation(); item.status = 'private'; await persistCatalog(); app.showToast(`"${item.name}" en privé`); };
            topActions.append(okBtn, privBtn);
          }
          const editBtn = document.createElement('button'); editBtn.type = 'button'; editBtn.className = 'card-btn'; editBtn.textContent = '✎'; editBtn.title = 'Fiche du visuel';
          editBtn.onclick = e => { e.stopPropagation(); app.openVisualEditModal?.(item); };
          topActions.appendChild(editBtn); card.appendChild(topActions);
        }
      }

      card.addEventListener('click', e => {
        if (!e.target.closest('button') && !isTrash) {
          if (app.currentProductKey === 'showcase') {
            const targets = Array.isArray(item.compatibleProducts) ? item.compatibleProducts.filter(p => p !== 'all') : [];
            if (targets.length === 1 || (targets.length === 2 && targets.includes('coaster') && targets.includes('coasterRound'))) {
              const targetKey = targets[0];
              app.switchToProduct(targetKey);
              app.addImageFromUrl(item.url, item.name, { repeatPattern: item.repeatPattern, compatibleProducts: item.compatibleProducts });
              app.showToast(`Ouverture automatique : ${app.productDefinitions[targetKey]?.name || targetKey}`);
            } else {
              app.showToast('Sélectionnez d’abord un objet dans le Showroom 3D ou la Boutique pour appliquer ce visuel');
              app.openShop2D?.();
            }
            if (explorer) { explorer.hidden = true; explorer.setAttribute('hidden', ''); }
            return;
          }

          app.addImageFromUrl(item.url, item.name, { repeatPattern: item.repeatPattern, compatibleProducts: item.compatibleProducts });
          if (explorer) { explorer.hidden = true; explorer.setAttribute('hidden', ''); }
        }
      });
      grid.appendChild(card);
    });

    let pager = document.querySelector('#catalogPagination');
    if (!pager && grid.parentNode) {
      pager = document.createElement('div');
      pager.id = 'catalogPagination';
      pager.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;padding:12px 8px;';
      grid.parentNode.insertBefore(pager, grid.nextSibling);
    }
    if (pager) {
      pager.innerHTML = '';
      if (filtered.length > CATALOG_PAGE_SIZE) {
        pager.style.display = 'flex';
        const prevBtn = document.createElement('button');
        prevBtn.type = 'button';
        prevBtn.className = 'cat-btn-sm cat-btn-light';
        prevBtn.style.minHeight = '44px';
        prevBtn.textContent = 'Précédent';
        prevBtn.disabled = catalogPage <= 1;
        prevBtn.onclick = () => { catalogPage--; renderCatalog(); grid.scrollTop = 0; };

        const info = document.createElement('span');
        info.style.cssText = 'font-size:12.5px;font-weight:700;color:#475569;';
        info.textContent = `Page ${catalogPage} / ${totalPages} (${filtered.length} visuels)`;

        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'cat-btn-sm cat-btn-light';
        nextBtn.style.minHeight = '44px';
        nextBtn.textContent = 'Suivant';
        nextBtn.disabled = catalogPage >= totalPages;
        nextBtn.onclick = () => { catalogPage++; renderCatalog(); grid.scrollTop = 0; };

        pager.append(prevBtn, info, nextBtn);
      } else {
        pager.style.display = 'none';
      }
    }
  }
  app.renderCatalog = renderCatalog;

  catSelect?.addEventListener('change', () => {
    const val = catSelect.value;
    if (val === 'all' || val === 'current_product' || val === 'pending' || val === 'private' || val === 'trash') { app.activeCatalogCategory = val; app.activeSubcategory = 'all'; }
    else if (val.startsWith('cat:')) { app.activeCatalogCategory = val.slice(4); app.activeSubcategory = 'all'; }
    else if (val.startsWith('sub:')) { const p = val.split(':'); app.activeCatalogCategory = p[1]; app.activeSubcategory = p[2]; }
    catalogPage = 1;
    renderCatalog();
  });
  emptyTrashBtn?.addEventListener('click', async () => {
    const count = app.catalogImages.filter(x => x.status === 'trash').length;
    if (count === 0) return;
    const ok = await app.customConfirm?.(`Supprimer définitivement les ${count} visuel(s) de la corbeille ?`, { danger: true, confirmText: 'Vider la corbeille' });
    if (ok) {
      app.catalogImages = app.catalogImages.filter(x => x.status !== 'trash');
      app.activeCatalogCategory = 'all'; catalogPage = 1; await persistCatalog(); app.showToast('Corbeille vidée');
    }
  });
  addBtn?.addEventListener('click', () => addInput?.click());
  addInput?.addEventListener('change', async e => {
    const files = Array.from(e.target.files || []); if (!files.length) return;
    for (const file of files) {
      const dataUrl = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => res(null); r.readAsDataURL(file); });
      if (dataUrl) app.catalogImages.unshift({ id: `visuel-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: formatCleanTitle(file.name), url: dataUrl, category: 'Nouveau', subcategory: '', repeatPattern: false, status: 'pending', compatibleProducts: ['all'] });
    }
    e.target.value = ''; app.activeCatalogCategory = 'pending'; catalogPage = 1; await persistCatalog();
    app.showToast(`${files.length} visuel(s) importé(s)`);
  });
}
