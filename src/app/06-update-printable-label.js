// Shared application state is supplied by the entry point.
export function register(app) {
app.updatePrintableLabel = function updatePrintableLabel() {
  const printable = app.product.printable || app.productDefinitions[app.currentProductKey].printable;
  if (app.currentProductKey === 'tshirt3D') {
    const orientation = document.querySelector('#tshirtOrientation').value === 'landscape' ? 'paysage' : 'portrait';
    document.querySelector('#productDimensions').textContent = 'Zone devant et dos : A4 ' + orientation + ' (' + printable.join(' × ') + ' mm)';
  }
  if (Array.isArray(printable)) {
    document.querySelector('#wrapDimensions').textContent = 'Visuel déroulé (' + printable.join(' × ') + ' mm)';
  }
};
}

export function initialize(app) {
document.querySelector('#imageInput').addEventListener('change', async e => {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  const hadDefaultLogo = (app.imagesList || []).some(i => i.isDefaultLogo || i.url === '/logo-graph2print.png' || i.id?.startsWith('default-logo-') || (i.name && i.name.toLowerCase().includes('graph2print')));
  if (hadDefaultLogo) {
    app.imagesList = (app.imagesList || []).filter(i => !i.isDefaultLogo && i.url !== '/logo-graph2print.png' && !i.id?.startsWith('default-logo-') && !(i.name && i.name.toLowerCase().includes('graph2print')));
  }
  const lowRes = [];
  for (const file of files) {
    const url = URL.createObjectURL(file);
    await new Promise(resolve => {
      const img = new Image();
      img.onload = () => {
        let defSide = 'both';
        if (app.product.zones) {
          const used = new Set(app.imagesList.map(i => i.side));
          const nextZone = app.product.zones.find(z => !used.has(z.id));
          defSide = nextZone ? nextZone.id : app.product.zones[0].id;
        } else if (app.product.twoSided) {
          const used = new Set(app.imagesList.map(i => i.side));
          defSide = (used.has('A') && !used.has('B')) ? 'B' : (used.size === 0 ? 'A' : 'both');
        } else if (app.currentProductKey === 'tshirt3D') {
          const used = new Set(app.imagesList.map(i => i.side));
          defSide = (used.has('A') && !used.has('B')) ? 'B' : ((used.has('A') && !used.has('heart')) ? 'heart' : 'A');
        }
        const fullBleed = ['mousePad', 'coaster', 'coasterRound', 'magnetSquare', 'aluPlateA4', 'puzzle', 'poster', 'cushion', 'photoFrame', 'pencilCase'].includes(app.currentProductKey);
        const item = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name, mime: file.type || '', originalFile: file, img, scale: 1, scaleX: 1, scaleY: 1, x: 0, y: 0, rotation: 0, fitMode: fullBleed ? 'cover' : 'contain',
          side: defSide
        };
        app.imagesList.push(item);
        // Détourage automatique désactivé par défaut : préserve les nuances de gris et teintes d'origine
        const res = app.getImageResolutionInfo?.(item);
        if (res && res.status === 'danger') lowRes.push(`${file.name} (${res.width}×${res.height} px)`);
        resolve();
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(); };
      img.src = url;
    });
  }
  e.target.value = '';
  app.activeImageIndex = app.imagesList.length - 1;
  app.renderImagesList(); app.syncActiveControls(); app.buildTexture();
  app.setOverlayVisible(document.querySelector('#showTransformFrame').checked);
  if (lowRes.length) {
    app.showToast(`Attention : résolution faible détectée sur ${lowRes.join(', ')}. Risque de flou à l'impression.`);
  } else {
    app.showToast(`${files.length} image(s) ajoutée(s)`);
  }
});
document.querySelector('#productSelect').onchange = e => {
  if (app.clientMode && !e.detail?.initial) app.clientSelectedProduct = e.target.value !== 'showcase';
  app.currentProductKey = e.target.value; app.scene.remove(app.product.group); app.product.group.traverse(child => child.geometry?.dispose());
  const definition = app.productDefinitions[app.currentProductKey]; app.product = definition.create(app); app.scene.add(app.product.group);
  if (app.currentProductKey === 'showcase') app.refreshShowcaseVisibility?.();
  document.querySelector('#productDimensions').textContent = Array.isArray(definition.dimensions) ? `${definition.dimensions.join(' × ')} mm` : definition.dimensions;
  document.querySelector('#tshirtOrientationWrap').hidden = app.currentProductKey !== 'tshirt3D';
  document.querySelector('#loadTshirtExample').hidden = app.currentProductKey !== 'tshirt3D';
  if (app.currentProductKey === 'tshirt3D') document.querySelector('#tshirtOrientation').value = 'portrait';
  app.updatePrintableLabel();

  const priceMap = {
    mug11oz: '13,00 €', mousePad: '10,00 €', keychainRect: '6,00 €', keychainRound: '6,00 €',
    keychainHeart: '6,00 €', tshirt3D: '20,00 €', cap: '15,00 €', poster: '25,00 €',
    puzzle: '15,00 €', coaster: '8,00 €', coasterRound: '8,00 €', magnetSquare: '6,00 €', aluPlateA4: '20,00 €', pencilCase: '11,00 €',
    cushion: '17,00 €', arcadeCabinet: '2 290,00 €', eventWristband: '6,50 €'
  };
  const priceContainer = document.querySelector('#productPriceContainer');
  const priceEl = document.querySelector('#productPrice');
  if (priceContainer) {
    priceContainer.style.display = app.currentProductKey === 'showcase' ? 'none' : 'inline-block';
    if (priceEl && app.currentProductKey !== 'showcase') priceEl.textContent = priceMap[app.currentProductKey] || '-- €';
  }

  const isMug = app.currentProductKey === 'mug11oz';
  const isArcade = app.currentProductKey === 'arcadeCabinet';
  const isShowcase = app.currentProductKey === 'showcase';
  if (app.controls) {
    app.controls.enableRotate = true; app.controls.enablePan = true; app.controls.enableZoom = true;
    app.controls.minDistance = isShowcase ? 1.0 : 0.2;
    app.controls.maxDistance = isShowcase ? 8.2 : 12.0;
    app.controls.minPolarAngle = isShowcase ? Math.PI * 0.15 : 0;
    app.controls.maxPolarAngle = isShowcase ? Math.PI * 0.60 : Math.PI;
    app.controls.minAzimuthAngle = isShowcase ? -Math.PI * 0.35 : -Infinity;
    app.controls.maxAzimuthAngle = isShowcase ? Math.PI * 0.35 : Infinity;
    app.applyTouchControls?.();
  }
  if (isShowcase && app.backgroundTexture) { app.backgroundTexture.dispose(); app.backgroundTexture = null; }
  app.updateSceneBackground?.();
  const btnShowcase = document.querySelector('#btnShowcaseTable'), btnBack = document.querySelector('#btnBackToShowroom');
  if (btnShowcase) { btnShowcase.style.opacity = isShowcase ? '0.6' : '1'; btnShowcase.title = isShowcase ? 'Showroom 3D actif' : 'Retourner au Showroom 3D'; }
  if (btnBack) btnBack.style.display = isShowcase ? 'none' : 'inline-flex';
  const simpleNoelWrap = document.querySelector('#simpleNoelToggleWrap');
  if (simpleNoelWrap) simpleNoelWrap.style.display = isShowcase ? 'inline-flex' : 'none';
  const nameEl = document.querySelector('#activeProductName'); if (nameEl) nameEl.textContent = isShowcase ? 'Le Showroom 3D' : (definition.name || 'Objet personnalisé');
  const priceBadge = document.querySelector('#activeProductPriceBadge');
  if (priceBadge) {
    if (isShowcase || !priceMap[app.currentProductKey]) {
      priceBadge.style.display = 'none';
    } else {
      priceBadge.style.display = 'inline-block';
      priceBadge.textContent = priceMap[app.currentProductKey];
    }
  }
  const curMeta = (app?.productsConfig || []).find(p => p.key === app.currentProductKey || p.id === app.currentProductKey);
  const isComingSoon = !!curMeta?.comingSoon;
  ['#submitCreation', '#simpleSubmitBtn'].forEach(sel => {
    const btn = document.querySelector(sel);
    if (!btn) return;
    if (!btn.dataset.origLabel) btn.dataset.origLabel = btn.textContent;
    btn.textContent = isComingSoon ? 'Bientôt disponible (simulation)' : btn.dataset.origLabel;
    btn.classList.toggle('coming-soon-disabled', isComingSoon);
  });

  document.querySelector('#handleColorWrap').hidden = !isMug;
  document.querySelector('#innerColorWrap').hidden = !isMug;
  document.querySelector('#quickPalette').hidden = !isMug;

  const stockNote = document.querySelector('#stockNote');
  if (stockNote) stockNote.style.display = (isArcade || isShowcase) ? 'none' : 'block';
  const topColorWrap = document.querySelector('#topColorWrap');
  if (topColorWrap) topColorWrap.style.display = (isArcade || isShowcase) ? 'none' : 'flex';
  const baseColorWrap = document.querySelector('#baseColorWrap');
  if (baseColorWrap) baseColorWrap.style.display = (isArcade || isShowcase || !app.product.hasBaseColor) ? 'none' : 'flex';

  const arcadeControlsWrap = document.querySelector('#arcadeControlsWrap');
  if (arcadeControlsWrap) arcadeControlsWrap.hidden = !isArcade;
  const arcadeGlowWrap = document.querySelector('#arcadeGlowWrap');
  if (arcadeGlowWrap) arcadeGlowWrap.hidden = !isArcade;
  if (isArcade) {
    if (app.arcadeMirrorSideB === undefined) app.arcadeMirrorSideB = true;
    const chk = document.querySelector('#arcadeMirrorSideB');
    if (chk) chk.checked = app.arcadeMirrorSideB;
    const sChk = document.querySelector('#simpleArcadeMirrorSideB');
    if (sChk) sChk.checked = app.arcadeMirrorSideB;
  }

  const defaultBaseColors = {
    mousePad: '#101318', coaster: '#3d2b1f', coasterRound: '#3d2b1f',
    puzzle: '#e0d6c8', arcadeCabinet: '#111111', cap: '#1e293b'
  };
  const baseCol = defaultBaseColors[app.currentProductKey] || '#ffffff';
  document.querySelector('#baseColor').value = baseCol;
  document.querySelector('#topColor').value = '#ffffff';
  if (app.product.baseMaterial) app.product.baseMaterial.color.set(baseCol);
  if (app.product.topMaterial && !isArcade) app.product.topMaterial.color.set('#ffffff');

  if (isMug) {
    document.querySelector('#handleColor').value = '#ffffff';
    document.querySelector('#innerColor').value = '#ffffff';
    if (app.product.handleMaterial) app.product.handleMaterial.color.set('#ffffff');
    if (app.product.innerMaterial) app.product.innerMaterial.color.set('#ffffff');
  }
  if (isArcade) {
    ['#j1Color','#b2Color'].forEach(id => { const el = document.querySelector(id); if (el) el.value = '#ff0000'; });
    ['#j2Color','#b1Color'].forEach(id => { const el = document.querySelector(id); if (el) el.value = '#0055ff'; });
    if (document.querySelector('#arcadeGlow')) document.querySelector('#arcadeGlow').checked = false;
  }

  // Réinitialisation de l'animation de rotation
  const autoRotateEl = document.querySelector('#autoRotate');
  if (autoRotateEl && autoRotateEl.checked) {
    autoRotateEl.checked = false;
    if (app.controls) app.controls.autoRotate = false;
  }
  const viewAngleEl = document.querySelector('#viewAngle');
  if (viewAngleEl) { viewAngleEl.value = 45; document.querySelector('#angleValue').value = '45°'; }
  const rotModeEl = document.querySelector('#rotationMode');
  if (rotModeEl) rotModeEl.value = 'horizontal';
  const revEl = document.querySelector('#reverse');
  if (revEl) revEl.checked = false;

  const isTwoSided = !!app.product.twoSided;
  const hasZones = !!app.product.zones;

  // Réinitialisation des faces/zones orphelines pour les calques existants
  app.imagesList.forEach(item => {
    if (hasZones) {
      if (!app.product.zones.some(z => z.id === item.side) && item.side !== 'both') {
        item.side = app.product.zones[0].id;
      }
    } else if (isTwoSided) {
      if (item.side !== 'A' && item.side !== 'B' && item.side !== 'both') item.side = 'both';
    } else {
      item.side = 'both';
    }
  });

  if (app.textParams) {
    if (hasZones) {
      if (!app.product.zones.some(z => z.id === app.textParams.side) && app.textParams.side !== 'both') {
        app.textParams.side = app.product.zones[0].id;
      }
    } else if (isTwoSided) {
      if (app.textParams.side !== 'A' && app.textParams.side !== 'B' && app.textParams.side !== 'both') {
        app.textParams.side = 'both';
      }
    } else {
      app.textParams.side = 'both';
    }
  }

  const viewFaceA = document.querySelector('#viewFaceA');
  const viewFaceB = document.querySelector('#viewFaceB');
  if (viewFaceA) viewFaceA.style.display = (isTwoSided || hasZones) ? 'inline-block' : 'none';
  if (viewFaceB) viewFaceB.style.display = (isTwoSided || hasZones) ? 'inline-block' : 'none';

  // Custom labels for view buttons if zones
  if (viewFaceA) viewFaceA.innerHTML = hasZones ? '<span style="font-weight:900;margin-right:4px;">A</span> Face Avant' : '<span style="font-weight:900;margin-right:4px;">A</span> Face A';
  if (viewFaceB) viewFaceB.innerHTML = hasZones ? '<span style="font-weight:900;margin-right:4px;">B</span> Côtés' : '<span style="font-weight:900;margin-right:4px;">B</span> Face B';

  const textSideSelect = document.querySelector('#textSideSelect');
  const simpleTextSide = document.querySelector('#simpleTextSide');
  const simpleTextSideWrap = document.querySelector('#simpleTextSideWrap');
  const showTextSide = (isTwoSided || hasZones);
  if (textSideSelect) textSideSelect.style.display = showTextSide ? 'inline-block' : 'none';
  if (simpleTextSideWrap) simpleTextSideWrap.style.display = showTextSide ? 'flex' : 'none';

  let sideHtml = '';
  if (app.currentProductKey === 'tshirt3D') {
    sideHtml = '<option value="A">Ventre (Devant)</option><option value="B">Dos</option><option value="heart">Cœur</option><option value="both">Deux faces (Ventre + Dos)</option>';
  } else if (app.currentProductKey === 'arcadeCabinet') {
    sideHtml = '<option value="sides">Les deux côtés (Miroir auto)</option><option value="left">Côté Gauche (Côté A)</option><option value="right">Côté Droit (Côté B)</option><option value="marquee">Fronton Haut (Marquee)</option><option value="front">Porte / Face Avant</option><option value="both">Toutes zones</option>';
  } else if (hasZones) {
    sideHtml = '<option value="both">Toutes zones</option>' + app.product.zones.map(z => `<option value="${z.id}">${z.label}</option>`).join('');
  } else if (isTwoSided) {
    sideHtml = '<option value="both">Deux faces</option><option value="A">Face A (Avant)</option><option value="B">Face B (Arrière)</option>';
  }
  if (textSideSelect && sideHtml) textSideSelect.innerHTML = sideHtml;
  if (simpleTextSide && sideHtml) simpleTextSide.innerHTML = sideHtml;

  app.floor.position.y = isMug ? -0.002 : (isArcade || isShowcase) ? -0.835 : -0.09;

  // Purge stricte des visuels non autorisés sur le nouveau produit sélectionné
  if (app.imagesList && app.imagesList.length > 0 && app.currentProductKey && app.currentProductKey !== 'showcase') {
    const kept = [];
    const removedNames = [];
    for (const item of app.imagesList) {
      let isCompat = true;
      if (app.isVisualCompatible) {
        let targets = item.compatibleProducts;
        if (!targets && app.catalogImages) {
          const catItem = app.catalogImages.find(c => c.url === item.url || c.name === item.name);
          if (catItem) targets = catItem.compatibleProducts;
        }
        const meta = { ...item, compatibleProducts: targets || ['all'] };
        isCompat = app.isVisualCompatible(meta, app.currentProductKey);
      }
      if (isCompat) {
        kept.push(item);
      } else {
        removedNames.push(item.name || 'Visuel');
      }
    }
    if (removedNames.length > 0) {
      app.imagesList = kept;
      app.activeImageIndex = app.imagesList.length ? Math.max(0, app.imagesList.length - 1) : -1;
      app.showToast(`Visuel non autorisé sur ce support retiré : ${removedNames.join(', ')}`);
    }
  }

  app.renderImagesList();
  app.syncActiveControls?.();
  if (app.imagesList.length > 0 || app.textParams.text.trim()) app.buildTexture();
  app.homeView(true); app.setOverlayVisible(document.querySelector('#showTransformFrame').checked);
  app.updateWrapPreviewWidget(app.texture?.image);
  app.updateClientGuide();
};
document.querySelector('#tshirtOrientation').addEventListener('change', e => {
  if (app.currentProductKey !== 'tshirt3D') return;
  app.product.setPrintOrientation(e.target.value);
  app.updatePrintableLabel();
  if (app.imagesList.length || app.textParams.text.trim()) app.buildTexture();
  app.showToast('Zone A4 ' + (e.target.value === 'landscape' ? 'paysage' : 'portrait') + ' appliquée aux deux faces');
});
document.querySelector('#showTransformFrame').addEventListener('change', e => {
  app.setOverlayVisible(e.target.checked);
  if (e.target.checked) app.updateOverlay();
  app.showToast(e.target.checked ? 'Cadre de sélection activé' : 'Cadre de sélection masqué');
});
document.querySelector('#repeatPattern')?.addEventListener('change', e => {
  const active = app.getActiveImage();
  if (!active) return;
  active.repeatPattern = e.target.checked;
  const repCtrl = document.querySelector('#repeatCountControl');
  if (repCtrl) repCtrl.hidden = !e.target.checked;
  app.requestBuildTexture();
  app.showToast(e.target.checked ? 'Mode motif répété activé' : 'Mode motif répété désactivé');
});
document.querySelector('#repeatCount')?.addEventListener('input', e => {
  const active = app.getActiveImage();
  if (!active) return;
  active.repeatCount = Number(e.target.value) || 3;
  const repVal = document.querySelector('#repeatCountValue');
  if (repVal) repVal.value = `${active.repeatCount} × ${active.repeatCount}`;
  app.requestBuildTexture();
});
document.querySelectorAll('[data-fit]').forEach(btn => btn.onclick = () => {
  const active = app.getActiveImage();
  if (!active) return;
  active.fitMode = btn.dataset.fit;
  document.querySelectorAll('[data-fit]').forEach(x => x.classList.toggle('active', x === btn));
  app.resetActiveImage(true);
});
app.sliders = { scale: ['scaleValue', v => `${v} %`, v => v / 100], posX: ['posXValue', v => `${v} %`, v => v / 100], posY: ['posYValue', v => `${v} %`, v => v / 100], rotation: ['rotationValue', v => `${v}°`, Number] };
Object.entries(app.sliders).forEach(([id, [out, format, convert]]) => document.querySelector(`#${id}`).addEventListener('input', e => {
  const active = app.getActiveImage();
  if (!active) return;
  if (id === 'scale') {
    const val = convert(e.target.value);
    active.scale = val;
    active.scaleX = val;
    active.scaleY = val;
  } else {
    active[id === 'posX' ? 'x' : id === 'posY' ? 'y' : id] = convert(e.target.value);
  }
  document.querySelector(`#${out}`).value = format(e.target.value);
  app.requestBuildTexture();
}));

const urlParams = new URLSearchParams(window.location.search);
const urlProduct = urlParams.get('product');
const urlImage = urlParams.get('image');
const urlImageName = urlParams.get('name') || 'Motif Graph2Print';

if (urlProduct && app.productDefinitions?.[urlProduct]) {
  const sel = document.querySelector('#productSelect');
  if (sel) sel.value = urlProduct;
}

if ((urlProduct && app.productDefinitions?.[urlProduct]) || urlImage) {
  setTimeout(() => {
    if (urlProduct && app.productDefinitions?.[urlProduct]) {
      const sel = document.querySelector('#productSelect');
      if (sel && app.currentProductKey !== urlProduct) {
        sel.value = urlProduct;
        sel.dispatchEvent(new Event('change'));
      }
      if (app.clientMode) app.clientSelectedProduct = true;
    }
    if (urlImage && (urlImage.startsWith('https://graph2print.com/images/') || urlImage.startsWith('http://127.0.0.1:4321/images/'))) {
      app.addImageFromUrl?.(`/api/import-g2p-image?url=${encodeURIComponent(urlImage)}`, urlImageName);
    }
  }, 220);
}
}
