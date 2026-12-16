import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorizeAdmin, json, secureHeaders } from './server/security.js';
import { recordAnalyticsHit, getAnalyticsStats } from './server/analytics.js';
import { mailConfigured, submit } from './server/submissions.js';
import { getCatalog, saveCatalog, emptyCatalogTrash } from './server/catalog.js';
import { getCategories, saveCategories } from './server/categories.js';
import { getSubmissions, serveSubmissionFile, serveClientSubmissionFile, updateSubmissionStatus, updateSubmissionChecks, deleteSubmission, downloadSubmissionZip, exportSubmissionsCsv, addSubmissionMessage, adminCreateProposition, clientApproveBat, rejectSubmission, updateSubmissionDetails } from './server/admin-submissions.js';
import { getProducts, updateProducts, toggleProductStatus, adminGetProducts } from './server/products-manager.js';
import { getConsignment, saveConsignment } from './server/consignment-manager.js';
import { adminGetClients, adminDeleteClient, adminPurgeTestClients, adminSaveClient, adminRestoreClients, adminGetClientsTrash, adminRestoreLastClient, adminRestoreSpecificClient, clientRegister, clientActivate, clientLogin, clientGetProfile, clientUpdateProfile, clientSendMessage, initClientsData } from './server/clients-manager.js';
import { getDiscounts, adminGetDiscounts, adminUpdateGlobalDiscount, adminSaveCoupon, adminDeleteCoupon, applyDiscountCheck } from './server/discounts.js';
import { serveStatic } from './server/static.js';

const root = path.dirname(fileURLToPath(import.meta.url));
if (fs.existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
initClientsData().catch(() => {});
const dist = path.join(root, 'dist');
const server = http.createServer(async (req, res) => {
  secureHeaders(req, res);
  try {
    const route = req.url?.split('?')[0];
    if ((route === '/api/openapi.json' || route === '/openapi.json') && req.method === 'GET') {
      const openapiPath = path.join(root, 'public', 'openapi.json');
      const data = await fs.promises.readFile(openapiPath, 'utf8');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(data);
    }
    if (route === '/api/catalog-images' && req.method === 'GET') {
      return await getCatalog(req, res);
    }
    if (route === '/api/catalog-images' && req.method === 'POST') {
      return await saveCatalog(req, res);
    }
    if (route === '/api/catalog-images/empty-trash' && req.method === 'POST') {
      return await emptyCatalogTrash(req, res);
    }
    if (route === '/api/catalog-categories' && req.method === 'GET') {
      return await getCategories(req, res);
    }
    if (route === '/api/catalog-categories' && req.method === 'POST') {
      return await saveCategories(req, res);
    }
    if (route === '/api/submissions/status' && req.method === 'GET') {
      return json(res, 200, { configured: true, mailConfigured: mailConfigured(), mode: mailConfigured() ? 'smtp' : 'local' });
    }
    if (route === '/api/submissions') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Méthode non autorisée.' });
      return await submit(req, res);
    }
    if (route === '/api/admin/submissions' && req.method === 'GET') {
      return await getSubmissions(req, res);
    }
    if (route === '/api/admin/submissions/file' && req.method === 'GET') {
      return await serveSubmissionFile(req, res);
    }
    if (route === '/api/admin/submissions/status' && req.method === 'POST') {
      return await updateSubmissionStatus(req, res);
    }
    if (route === '/api/admin/submissions/checks' && req.method === 'POST') {
      return await updateSubmissionChecks(req, res);
    }
    if (route === '/api/admin/consignment' && req.method === 'GET') {
      return await getConsignment(req, res);
    }
    if (route === '/api/admin/consignment' && req.method === 'POST') {
      return await saveConsignment(req, res);
    }
    if (route === '/api/admin/submissions/delete' && req.method === 'POST') {
      return await deleteSubmission(req, res);
    }
    if (route === '/api/admin/submissions/reject' && req.method === 'POST') {
      return await rejectSubmission(req, res);
    }
    if (route === '/api/admin/submissions/update-details' && req.method === 'POST') {
      return await updateSubmissionDetails(req, res);
    }
    if (route === '/api/admin/submissions/download-zip' && req.method === 'GET') {
      return await downloadSubmissionZip(req, res);
    }
    if (route === '/api/admin/submissions/export-csv' && req.method === 'GET') {
      return await exportSubmissionsCsv(req, res);
    }
    if (route === '/api/admin/clients' && req.method === 'GET') {
      return await adminGetClients(req, res);
    }
    if (route === '/api/admin/clients/delete' && req.method === 'POST') {
      return await adminDeleteClient(req, res);
    }
    if (route === '/api/admin/clients/purge-tests' && req.method === 'POST') {
      return await adminPurgeTestClients(req, res);
    }
    if (route === '/api/admin/clients/restore' && req.method === 'POST') {
      return await adminRestoreClients(req, res);
    }
    if (route === '/api/admin/clients/trash' && req.method === 'GET') {
      return await adminGetClientsTrash(req, res);
    }
    if (route === '/api/admin/clients/restore-last' && req.method === 'POST') {
      return await adminRestoreLastClient(req, res);
    }
    if (route === '/api/admin/clients/restore-one' && req.method === 'POST') {
      return await adminRestoreSpecificClient(req, res);
    }
    if (route === '/api/admin/clients/save' && req.method === 'POST') {
      return await adminSaveClient(req, res);
    }
    if (route === '/api/discounts' && req.method === 'GET') {
      return await getDiscounts(req, res);
    }
    if (route === '/api/discounts/apply' && req.method === 'POST') {
      return await applyDiscountCheck(req, res);
    }
    if (route === '/api/admin/discounts' && req.method === 'GET') {
      return await adminGetDiscounts(req, res);
    }
    if (route === '/api/admin/discounts/global' && req.method === 'POST') {
      return await adminUpdateGlobalDiscount(req, res);
    }
    if (route === '/api/admin/discounts/coupon' && req.method === 'POST') {
      return await adminSaveCoupon(req, res);
    }
    if (route === '/api/admin/discounts/coupon/delete' && req.method === 'POST') {
      return await adminDeleteCoupon(req, res);
    }
    if (route === '/api/client/register' && req.method === 'POST') {
      return await clientRegister(req, res);
    }
    if (route === '/api/client/activate' && (req.method === 'GET' || req.method === 'POST')) {
      return await clientActivate(req, res);
    }
    if (route === '/api/client/login' && req.method === 'POST') {
      return await clientLogin(req, res);
    }
    if (route === '/api/client/profile' && req.method === 'GET') {
      return await clientGetProfile(req, res);
    }
    if (route === '/api/client/profile/update' && req.method === 'POST') {
      return await clientUpdateProfile(req, res);
    }
    if (route === '/api/client/message' && req.method === 'POST') {
      return await clientSendMessage(req, res);
    }
    if (route === '/api/client/bat/approve' && req.method === 'POST') {
      return await clientApproveBat(req, res);
    }
    if (route === '/api/client/submissions/file' && req.method === 'GET') {
      return await serveClientSubmissionFile(req, res);
    }
    if (route === '/api/import-g2p-image' && req.method === 'GET') {
      const u = new URL(req.url, 'http://localhost').searchParams.get('url') || '';
      const allowed = u.startsWith('https://graph2print.com/images/') || u.startsWith('http://127.0.0.1:4321/images/');
      if (!allowed) return json(res, 403, { error: 'Source non autorisée.' });
      try {
        const upstream = await fetch(u, { signal: AbortSignal.timeout(5000) });
        const ct = upstream.headers.get('content-type') || '';
        if (!upstream.ok || !ct.startsWith('image/')) return json(res, 404, { error: 'Image introuvable.' });
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.writeHead(200, { 'Content-Type': ct, 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=3600' });
        return res.end(buf);
      } catch {
        return json(res, 502, { error: 'Impossible de charger l’image.' });
      }
    }
    if (route === '/api/admin/submissions/proposition' && req.method === 'POST') {
      return await adminCreateProposition(req, res);
    }
    if (route === '/api/admin/submissions/message' && req.method === 'POST') {
      return await addSubmissionMessage(req, res);
    }
    if (route === '/api/products' && req.method === 'GET') {
      return await getProducts(req, res);
    }
    if (route === '/api/admin/products' && req.method === 'GET') {
      return await adminGetProducts(req, res);
    }
    if (route === '/api/admin/products' && req.method === 'POST') {
      return await updateProducts(req, res);
    }
    if (route === '/api/admin/products/toggle' && req.method === 'POST') {
      return await toggleProductStatus(req, res);
    }
    if (route === '/api/analytics/hit' && (req.method === 'POST' || req.method === 'OPTIONS')) {
      return await recordAnalyticsHit(req, res);
    }
    if (route === '/api/admin/analytics' && req.method === 'GET') {
      if (!authorizeAdmin(req, res)) return;
      return await getAnalyticsStats(req, res);
    }
    await serveStatic(req, res, dist);
  } catch (error) {
    console.error('Request failed:', error.code || 'unknown');
    if (!res.headersSent) json(res, 500, { error: 'Erreur du serveur.' });
    else res.end();
  }
});
server.requestTimeout = 180_000;
server.headersTimeout = 15_000;
const port = Number(process.env.PORT || 8088);
const host = process.env.HOST || '0.0.0.0';
server.listen(port, host, () => {
  console.log('MockUp3D prêt sur le port ' + server.address().port);
});

if (!process.env.PORT) {
  const mirror = http.createServer(server.listeners('request')[0]);
  mirror.requestTimeout = 180_000;
  mirror.headersTimeout = 15_000;
  mirror.listen(4173, host, () => {
    console.log('MockUp3D miroir actif sur le port 4173');
  }).on('error', () => {});
}
