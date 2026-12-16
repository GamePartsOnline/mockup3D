import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { json, readJson, authorizeAdmin, clientAddress } from './security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// DATA_DIR : dossier de donnees persistant (volume Coolify), sinon server/data.
const dataDir = process.env.DATA_DIR || path.join(__dirname, 'data');
const clientsFile = path.join(dataDir, 'clients.json');
const clientsTrashFile = path.join(dataDir, 'clients_trash.json');
const submissionsDir = path.join(__dirname, '..', 'submissions');

// Sessions persistantes pour les clients connectes : token -> { clientId, email, expiresAt }
const sessionsFile = path.join(dataDir, 'client-sessions.json');
const clientSessions = new Map();
let sessionsLoaded = false;

function ensureSessionsLoaded() {
  if (sessionsLoaded) return;
  sessionsLoaded = true;
  try {
    if (fsSync.existsSync(sessionsFile)) {
      const raw = JSON.parse(fsSync.readFileSync(sessionsFile, 'utf8'));
      const now = Date.now();
      for (const [tok, sess] of Object.entries(raw || {})) {
        if (sess && sess.expiresAt > now) clientSessions.set(tok, sess);
      }
    }
  } catch {}
}

async function saveSessions() {
  try {
    await fs.mkdir(dataDir, { recursive: true });
    const now = Date.now();
    const obj = {};
    for (const [tok, sess] of clientSessions.entries()) {
      if (sess && sess.expiresAt > now) obj[tok] = sess;
      else clientSessions.delete(tok);
    }
    await writeFileAtomic(sessionsFile, JSON.stringify(obj));
  } catch {}
}

function parseCookie(header, name) {
  const parts = String(header || '').split(';');
  for (const p of parts) {
    const idx = p.indexOf('=');
    if (idx === -1) continue;
    if (p.slice(0, idx).trim() === name) return decodeURIComponent(p.slice(idx + 1).trim());
  }
  return '';
}

function setSessionCookie(req, res, token) {
  const isHttps = req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `g2p_client_session=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${30 * 24 * 3600}`
  ];
  if (isHttps) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

// Ancien mot de passe partage attribue automatiquement : toujours refuse.
const LEGACY_SHARED_PASSWORD = 'Client123!';

// Limite des essais de connexion : 10 echecs par adresse IP et par 15 minutes.
const loginFailures = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;

function loginBlocked(ip) {
  const entry = loginFailures.get(ip);
  if (!entry) return false;
  if (Date.now() - entry.start > LOGIN_WINDOW_MS) { loginFailures.delete(ip); return false; }
  return entry.count >= LOGIN_MAX_FAILURES;
}

function recordLoginFailure(ip) {
  const entry = loginFailures.get(ip);
  if (!entry || Date.now() - entry.start > LOGIN_WINDOW_MS) loginFailures.set(ip, { start: Date.now(), count: 1 });
  else entry.count += 1;
}

// Session client valide a partir de l'en-tete Authorization ou du cookie HttpOnly, ou null.
export function getClientSession(req) {
  ensureSessionsLoaded();
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const cookieTok = parseCookie(req.headers.cookie, 'g2p_client_session');
  const token = bearer || cookieTok;
  const session = token ? clientSessions.get(token) : null;
  // Les sessions ouvertes avant la verification des adresses (sans verified) ne sont plus acceptees.
  if (!session || session.expiresAt < Date.now() || session.verified !== true) {
    if (token && session) clientSessions.delete(token);
    return null;
  }
  return session;
}

// Compte de confiance : adresse verifiee par lien courriel, ou mot de passe pose par l'atelier.
function isTrustedAccount(client) {
  return !!(client && client.passwordHash && (client.emailVerifiedAt || client.passwordSetByAtelierAt));
}

// Ecriture atomique : fichier temporaire puis renommage (jamais de fichier a moitie ecrit).
async function writeFileAtomic(file, content) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, content, 'utf8');
  try {
    await fs.rename(tmp, file);
  } catch (err) {
    await fs.unlink(tmp).catch(() => {});
    throw err;
  }
}

function verifyPassword(password, stored) {
  if (password === LEGACY_SHARED_PASSWORD) return false;
  try {
    if (!stored || !stored.includes(':')) return false;
    const [salt, hash] = stored.split(':');
    const verifyHash = crypto.scryptSync(password, salt, 64).toString('hex');
    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(verifyHash, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (err) {
    return false;
  }
}

async function loadClients() {
  try {
    if (!fsSync.existsSync(clientsFile)) {
      await initClientsData();
    }
    const raw = await fs.readFile(clientsFile, 'utf8');
    const list = JSON.parse(raw);
    const validList = Array.isArray(list) ? list : [];

    // Réconciliation proactive automatique avec les commandes physiques dans submissions/
    let modified = false;
    if (fsSync.existsSync(submissionsDir)) {
      try {
        const entries = await fs.readdir(submissionsDir, { withFileTypes: true });
        for (const ent of entries) {
          if (!ent.isDirectory()) continue;
          const metaPath = path.join(submissionsDir, ent.name, 'submission.json');
          if (!fsSync.existsSync(metaPath)) continue;
          try {
            const subData = JSON.parse(await fs.readFile(metaPath, 'utf8'));
            const c = subData.client || {};
            const email = (c.email || '').trim().toLowerCase();
            if (email && !validList.some(x => (x.email || '').toLowerCase() === email)) {
              validList.push({
                id: `CLI-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
                email,
                passwordHash: null,
                nom: c.nom || 'Client',
                prenom: c.prenom || '',
                telephone: c.telephone || '',
                adresse: c.adresse || '',
                codePostal: c.codePostal || '',
                ville: c.ville || '',
                pays: c.pays || 'France',
                dateInscription: subData.date || new Date().toISOString(),
                notes: c.notes || 'Client synchronise automatiquement depuis les commandes atelier.',
                role: 'client'
              });
              modified = true;
            }
          } catch (e) {}
        }
      } catch (eDir) {}
    }

    if (modified) {
      await saveClients(validList);
    }
    return validList;
  } catch (err) {
    console.error('Erreur lecture clients.json:', err);
    // Ne jamais renvoyer une liste vide : l'appelant l'enregistrerait et effacerait tous les comptes.
    throw new Error('Lecture du fichier clients impossible.');
  }
}

async function saveClients(list) {
  try {
    if (!fsSync.existsSync(dataDir)) {
      await fs.mkdir(dataDir, { recursive: true });
    }
    await writeFileAtomic(clientsFile, JSON.stringify(list, null, 2));
    return true;
  } catch (err) {
    console.error('Erreur ecriture clients.json:', err);
    return false;
  }
}

export async function initClientsData() {
  if (fsSync.existsSync(clientsFile)) return;
  const initialClients = [];

  // Extraire les clients des commandes reelles existantes
  try {
    if (fsSync.existsSync(submissionsDir)) {
      const entries = await fs.readdir(submissionsDir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const subPath = path.join(submissionsDir, ent.name, 'submission.json');
        if (!fsSync.existsSync(subPath)) continue;
        try {
          const raw = await fs.readFile(subPath, 'utf8');
          const d = JSON.parse(raw);
          const c = d.client || {};
          const email = (c.email || '').trim().toLowerCase();
          if (email && !initialClients.some(x => x.email === email)) {
            initialClients.push({
              id: `CLI-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
              email,
              passwordHash: null,
              nom: c.nom || 'Client',
              prenom: c.prenom || '',
              telephone: c.telephone || '',
              adresse: c.adresse || '',
              codePostal: c.codePostal || '',
              ville: c.ville || '',
              pays: c.pays || 'France',
              dateInscription: d.date || new Date().toISOString(),
              notes: c.notes || 'Client issu des commandes atelier.',
              role: 'client'
            });
          }
        } catch (e) {}
      }
    }
  } catch (err) {}

  await saveClients(initialClients);
}

export async function recordClientFromOrder(clientInfo, orderDate = new Date().toISOString()) {
  if (!clientInfo || !clientInfo.email) return null;
  const email = clientInfo.email.trim().toLowerCase();
  const list = await loadClients();
  let existing = list.find(c => (c.email || '').toLowerCase() === email);

  if (existing) {
    if (clientInfo.nom && (!existing.nom || existing.nom === 'Client')) existing.nom = clientInfo.nom;
    if (clientInfo.prenom && !existing.prenom) existing.prenom = clientInfo.prenom;
    if (clientInfo.telephone) existing.telephone = clientInfo.telephone;
    if (clientInfo.adresse) existing.adresse = clientInfo.adresse;
    if (clientInfo.codePostal) existing.codePostal = clientInfo.codePostal;
    if (clientInfo.ville) existing.ville = clientInfo.ville;
    existing.lastOrderDate = orderDate;
    await saveClients(list);
    return existing;
  }

  const newClient = {
    id: `CLI-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
    email,
    passwordHash: null,
    nom: clientInfo.nom || 'Client',
    prenom: clientInfo.prenom || '',
    telephone: clientInfo.telephone || '',
    adresse: clientInfo.adresse || '',
    codePostal: clientInfo.codePostal || '',
    ville: clientInfo.ville || '',
    pays: clientInfo.pays || 'France',
    dateInscription: orderDate,
    notes: clientInfo.note || 'Client issu des commandes atelier.',
    role: 'client'
  };

  list.push(newClient);
  await saveClients(list);
  return newClient;
}

// Extraction des statistiques de commandes pour un email
async function getClientOrdersStats(email) {
  let ordersCount = 0;
  let totalSpent = 0;
  let firstDate = null;
  let lastDate = null;
  const orders = [];

  try {
    if (fsSync.existsSync(submissionsDir)) {
      const entries = await fs.readdir(submissionsDir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const subPath = path.join(submissionsDir, ent.name, 'submission.json');
        if (!fsSync.existsSync(subPath)) continue;
        try {
          const raw = await fs.readFile(subPath, 'utf8');
          const d = JSON.parse(raw);
          if (d.client?.email?.toLowerCase() === email.toLowerCase()) {
            ordersCount++;
            const val = Number.parseFloat(String(d.totalPrice || d.price || '0').replace(/[^0-9.,]/g, '').replace(',', '.')) || 0;
            totalSpent += val;
            const dateStr = d.date || null;
            if (dateStr) {
              if (!firstDate || new Date(dateStr) < new Date(firstDate)) firstDate = dateStr;
              if (!lastDate || new Date(dateStr) > new Date(lastDate)) lastDate = dateStr;
            }
            let batFile = '';
            let visualFile = '';
            try {
              const subFiles = await fs.readdir(path.join(submissionsDir, ent.name));
              const isImg = (f) => /\.(png|jpe?g|webp)$/i.test(f);
              batFile = subFiles.find(f => isImg(f) && (f.startsWith('mockup-') || f.startsWith('bat_') || f.includes('mockup'))) || '';
              visualFile = subFiles.find(f => isImg(f) && (f.startsWith('wrap-') || f.startsWith('visuel_') || f.startsWith('visuel-'))) || '';
            } catch {}
            orders.push({
              id: d.id || ent.name,
              folder: ent.name,
              date: d.date,
              product: d.product || d.productKey || 'Objet personnalisé',
              productKey: d.productKey || '',
              batFile,
              visualFile,
              quantity: d.quantity || 1,
              totalPrice: d.totalPrice || `${val.toFixed(2)} €`,
              status: d.status || 'nouveau',
              checks: d.checks || {},
              messages: Array.isArray(d.messages) ? d.messages : [],
              customText: d.customText || '',
              visualName: d.visualName || '',
              cart: Array.isArray(d.cart) ? d.cart : [],
              discount: d.discount || null
            });
          }
        } catch (e) {}
      }
    }
  } catch (err) {}

  return { ordersCount, totalSpent, firstDate, lastDate, orders };
}

// ----------------------------------------------------
// API ADMIN ATELIER
// ----------------------------------------------------

export async function adminGetClients(req, res) {
  if (!authorizeAdmin(req, res)) return;
  try {
    let clients = await loadClients();
    let modified = false;

    // Réconciliation proactive automatique depuis submissionsDir
    if (fsSync.existsSync(submissionsDir)) {
      try {
        const entries = await fs.readdir(submissionsDir, { withFileTypes: true });
        for (const ent of entries) {
          if (!ent.isDirectory()) continue;
          const subPath = path.join(submissionsDir, ent.name, 'submission.json');
          if (!fsSync.existsSync(subPath)) continue;
          try {
            const raw = await fs.readFile(subPath, 'utf8');
            const d = JSON.parse(raw);
            const c = d.client || {};
            const email = (c.email || '').trim().toLowerCase();
            if (email && !clients.some(x => (x.email || '').toLowerCase() === email)) {
              clients.push({
                id: `CLI-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
                email,
                passwordHash: null,
                nom: c.nom || 'Client',
                prenom: c.prenom || '',
                telephone: c.telephone || '',
                adresse: c.adresse || '',
                codePostal: c.codePostal || '',
                ville: c.ville || '',
                pays: c.pays || 'France',
                dateInscription: d.date || new Date().toISOString(),
                notes: c.note || 'Client issu des commandes atelier.',
                role: 'client'
              });
              modified = true;
            }
          } catch (e) {}
        }
      } catch (err) {}
    }

    if (modified) {
      await saveClients(clients);
    }

    const enriched = await Promise.all(clients.map(async c => {
      const stats = await getClientOrdersStats(c.email);
      return {
        id: c.id,
        key: (c.email || `${c.nom}_${c.prenom}`).toLowerCase().replace(/[^a-z0-9_]/g, '_'),
        nom: c.nom,
        prenom: c.prenom,
        email: c.email,
        telephone: c.telephone,
        adresse: c.adresse,
        codePostal: c.codePostal,
        ville: c.ville,
        pays: c.pays || 'France',
        dateInscription: c.dateInscription,
        notes: c.notes || '',
        isTest: !!c.isTest,
        ordersCount: stats.ordersCount,
        totalSpent: stats.totalSpent,
        firstDate: stats.firstDate || c.dateInscription,
        lastDate: stats.lastDate || c.dateInscription,
        orders: stats.orders
      };
    }));

    return json(res, 200, { ok: true, clients: enriched });
  } catch (err) {
    console.error('adminGetClients error:', err);
    return json(res, 500, { error: 'Erreur lors du chargement des clients.' });
  }
}

export async function adminPurgeTestClients(req, res) {
  if (!authorizeAdmin(req, res)) return;
  try {
    let clients = await loadClients();
    const testClients = clients.filter(c => c.isTest);
    const retained = clients.filter(c => !c.isTest);

    if (testClients.length === 0) {
      return json(res, 200, { ok: true, purgedCount: 0, message: 'Aucun client test à purger.' });
    }

    let trash = [];
    try {
      if (fsSync.existsSync(clientsTrashFile)) {
        trash = JSON.parse(await fs.readFile(clientsTrashFile, 'utf8'));
      }
    } catch {}
    testClients.forEach(tc => {
      trash.push({ ...tc, deletedAt: new Date().toISOString(), reason: 'purge_tests' });
    });
    await fs.writeFile(clientsTrashFile, JSON.stringify(trash, null, 2), 'utf8');
    await saveClients(retained);

    return json(res, 200, { ok: true, purgedCount: testClients.length, message: `${testClients.length} client(s) test purgé(s) et archivé(s) en corbeille.` });
  } catch (err) {
    console.error('adminPurgeTestClients error:', err);
    return json(res, 500, { error: 'Erreur lors de la purge des clients tests.' });
  }
}

export async function adminDeleteClient(req, res) {
  if (!authorizeAdmin(req, res)) return;
  try {
    const body = await readJson(req);
    const targetEmail = (body.email || '').trim().toLowerCase();
    const targetId = (body.id || '').trim();
    const deleteOrders = !!body.deleteOrders;

    if (!targetEmail && !targetId) {
      return json(res, 400, { error: 'Identifiant ou courriel du client requis.' });
    }

    const clients = await loadClients();
    const initialCount = clients.length;
    const remaining = clients.filter(c => {
      if (targetId && c.id === targetId) return false;
      if (targetEmail && c.email.toLowerCase() === targetEmail) return false;
      return true;
    });

    const deletedClient = clients.find(c => (targetId && c.id === targetId) || (targetEmail && c.email.toLowerCase() === targetEmail));

    if (remaining.length === initialCount) {
      return json(res, 404, { error: 'Fiche client introuvable.' });
    }

    // Sauvegarde en corbeille pour restauration facile
    if (deletedClient) {
      try {
        let trash = [];
        if (fsSync.existsSync(clientsTrashFile)) {
          trash = JSON.parse(await fs.readFile(clientsTrashFile, 'utf8'));
          if (!Array.isArray(trash)) trash = [];
        }
        trash = trash.filter(x => x.email !== deletedClient.email);
        trash.push({ ...deletedClient, deletedAt: new Date().toISOString() });
        await fs.writeFile(clientsTrashFile, JSON.stringify(trash, null, 2), 'utf8');
      } catch (e) {
        console.warn('Erreur sauvegarde corbeille clients:', e);
      }
    }

    await saveClients(remaining);

    // Si demande de suppression des commandes associees
    if (deleteOrders && targetEmail && fsSync.existsSync(submissionsDir)) {
      const entries = await fs.readdir(submissionsDir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const subPath = path.join(submissionsDir, ent.name, 'submission.json');
        if (!fsSync.existsSync(subPath)) continue;
        try {
          const raw = await fs.readFile(subPath, 'utf8');
          const d = JSON.parse(raw);
          if (d.client?.email?.toLowerCase() === targetEmail) {
            await fs.rm(path.join(submissionsDir, ent.name), { recursive: true, force: true });
          }
        } catch (e) {}
      }
    }

    return json(res, 200, { ok: true, message: 'Fiche client supprimée avec succès.' });
  } catch (err) {
    console.error('adminDeleteClient error:', err);
    return json(res, 500, { error: 'Erreur lors de la suppression du client.' });
  }
}

export async function adminSaveClient(req, res) {
  if (!authorizeAdmin(req, res)) return;
  try {
    const body = await readJson(req);
    const email = (body.email || '').trim().toLowerCase();
    if (!email) return json(res, 400, { error: 'Adresse courriel requise.' });

    const clients = await loadClients();
    const idx = clients.findIndex(c => c.email.toLowerCase() === email || (body.id && c.id === body.id));

    if (idx >= 0) {
      // Mise a jour
      const c = clients[idx];
      c.nom = body.nom !== undefined ? String(body.nom).trim() : c.nom;
      c.prenom = body.prenom !== undefined ? String(body.prenom).trim() : c.prenom;
      c.telephone = body.telephone !== undefined ? String(body.telephone).trim() : c.telephone;
      c.adresse = body.adresse !== undefined ? String(body.adresse).trim() : c.adresse;
      c.codePostal = body.codePostal !== undefined ? String(body.codePostal).trim() : c.codePostal;
      c.ville = body.ville !== undefined ? String(body.ville).trim() : c.ville;
      c.notes = body.notes !== undefined ? String(body.notes).trim() : c.notes;
      if (body.isTest !== undefined) c.isTest = !!body.isTest;
      if (body.newPassword && body.newPassword.length >= 6 && body.newPassword !== LEGACY_SHARED_PASSWORD) {
        c.passwordHash = hashPassword(body.newPassword);
        c.passwordSetByAtelierAt = new Date().toISOString();
      }
      clients[idx] = c;
    } else {
      // Creation
      clients.push({
        id: `CLI-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
        email,
        passwordHash: body.password && body.password !== LEGACY_SHARED_PASSWORD ? hashPassword(body.password) : null,
        ...(body.password && body.password !== LEGACY_SHARED_PASSWORD ? { passwordSetByAtelierAt: new Date().toISOString() } : {}),
        nom: String(body.nom || 'Client').trim(),
        prenom: String(body.prenom || '').trim(),
        telephone: String(body.telephone || '').trim(),
        adresse: String(body.adresse || '').trim(),
        codePostal: String(body.codePostal || '').trim(),
        ville: String(body.ville || '').trim(),
        pays: 'France',
        dateInscription: new Date().toISOString(),
        notes: String(body.notes || 'Créé manuellement depuis l\'atelier.').trim(),
        isTest: !!body.isTest,
        role: 'client'
      });
    }

    await saveClients(clients);
    return json(res, 200, { ok: true, message: 'Fiche client enregistrée.' });
  } catch (err) {
    console.error('adminSaveClient error:', err);
    return json(res, 500, { error: 'Erreur lors de l\'enregistrement de la fiche client.' });
  }
}

// ----------------------------------------------------
// API ESPACE CLIENT CONNECTE
// ----------------------------------------------------

// Inscription et activation : aucun acces n'est donne sans preuve de possession de l'adresse courriel.
// 1) POST /api/client/register enregistre une demande et envoie un lien d'activation (24 h).
// 2) GET /api/client/activate?token=... cree ou active le compte. Le client se connecte ensuite.
// La reponse est identique que l'adresse soit connue ou non (aucune adresse revelee).
const activationsFile = path.join(dataDir, 'client-activations.json');
const ACTIVATION_TTL_MS = 24 * 3600 * 1000;
const REGISTER_DONE_MESSAGE = "Si cette adresse peut être utilisée, un lien d'activation vient d'y être envoyé. Ouvrez-le dans les 24 heures pour activer votre compte, puis connectez-vous.";
const registerAttempts = new Map();
const REGISTER_WINDOW_MS = 60 * 60 * 1000;
const REGISTER_MAX = 5;
const smtpReady = () => !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
const publicSiteUrl = () => String(process.env.PUBLIC_URL || 'https://mockup3d.gposarl.com').replace(/\/+$/, '');

async function loadActivations() {
  try {
    const raw = JSON.parse(await fs.readFile(activationsFile, 'utf8'));
    const now = Date.now();
    return Object.fromEntries(Object.entries(raw || {}).filter(([, a]) => a && a.expiresAt > now));
  } catch { return {}; }
}

async function saveActivations(obj) {
  await fs.mkdir(dataDir, { recursive: true });
  await writeFileAtomic(activationsFile, JSON.stringify(obj));
}

async function sendActivationMail(email, link) {
  const nodemailer = (await import('nodemailer')).default;
  const port = Number(process.env.SMTP_PORT || 587);
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000,
    disableFileAccess: true, disableUrlAccess: true
  });
  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: 'Activez votre compte Graph2Print MockUp3D',
    text: [
      'Bonjour,',
      '',
      'Pour activer votre compte client Graph2Print MockUp3D, ouvrez ce lien dans les 24 heures :',
      link,
      '',
      "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : aucun compte ne sera activé.",
      '',
      'Graph2Print, un service de GPO SARL'
    ].join('\n')
  });
}

export async function clientRegister(req, res) {
  try {
    const ip = clientAddress(req);
    if (loginBlocked(ip)) {
      return json(res, 429, { error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
    }

    const body = await readJson(req);
    const email = (body.email || '').trim().toLowerCase();
    const password = String(body.password || '').trim();
    const nom = String(body.nom || '').trim().slice(0, 80);
    const prenom = String(body.prenom || '').trim().slice(0, 80);

    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json(res, 400, { error: 'Adresse courriel valide requise.' });
    }
    if (!password || password.length < 8 || password === LEGACY_SHARED_PASSWORD) {
      return json(res, 400, { error: 'Le mot de passe doit comporter au moins 8 caractères.' });
    }
    if (!nom) {
      return json(res, 400, { error: 'Votre nom est requis.' });
    }
    if (!smtpReady()) {
      return json(res, 503, { error: "L'inscription en ligne est momentanément indisponible. Contactez l'atelier pour obtenir votre accès." });
    }

    // Limite propre aux inscriptions (evite l'envoi massif de courriels) : 5 par adresse IP et par heure.
    // Compteur separe des connexions : au stand, tous les appareils partagent la meme adresse IP.
    const now = Date.now();
    if (registerAttempts.size > 5000) {
      for (const [k, v] of registerAttempts) if (now - v.start >= REGISTER_WINDOW_MS) registerAttempts.delete(k);
    }
    const reg = registerAttempts.get(ip);
    if (reg && now - reg.start < REGISTER_WINDOW_MS && reg.count >= REGISTER_MAX) {
      return json(res, 429, { error: 'Trop de demandes. Réessayez plus tard.' });
    }
    if (!reg || now - reg.start >= REGISTER_WINDOW_MS) registerAttempts.set(ip, { start: now, count: 1 });
    else reg.count += 1;

    const clients = await loadClients();
    const existing = clients.find(c => String(c.email || '').toLowerCase() === email);
    if (isTrustedAccount(existing)) {
      // Compte deja actif et verifie : meme reponse, aucun courriel, aucune information revelee.
      // Un compte non verifie (ancienne inscription) recoit un lien : le vrai proprietaire de l'adresse le reprend.
      return json(res, 202, { ok: true, pending: true, message: REGISTER_DONE_MESSAGE });
    }

    const activations = await loadActivations();
    for (const [tok, a] of Object.entries(activations)) if (a.email === email) delete activations[tok];
    const token = crypto.randomBytes(32).toString('hex');
    activations[token] = {
      email,
      passwordHash: hashPassword(password),
      nom,
      prenom,
      telephone: String(body.telephone || '').trim().slice(0, 40),
      adresse: String(body.adresse || '').trim().slice(0, 200),
      codePostal: String(body.codePostal || '').trim().slice(0, 20),
      ville: String(body.ville || '').trim().slice(0, 100),
      expiresAt: Date.now() + ACTIVATION_TTL_MS
    };
    await saveActivations(activations);

    try {
      await sendActivationMail(email, `${publicSiteUrl()}/api/client/activate?token=${token}`);
    } catch (mailErr) {
      console.error('clientRegister mail error:', mailErr?.message || mailErr);
      delete activations[token];
      await saveActivations(activations);
      return json(res, 503, { error: "L'envoi du courriel d'activation a échoué. Réessayez plus tard ou contactez l'atelier." });
    }

    return json(res, 202, { ok: true, pending: true, message: REGISTER_DONE_MESSAGE });
  } catch (err) {
    console.error('clientRegister error:', err);
    return json(res, 500, { error: 'Erreur lors de la création du compte.' });
  }
}

const escHtml = (v) => String(v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function activationPage(res, status, title, text, formToken = '') {
  const form = formToken ? `<form method="post" action="/api/client/activate" style="margin:20px 0">
<input type="hidden" name="token" value="${escHtml(formToken)}">
<label for="pwd" style="display:block;font-weight:700;margin-bottom:6px">Mot de passe choisi lors de l'inscription</label>
<input id="pwd" type="password" name="password" required minlength="8" autocomplete="current-password" style="width:100%;box-sizing:border-box;padding:12px;font-size:16px;border:1px solid #cbd5e1;border-radius:8px">
<button type="submit" style="margin-top:14px;min-height:44px;padding:12px 18px;background:#7c3aed;color:#fff;border:0;border-radius:8px;font-weight:700;font-size:16px;cursor:pointer">Activer mon compte</button>
</form>` : '<p><a href="/" style="display:inline-block;min-height:20px;padding:12px 18px;background:#7c3aed;color:#fff;border-radius:8px;text-decoration:none;font-weight:700">Retour au Studio 3D</a></p>';
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer'
  });
  res.end(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escHtml(title)}</title></head><body style="font-family:system-ui,sans-serif;max-width:560px;margin:48px auto;padding:0 20px;line-height:1.5;color:#1f2937"><h1 style="font-size:22px">${escHtml(title)}</h1><p>${escHtml(text)}</p>${form}</body></html>`);
}

async function readFormBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) throw Object.assign(new Error('Requête trop volumineuse'), { status: 413 });
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

const activationFailures = new Map();
const INVALID_LINK = ['Lien invalide ou expiré', "Ce lien d'activation n'est plus valable. Recommencez l'inscription ou contactez l'atelier."];

// GET : affiche le formulaire. POST : verifie le mot de passe choisi a l'inscription, puis active.
// Retaper le mot de passe empeche qu'une personne qui recoit un lien demande par un tiers
// active sans le savoir un compte dont ce tiers connait le mot de passe.
export async function clientActivate(req, res) {
  try {
    if (req.method === 'GET') {
      const token = String(new URL(req.url, 'http://localhost').searchParams.get('token') || '');
      const activations = await loadActivations();
      if (!/^[a-f0-9]{64}$/.test(token) || !activations[token]) return activationPage(res, 400, ...INVALID_LINK);
      return activationPage(res, 200, 'Activer votre compte', "Pour confirmer que c'est bien vous, saisissez le mot de passe choisi lors de votre inscription. Si vous n'avez rien demandé, fermez cette page : aucun compte ne sera activé.", token);
    }

    const ip = clientAddress(req);
    const now = Date.now();
    const fails = activationFailures.get(ip);
    if (fails && now - fails.start < LOGIN_WINDOW_MS && fails.count >= 20) {
      return activationPage(res, 429, 'Trop de tentatives', 'Réessayez dans quelques minutes.');
    }
    const form = await readFormBody(req);
    const token = String(form.get('token') || '');
    const password = String(form.get('password') || '').trim();
    const activations = await loadActivations();
    const pending = /^[a-f0-9]{64}$/.test(token) ? activations[token] : null;
    if (!pending) return activationPage(res, 400, ...INVALID_LINK);

    if (!verifyPassword(password, pending.passwordHash)) {
      if (!fails || now - fails.start >= LOGIN_WINDOW_MS) activationFailures.set(ip, { start: now, count: 1 });
      else fails.count += 1;
      pending.failures = (pending.failures || 0) + 1;
      if (pending.failures >= 5) {
        delete activations[token];
        await saveActivations(activations);
        return activationPage(res, 400, ...INVALID_LINK);
      }
      await saveActivations(activations);
      return activationPage(res, 401, 'Mot de passe incorrect', "Ce n'est pas le mot de passe choisi lors de l'inscription. Réessayez.", token);
    }

    delete activations[token];
    await saveActivations(activations);

    const clients = await loadClients();
    let client = clients.find(c => String(c.email || '').toLowerCase() === pending.email);
    if (isTrustedAccount(client)) {
      return activationPage(res, 200, 'Compte déjà actif', 'Ce compte est déjà activé. Connectez-vous avec votre mot de passe.');
    }
    if (client) {
      // Fiche sans mot de passe, ou mot de passe jamais verifie : le proprietaire de l'adresse la reprend.
      client.passwordHash = pending.passwordHash;
      if (pending.nom) client.nom = pending.nom;
      if (pending.prenom) client.prenom = pending.prenom;
      for (const k of ['telephone', 'adresse', 'codePostal', 'ville']) if (pending[k]) client[k] = pending[k];
    } else {
      client = {
        id: `CLI-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
        email: pending.email,
        passwordHash: pending.passwordHash,
        nom: pending.nom,
        prenom: pending.prenom,
        telephone: pending.telephone,
        adresse: pending.adresse,
        codePostal: pending.codePostal,
        ville: pending.ville,
        pays: 'France',
        dateInscription: new Date().toISOString(),
        notes: 'Inscription directe Espace Client (adresse vérifiée).',
        role: 'client'
      };
      clients.push(client);
    }
    client.emailVerifiedAt = new Date().toISOString();
    if (!(await saveClients(clients))) {
      return activationPage(res, 500, 'Erreur', "L'activation n'a pas pu être enregistrée. Réessayez plus tard ou contactez l'atelier.");
    }
    // Fermer les sessions eventuellement ouvertes sur cette fiche avant verification.
    ensureSessionsLoaded();
    for (const [tok, sess] of clientSessions) if (sess.clientId === client.id) clientSessions.delete(tok);
    await saveSessions();
    return activationPage(res, 200, 'Compte activé', 'Votre compte est activé. Vous pouvez maintenant vous connecter avec votre adresse courriel et votre mot de passe.');
  } catch (err) {
    console.error('clientActivate error:', err);
    return activationPage(res, err.status || 500, 'Erreur', "L'activation n'a pas pu aboutir. Réessayez plus tard ou contactez l'atelier.");
  }
}

export async function clientLogin(req, res) {
  try {
    const body = await readJson(req);
    const email = (body.email || '').trim().toLowerCase();
    const password = String(body.password || '').trim();

    if (!email || !password) {
      return json(res, 400, { error: 'Courriel et mot de passe requis.' });
    }

    const ip = clientAddress(req);
    if (loginBlocked(ip)) {
      return json(res, 429, { error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
    }

    const clients = await loadClients();
    const client = clients.find(c => c.email.toLowerCase() === email);

    if (!client || !verifyPassword(password, client.passwordHash)) {
      recordLoginFailure(ip);
      return json(res, 401, { error: 'Identifiants incorrects. Vérifiez votre courriel et votre mot de passe.' });
    }
    if (!isTrustedAccount(client)) {
      return json(res, 403, { error: "Pour sécuriser votre compte, confirmez votre adresse : refaites l'inscription avec la même adresse courriel, un lien d'activation vous sera envoyé. Ou contactez l'atelier." });
    }

    ensureSessionsLoaded();
    const token = crypto.randomBytes(32).toString('hex');
    clientSessions.set(token, {
      clientId: client.id,
      email: client.email,
      verified: true,
      expiresAt: Date.now() + 30 * 24 * 3600 * 1000
    });
    await saveSessions();
    setSessionCookie(req, res, token);

    const safeProfile = {
      id: client.id,
      email: client.email,
      nom: client.nom,
      prenom: client.prenom,
      telephone: client.telephone,
      adresse: client.adresse,
      codePostal: client.codePostal,
      ville: client.ville
    };

    return json(res, 200, { ok: true, token, client: safeProfile, message: 'Connexion réussie.' });
  } catch (err) {
    console.error('clientLogin error:', err);
    return json(res, 500, { error: 'Erreur lors de la connexion.' });
  }
}

export async function clientGetProfile(req, res) {
  try {
    const session = getClientSession(req);

    if (!session) {
      return json(res, 401, { error: 'Session expirée ou invalide. Veuillez vous reconnecter.' });
    }

    const clients = await loadClients();
    const client = clients.find(c => c.id === session.clientId || c.email.toLowerCase() === session.email.toLowerCase());

    if (!client) {
      return json(res, 404, { error: 'Profil client introuvable.' });
    }

    const stats = await getClientOrdersStats(client.email);

    return json(res, 200, {
      ok: true,
      client: {
        id: client.id,
        email: client.email,
        nom: client.nom,
        prenom: client.prenom,
        telephone: client.telephone,
        adresse: client.adresse,
        codePostal: client.codePostal,
        ville: client.ville,
        ordersCount: stats.ordersCount,
        totalSpent: stats.totalSpent,
        orders: stats.orders,
        generalMessages: Array.isArray(client.messages) ? client.messages : []
      }
    });
  } catch (err) {
    console.error('clientGetProfile error:', err);
    return json(res, 500, { error: 'Erreur lors de la récupération du profil.' });
  }
}

export async function clientUpdateProfile(req, res) {
  try {
    const session = getClientSession(req);

    if (!session) {
      return json(res, 401, { error: 'Session expirée ou invalide. Veuillez vous reconnecter.' });
    }

    const body = await readJson(req);
    const clients = await loadClients();
    const client = clients.find(c => c.id === session.clientId || c.email.toLowerCase() === session.email.toLowerCase());

    if (!client) {
      return json(res, 404, { error: 'Profil client introuvable.' });
    }

    if (body.nom !== undefined) client.nom = String(body.nom).trim();
    if (body.prenom !== undefined) client.prenom = String(body.prenom).trim();
    if (body.telephone !== undefined) client.telephone = String(body.telephone).trim();
    if (body.adresse !== undefined) client.adresse = String(body.adresse).trim();
    if (body.codePostal !== undefined) client.codePostal = String(body.codePostal).trim();
    if (body.ville !== undefined) client.ville = String(body.ville).trim();

    if (body.newPassword && body.newPassword.length >= 6) {
      client.passwordHash = hashPassword(body.newPassword);
    }

    await saveClients(clients);

    return json(res, 200, {
      ok: true,
      message: 'Vos coordonnées ont été enregistrées avec succès.',
      client: {
        id: client.id,
        email: client.email,
        nom: client.nom,
        prenom: client.prenom,
        telephone: client.telephone,
        adresse: client.adresse,
        codePostal: client.codePostal,
        ville: client.ville
      }
    });
  } catch (err) {
    console.error('clientUpdateProfile error:', err);
    return json(res, 500, { error: 'Erreur lors de la mise à jour du profil.' });
  }
}

export async function adminRestoreClients(req, res) {
  if (!authorizeAdmin(req, res)) return;
  try {
    const clients = await loadClients();
    const existingEmails = new Set(clients.map(c => (c.email || '').trim().toLowerCase()));
    let restoredCount = 0;
    const restoredClients = [];

    // 1. Restaurer depuis la corbeille clients_trash.json
    if (fsSync.existsSync(clientsTrashFile)) {
      try {
        const rawTrash = await fs.readFile(clientsTrashFile, 'utf8');
        const trash = JSON.parse(rawTrash);
        if (Array.isArray(trash)) {
          for (const item of trash) {
            const em = (item.email || '').trim().toLowerCase();
            if (em && !existingEmails.has(em)) {
              delete item.deletedAt;
              clients.push(item);
              existingEmails.add(em);
              restoredClients.push(`${item.nom || 'Client'} ${item.prenom || ''} (${em})`);
              restoredCount++;
            }
          }
        }
      } catch (e) {
        console.warn('Erreur lecture clients_trash:', e);
      }
    }

    // 2. Restaurer depuis l'historique physique de tous les dossiers submissions/
    if (fsSync.existsSync(submissionsDir)) {
      const entries = await fs.readdir(submissionsDir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const subPath = path.join(submissionsDir, ent.name, 'submission.json');
        if (!fsSync.existsSync(subPath)) continue;
        try {
          const raw = await fs.readFile(subPath, 'utf8');
          const d = JSON.parse(raw);
          const c = d.client || {};
          const em = (c.email || '').trim().toLowerCase();
          if (em && !existingEmails.has(em)) {
            const newClient = {
              id: `CLI-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
              email: em,
              passwordHash: null,
              nom: c.nom || 'Client',
              prenom: c.prenom || '',
              telephone: c.telephone || '',
              adresse: c.adresse || '',
              codePostal: c.codePostal || '',
              ville: c.ville || '',
              pays: c.pays || 'France',
              dateInscription: d.date || new Date().toISOString(),
              notes: c.notes || 'Fiche client restaurée automatiquement depuis l’historique des commandes.',
              role: 'client'
            };
            clients.push(newClient);
            existingEmails.add(em);
            restoredClients.push(`${newClient.nom} ${newClient.prenom} (${em})`);
            restoredCount++;
          }
        } catch (e) {}
      }
    }

    if (restoredCount > 0) {
      await saveClients(clients);
    }

    return json(res, 200, {
      ok: true,
      restoredCount,
      restoredClients,
      message: restoredCount > 0
        ? `${restoredCount} fiche(s) client restaurée(s) avec succès !`
        : 'Aucune fiche client manquante à restaurer.'
    });
  } catch (err) {
    console.error('adminRestoreClients error:', err);
    return json(res, 500, { error: 'Erreur lors de la restauration des clients.' });
  }
}

// Obtenir la liste des clients dans la corbeille
export async function adminGetClientsTrash(req, res) {
  if (!authorizeAdmin(req, res)) return;
  try {
    let trash = [];
    if (fsSync.existsSync(clientsTrashFile)) {
      const raw = await fs.readFile(clientsTrashFile, 'utf8');
      trash = JSON.parse(raw);
      if (!Array.isArray(trash)) trash = [];
    }
    // Trier du plus récemment supprimé au plus ancien
    trash.sort((a, b) => new Date(b.deletedAt || 0) - new Date(a.deletedAt || 0));
    return json(res, 200, { ok: true, trash });
  } catch (err) {
    return json(res, 500, { error: 'Erreur lecture corbeille.' });
  }
}

// Restaurer UNIQUEMENT le dernier client supprimé
export async function adminRestoreLastClient(req, res) {
  if (!authorizeAdmin(req, res)) return;
  try {
    if (!fsSync.existsSync(clientsTrashFile)) {
      return json(res, 404, { error: 'La corbeille des clients est vide.' });
    }
    const rawTrash = await fs.readFile(clientsTrashFile, 'utf8');
    let trash = JSON.parse(rawTrash);
    if (!Array.isArray(trash) || trash.length === 0) {
      return json(res, 404, { error: 'Aucun client supprimé dans la corbeille.' });
    }

    // Le plus récemment supprimé
    trash.sort((a, b) => new Date(b.deletedAt || 0) - new Date(a.deletedAt || 0));
    const target = trash.shift(); // retire le premier (le plus récent)

    const clients = await loadClients();
    const existing = clients.find(c => c.email.toLowerCase() === target.email.toLowerCase() || c.id === target.id);
    if (existing) {
      // Déjà présent dans les clients
      await fs.writeFile(clientsTrashFile, JSON.stringify(trash, null, 2), 'utf8');
      return json(res, 200, { ok: true, message: `Le client ${target.nom} ${target.prenom} était déjà présent dans la liste active.` });
    }

    delete target.deletedAt;
    clients.push(target);
    await saveClients(clients);
    await fs.writeFile(clientsTrashFile, JSON.stringify(trash, null, 2), 'utf8');

    return json(res, 200, {
      ok: true,
      message: `Dernier client restauré : ${target.nom} ${target.prenom} (${target.email})`,
      restoredClient: target
    });
  } catch (err) {
    console.error('adminRestoreLastClient error:', err);
    return json(res, 500, { error: 'Erreur lors de la restauration du dernier client.' });
  }
}

// Restaurer un client spécifique choisi dans la corbeille
export async function adminRestoreSpecificClient(req, res) {
  if (!authorizeAdmin(req, res)) return;
  try {
    const body = await readJson(req);
    const targetId = (body.id || '').trim();
    const targetEmail = (body.email || '').trim().toLowerCase();

    if (!targetId && !targetEmail) {
      return json(res, 400, { error: 'Identifiant ou email requis pour restaurer.' });
    }

    if (!fsSync.existsSync(clientsTrashFile)) {
      return json(res, 404, { error: 'La corbeille des clients est vide.' });
    }

    const rawTrash = await fs.readFile(clientsTrashFile, 'utf8');
    let trash = JSON.parse(rawTrash);
    if (!Array.isArray(trash) || trash.length === 0) {
      return json(res, 404, { error: 'La corbeille des clients est vide.' });
    }

    const targetIdx = trash.findIndex(c => (targetId && c.id === targetId) || (targetEmail && c.email.toLowerCase() === targetEmail));
    if (targetIdx === -1) {
      return json(res, 404, { error: 'Client introuvable dans la corbeille.' });
    }

    const [target] = trash.splice(targetIdx, 1);
    const clients = await loadClients();
    const existingIdx = clients.findIndex(c => c.email.toLowerCase() === target.email.toLowerCase() || c.id === target.id);

    if (existingIdx === -1) {
      delete target.deletedAt;
      clients.push(target);
      await saveClients(clients);
    }

    await fs.writeFile(clientsTrashFile, JSON.stringify(trash, null, 2), 'utf8');

    return json(res, 200, {
      ok: true,
      message: `Client ${target.nom} ${target.prenom} restauré avec succès !`,
      restoredClient: target
    });
  } catch (err) {
    console.error('adminRestoreSpecificClient error:', err);
    return json(res, 500, { error: 'Erreur lors de la restauration du client.' });
  }
}

export function generateAiAssistantResponse(questionText, clientName = 'Client') {
  const q = String(questionText || '').toLowerCase();
  let answer = '';

  if (q.includes('delai') || q.includes('délai') || q.includes('temps') || q.includes('quand') || q.includes('combien de temps') || q.includes('livr')) {
    answer = `Bonjour ${clientName}. Nos délais habituels de fabrication à l'atelier sont de 48h à 72h ouvrées dès validation de votre Bon à Tirer (BAT). Vous recevez ensuite une notification dès que votre commande est prête ou expédiée.`;
  } else if (q.includes('bat') || q.includes('valid') || q.includes('bon a tirer') || q.includes('bon à tirer') || q.includes('maquette') || q.includes('conforme')) {
    answer = `Bonjour ${clientName}. Pour inspecter votre maquette en 3D et donner votre accord de fabrication, rendez-vous dans l'onglet "Mes Commandes", puis cliquez sur "Valider mon BAT". Dès validation, le travail d'impression est engagé.`;
  } else if (q.includes('qualite') || q.includes('qualité') || q.includes('resolution') || q.includes('résolution') || q.includes('dpi') || q.includes('pixel') || q.includes('flou') || q.includes('format')) {
    answer = `Pour un marquage haute fidélité, nous recommandons des images d'une résolution de 300 DPI (PNG avec fond transparent, JPG haute définition ou PDF vectorisé). Cela garantit un rendu parfaitement net sans pixelisation.`;
  } else if (q.includes('retrait') || q.includes('adresse') || q.includes('givry') || q.includes('magasin') || q.includes('atelier') || q.includes('ou')) {
    answer = `Notre atelier de création et sublimation est situé à Givry-en-Argonne (51330, Marne). Le retrait sur place de votre commande est totalement gratuit aux horaires d'ouverture.`;
  } else if (q.includes('prix') || q.includes('tarif') || q.includes('devis') || q.includes('remise') || q.includes('promo') || q.includes('code') || q.includes('cadeau')) {
    answer = `Nos prix unitaires sont affichés en direct sur chaque support. Si vous disposez d'un code cadeau, vous pouvez le saisir directement dans le panier de commande.`;
  } else {
    answer = `Bonjour ${clientName}. Votre demande a été enregistrée par l'accueil de l'Atelier Graph2Print. Un membre de notre équipe prendra le relais pour vous apporter une réponse personnalisée sous 24h ouvrées.`;
  }

  return {
    id: `MSG-AI-${Date.now().toString(36).toUpperCase()}`,
    author: 'Assistant IA Atelier Graph2Print',
    sender: 'atelier',
    isAi: true,
    text: answer,
    date: new Date().toISOString()
  };
}

export async function clientSendMessage(req, res) {
  try {
    const session = getClientSession(req);

    if (!session) {
      return json(res, 401, { error: 'Session expirée ou invalide. Veuillez vous reconnecter.' });
    }

    const body = await readJson(req);
    const text = String(body.text || '').trim();
    const folder = (body.folder || '').trim();

    if (!text) {
      return json(res, 400, { error: 'Le texte du message est requis.' });
    }

    const clients = await loadClients();
    const client = clients.find(c => c.id === session.clientId || c.email.toLowerCase() === session.email.toLowerCase());

    if (!client) {
      return json(res, 404, { error: 'Profil client introuvable.' });
    }

    const clientName = `${client.prenom || ''} ${client.nom || 'Client'}`.trim() || client.email;
    const newMsg = {
      id: `MSG-${Date.now().toString(36).toUpperCase()}`,
      author: clientName,
      sender: 'client',
      text,
      date: new Date().toISOString()
    };

    // Génération automatique d'une réponse IA d'accueil immédiate
    const aiResponse = generateAiAssistantResponse(text, client.prenom || client.nom || 'Client');

    if (folder && folder !== 'general') {
      const safeFolder = path.basename(folder);
      const subPath = path.join(submissionsDir, safeFolder, 'submission.json');
      if (fsSync.existsSync(subPath)) {
        const subData = JSON.parse(await fs.readFile(subPath, 'utf8'));
        const owner = String(subData.client?.email || '').toLowerCase();
        if (!owner || owner !== session.email.toLowerCase()) {
          return json(res, 403, { error: 'Cette commande ne fait pas partie de votre espace.' });
        }
        if (!Array.isArray(subData.messages)) subData.messages = [];
        subData.messages.push(newMsg);
        subData.messages.push(aiResponse);
        await fs.writeFile(subPath, JSON.stringify(subData, null, 2), 'utf8');
      }
    } else {
      if (!Array.isArray(client.messages)) client.messages = [];
      client.messages.push(newMsg);
      client.messages.push(aiResponse);
      await saveClients(clients);
    }

    return json(res, 200, {
      ok: true,
      message: 'Message envoyé avec succès.',
      newMsg,
      aiResponse
    });
  } catch (err) {
    console.error('clientSendMessage error:', err);
    return json(res, 500, { error: 'Erreur lors de l\'envoi du message.' });
  }
}
