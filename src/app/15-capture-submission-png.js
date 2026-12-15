// Shared application state is supplied by the entry point.
export function register(app) {
app.captureSubmissionPng = async function captureSubmissionPng() {
  const size = new app.THREE.Vector2();
  app.renderer.getSize(size);
  const pixelRatio = app.renderer.getPixelRatio();
  const overlayVisible = app.isOverlayVisible();
  const gridVisible = app.grid?.visible ?? false;
  const wrapVisible = app.wrapPreview?.visible ?? false;
  try {
    app.setOverlayVisible(false);
    if (app.grid) app.grid.visible = false;
    if (app.wrapPreview) app.wrapPreview.visible = false;
    app.renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * 2);
    app.renderer.render(app.scene, app.camera);
    return app.renderer.domElement.toDataURL('image/png');
  } finally {
    app.renderer.setPixelRatio(pixelRatio);
    app.renderer.setSize(size.x, size.y, false);
    if (app.grid) app.grid.visible = gridVisible;
    if (app.wrapPreview) app.wrapPreview.visible = wrapVisible;
    app.setOverlayVisible(overlayVisible);
    app.renderer.render(app.scene, app.camera);
  }
};

app.blobToDataUrl = function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
};

app.submissionWrapDataUrl = function submissionWrapDataUrl() {
  const source = app.texture?.image;
  if (!source?.toDataURL) throw new Error('Ajoutez une image ou un texte avant l’envoi.');
  return source.toDataURL('image/png');
};

app.executeSubmission = async function executeSubmission(clientData) {
  if (app.submissionInProgress) return;
  app.submissionInProgress = true;
  const button = document.querySelector('#submitCreation');
  const initialText = button ? button.textContent : 'Envoyer ma création';
  if (button) {
    button.disabled = true;
    button.textContent = 'Préparation des fichiers…';
  }
  let ownerExportStarted = false;
  try {
    if (app.currentProductKey === 'showcase') throw new Error('Veuillez d’abord choisir un objet à personnaliser.');
    const curProdMeta = (app?.productsConfig || []).find(p => p.key === app.currentProductKey || p.id === app.currentProductKey);
    if (curProdMeta?.comingSoon) throw new Error('Ce produit est bientôt disponible (simulation 3D uniquement).');
    if (!app.texture && (app.imagesList?.length > 0 || app.textParams?.text?.trim())) {
      app.buildTexture?.();
    }
    if (!app.texture) throw new Error('Ajoutez une image ou un texte sur votre objet avant l’envoi.');

    const statusResponse = await fetch('/api/submissions/status');
    const status = await statusResponse.json();
    if (!status.configured) throw new Error('Envoi non configuré. Contactez Graph2Print.');
    ownerExportStarted = true;
    const ws = document.querySelector('.workspace');
    if (ws) ws.inert = true;
    const mask = document.querySelector('#submissionMask');
    if (mask) mask.hidden = false;
    app.suppressClientWatermarkForOwnerExport = true;
    app.buildTexture?.();
    app.updateSceneBackground?.();
    const key = app.currentProductKey;
    const files = [];
    const addPng = (name, data) => files.push({ name, type: 'image/png', data });
    const printable = app.product?.printable || app.productDefinitions?.[key]?.printable || [210, 95];
    addPng('wrap-' + key + '-' + printable.join('x') + 'mm.png', app.submissionWrapDataUrl());
    if (app.heartTexture?.image) addPng('coeur-tshirt.png', app.heartTexture.image.toDataURL('image/png'));
    if (key === 'tshirt3D' && app.texture?.image) {
      const source = app.texture.image;
      for (const [index, side] of ['a', 'b'].entries()) {
        const page = document.createElement('canvas');
        page.width = source.width / 2;
        page.height = source.height;
        page.getContext('2d').drawImage(source, index * page.width, 0, page.width, page.height, 0, 0, page.width, page.height);
        addPng('wrap-tshirt-face-' + side + '-' + printable.join('x') + 'mm.png', page.toDataURL('image/png'));
      }
    }

    // Ajouter les visuels sources originaux sans recompression pour l'impression directe à l'atelier
    if (Array.isArray(app.imagesList) && app.imagesList.length > 0) {
      const mimeToExt = {
        'image/png': 'png',
        'image/jpeg': 'jpg',
        'image/jpg': 'jpg',
        'image/webp': 'webp',
        'image/gif': 'gif'
      };
      for (let idx = 0; idx < app.imagesList.length; idx++) {
        const item = app.imagesList[idx];
        try {
          const baseClean = (item.name || `visuel-${idx + 1}`)
            .replace(/\.[^.]+$/, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 40) || `visuel-${idx + 1}`;
          let attached = false;

          const attachBlob = async (blob, fallbackMime) => {
            const rawMime = (blob.type || fallbackMime || '').split(';')[0].trim().toLowerCase();
            const ext = mimeToExt[rawMime];
            if (!ext) return false;
            const normMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
            let dataUrl = await app.blobToDataUrl(blob);
            if (!dataUrl.startsWith(`data:${normMime};base64,`)) {
              const comma = dataUrl.indexOf(',');
              if (comma === -1) return false;
              dataUrl = `data:${normMime};base64,${dataUrl.slice(comma + 1)}`;
            }
            files.push({
              name: `visuel-source-${idx + 1}-${baseClean}.${ext}`,
              type: normMime,
              data: dataUrl
            });
            return true;
          };

          if (item.originalFile instanceof Blob) {
            attached = await attachBlob(item.originalFile, item.mime);
          } else {
            const srcUrl = item.sourceUrl || item.url || '';
            if (srcUrl.startsWith('data:image/')) {
              const mimeMatch = srcUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,/i);
              const ext = mimeMatch ? mimeToExt[mimeMatch[1].toLowerCase()] : null;
              if (ext) {
                const normMime = mimeMatch[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : mimeMatch[1].toLowerCase();
                files.push({ name: `visuel-source-${idx + 1}-${baseClean}.${ext}`, type: normMime, data: srcUrl });
                attached = true;
              }
            } else if (srcUrl && srcUrl !== '/logo-graph2print.png') {
              try {
                const resp = await fetch(srcUrl);
                if (resp.ok) {
                  const blob = await resp.blob();
                  attached = await attachBlob(blob, item.mime);
                }
              } catch {}
            }
          }

          if (!attached && item.img) {
            const origImg = item._originalImg || item.img;
            const canvas = document.createElement('canvas');
            canvas.width = origImg.naturalWidth || origImg.width || 800;
            canvas.height = origImg.naturalHeight || origImg.height || 800;
            canvas.getContext('2d').drawImage(origImg, 0, 0);
            addPng(`visuel-source-${idx + 1}-${baseClean}.png`, canvas.toDataURL('image/png'));
          }
        } catch (err) {
          console.warn('Erreur export visuel source:', err);
        }
      }
    }
    const savedPosition = app.camera.position.clone();
    const savedTarget = app.controls.target.clone();
    const angleEl = document.querySelector('#viewAngle');
    const savedAngle = angleEl ? angleEl.value : 45;
    try {
      addPng('mockup-' + key + '-apercu.png', await app.captureSubmissionPng());
      const views = key === 'mug11oz'
        ? [{ name: '90deg', angle: 90 }, { name: '225deg', angle: 225 }, { name: '270deg', angle: 270 }]
        : (key.startsWith('keychain') || key === 'tshirt3D')
          ? [{ name: 'face-a', angle: 90 }, { name: 'face-b', angle: 270 }]
          : [];
      for (const view of views) {
        app.setViewAngle?.(view.angle);
        addPng('mockup-' + key + '-' + view.name + '.png', await app.captureSubmissionPng());
      }
    } finally {
      app.camera.position.copy(savedPosition);
      app.controls.target.copy(savedTarget);
      app.controls.update();
      if (angleEl) angleEl.value = savedAngle;
      app.renderer.render(app.scene, app.camera);
    }
    if (button) button.textContent = 'Envoi des fichiers…';
    // Pas de vidéo dans les envois MockUp3D (décision du 14/12/2026).

    const imagesInfo = (app.imagesList || []).map(item => {
      const info = app.getImageResolutionInfo?.(item);
      return {
        name: item.name,
        width: info?.width || item.img?.naturalWidth || 0,
        height: info?.height || item.img?.naturalHeight || 0,
        dpi: info?.dpi || 0,
        quality: info?.qualityLabel || 'Standard',
        status: info?.status || 'unknown'
      };
    });

    const payload = {
      product: clientData.cart && clientData.cart.length > 0
        ? `${app.productDefinitions?.[key]?.name || key} + ${clientData.cart.length} autre(s) article(s)`
        : (app.productDefinitions?.[key]?.name || key),
      productKey: key,
      quantity: clientData.quantity || 1,
      unitPrice: clientData.unitPrice || '',
      totalPrice: clientData.totalPrice || '',
      files,
      client: clientData,
      cart: clientData.cart || null,
      discount: clientData.discount || null,
      imagesInfo,
      offlineTimestamp: new Date().toISOString()
    };

    let response;
    try {
      response = await fetch('/api/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch (networkErr) {
      // Le stockage du navigateur (environ 5 Mo) ne peut pas contenir une commande avec ses images.
      throw new Error('Connexion perdue pendant l’envoi. Vérifiez le réseau puis renvoyez votre création.');
    }

    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || "L'envoi a échoué.");
    app.showToast(result.message || 'Votre création a été transmise au studio Graph2Print.');
    return true;
  } catch (error) {
    console.error(error);
    app.showToast(error.message || "L'envoi a échoué.");
    throw error;
  } finally {
    if (ownerExportStarted) {
      app.suppressClientWatermarkForOwnerExport = false;
      app.buildTexture?.();
      app.updateSceneBackground?.();
      const mask = document.querySelector('#submissionMask');
      if (mask) mask.hidden = true;
    }
    app.submissionInProgress = false;
    const ws = document.querySelector('.workspace');
    if (ws) ws.inert = false;
    if (button) button.textContent = initialText;
    app.updateClientGuide?.();
  }
};
}

export function initialize(app) {
  document.querySelector('#submitCreation')?.addEventListener('click', () => {
    if (app.submissionInProgress) return;
    if (app.currentProductKey === 'showcase') {
      app.showToast('Veuillez d’abord choisir un objet à personnaliser.');
      app.openShop2D?.();
      return;
    }
    if (!app.texture && (app.imagesList?.length > 0 || app.textParams?.text?.trim())) {
      app.buildTexture?.();
    }
    if (!app.texture) {
      app.showToast('Veuillez ajouter une image ou un texte avant d’envoyer votre création.');
      return;
    }
    app.openClientOrderModal?.();
  });
}
