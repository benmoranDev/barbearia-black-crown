/* =========================================================
   Cofre IndexedDB Criptografado — Barbearia Black Crown
   Suporta dois perfis isolados:
   1. Proprietário / Administrador (cofre completo AES-256-GCM + RSA-OAEP)
   2. Cliente (conta própria com senha PBKDF2 + agendamentos próprios criptografados)
   ========================================================= */

window.SalonDB = (function () {
  const DB_NAME = 'BlackCrownSecureDB';
  const DB_VERSION = 3;
  const ENCRYPTED_STORES = ['clients', 'appointments', 'dispatchLog'];
  const FALLBACK_PREFIX = 'blackcrown_secure_v1_';

  let dbInstance = null;
  let usingFallback = false;
  let activeKeyBundle = null; // Chave do Proprietário/Admin (apenas em RAM)
  let activeClientSession = null; // { user, keyBundle } do Cliente logado (apenas em RAM)

  function openDB() {
    return new Promise((resolve) => {
      if (!('indexedDB' in window)) {
        usingFallback = true;
        resolve(null);
        return;
      }

      try {
        const request = window.indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = function (event) {
          const db = event.target.result;
          [
            'meta',
            'busySlots',
            'publicInbox',
            'appointmentStatusMap',
            'clientUsers',
            'clientAppointments',
            'clients',
            'appointments',
            'dispatchLog'
          ].forEach((name) => {
            if (!db.objectStoreNames.contains(name)) {
              db.createObjectStore(name, { keyPath: 'id' });
            }
          });
        };

        request.onsuccess = function (event) {
          dbInstance = event.target.result;
          usingFallback = false;
          resolve(dbInstance);
        };

        request.onerror = function () {
          usingFallback = true;
          resolve(null);
        };
      } catch (e) {
        usingFallback = true;
        resolve(null);
      }
    });
  }

  /* ---------- Operações Raw (IndexedDB / Fallback) ---------- */

  function readFallback(storeName) {
    try {
      const raw = localStorage.getItem(FALLBACK_PREFIX + storeName);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function writeFallback(storeName, items) {
    try {
      localStorage.setItem(FALLBACK_PREFIX + storeName, JSON.stringify(items));
    } catch (e) {
      console.warn('Falha ao gravar fallback:', e);
    }
  }

  function rawGetAll(storeName) {
    if (usingFallback || !dbInstance) {
      return Promise.resolve(readFallback(storeName));
    }
    return new Promise((resolve, reject) => {
      const tx = dbInstance.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  function rawGet(storeName, id) {
    if (usingFallback || !dbInstance) {
      return Promise.resolve(readFallback(storeName).find((x) => x.id === id) || null);
    }
    return new Promise((resolve, reject) => {
      const tx = dbInstance.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  function rawPut(storeName, item) {
    if (usingFallback || !dbInstance) {
      const list = readFallback(storeName);
      const idx = list.findIndex((x) => x.id === item.id);
      if (idx >= 0) list[idx] = item;
      else list.push(item);
      writeFallback(storeName, list);
      return Promise.resolve(item);
    }
    return new Promise((resolve, reject) => {
      const tx = dbInstance.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(item);
      tx.oncomplete = () => resolve(item);
      tx.onerror = () => reject(tx.error);
    });
  }

  function rawDelete(storeName, id) {
    if (usingFallback || !dbInstance) {
      const list = readFallback(storeName).filter((x) => x.id !== id);
      writeFallback(storeName, list);
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const tx = dbInstance.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function rawClear(storeName) {
    if (usingFallback || !dbInstance) {
      writeFallback(storeName, []);
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const tx = dbInstance.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /* ---------- Operações Criptografadas do Proprietário/Admin ---------- */

  function requireUnlocked() {
    if (!activeKeyBundle) {
      throw new Error('Acesso negado: o painel do proprietário está bloqueado.');
    }
  }

  async function putEncrypted(storeName, record) {
    requireUnlocked();
    const envelope = await window.SalonCrypto.encryptJSON(record, activeKeyBundle);
    await rawPut(storeName, { id: record.id, envelope });
    return record;
  }

  async function getAllDecrypted(storeName) {
    requireUnlocked();
    const rows = await rawGetAll(storeName);
    const decrypted = [];
    for (const row of rows) {
      if (row && row.envelope) {
        try {
          const item = await window.SalonCrypto.decryptJSON(row.envelope, activeKeyBundle);
          decrypted.push(item);
        } catch (err) {
          console.warn('Registro ignorado por falha de integridade:', row.id);
        }
      }
    }
    return decrypted;
  }

  /* ---------- Sincronização de Horários Ocupados & Mapa de Status (Sem PII) ---------- */

  async function syncBusySlotsAndStatusMap() {
    requireUnlocked();
    const appointments = await getAllDecrypted('appointments');
    const statusRows = await rawGetAll('appointmentStatusMap');
    const statusById = new Map(statusRows.map((r) => [r.id, r]));

    await rawClear('busySlots');
    for (const ag of appointments) {
      // Se o cliente cancelou pelo painel dele enquanto o admin estava offline, aplica o cancelamento
      const external = statusById.get(ag.id);
      if (external && external.cancelledByClient && ag.status !== 'cancelado') {
        ag.status = 'cancelado';
        await putEncrypted('appointments', ag);
      }

      if (ag.status !== 'cancelado') {
        await rawPut('busySlots', {
          id: ag.id,
          date: ag.date,
          time: ag.time,
          professionalId: ag.professionalId
        });
      }

      await rawPut('appointmentStatusMap', {
        id: ag.id,
        status: ag.status,
        reminder24hSent: Boolean(ag.reminder24hSent),
        confirmedAt: ag.confirmedAt || null,
        cancelledByClient: Boolean(external && external.cancelledByClient)
      });
    }
  }

  /* ---------- Ingestão de Agendamentos/Cadastros Públicos (Inbox Criptografado) ---------- */

  async function ingestPublicInbox() {
    requireUnlocked();
    const vaultMeta = await rawGet('meta', 'vault');
    const pending = await rawGetAll('publicInbox');
    if (pending.length === 0) return 0;

    const existingClients = await getAllDecrypted('clients');
    let importedCount = 0;

    for (const row of pending) {
      try {
        const item = await window.SalonCrypto.decryptFromInbox(
          row.envelope,
          vaultMeta ? vaultMeta.encryptedPrivateKey : null,
          activeKeyBundle
        );

        if (item._inboxType === 'client_registration') {
          const cleanPhone = window.WhatsAppService.sanitizePhoneBR(item.whatsapp);
          const existing = existingClients.find(
            (c) => window.WhatsAppService.sanitizePhoneBR(c.whatsapp) === cleanPhone
          );
          if (!existing) {
            const newClient = {
              id: item.clientId || 'cli-' + Date.now(),
              name: item.name,
              whatsapp: item.whatsapp,
              email: item.email || '',
              birthDate: item.birthDate || '',
              hairType: item.hairType || '',
              notes: item.notes || '',
              hasAccount: true,
              createdAt: item.createdAt || new Date().toISOString()
            };
            await putEncrypted('clients', newClient);
            existingClients.push(newClient);
          } else if (!existing.hasAccount) {
            existing.hasAccount = true;
            if (item.email && !existing.email) existing.email = item.email;
            if (item.hairType && !existing.hairType) existing.hairType = item.hairType;
            await putEncrypted('clients', existing);
          }
          await rawDelete('publicInbox', row.id);
          continue;
        }

        // Agendamento normal vindo da área pública ou do Painel do Cliente
        const cleanPhone = window.WhatsAppService.sanitizePhoneBR(item.clientWhatsapp);
        let client = existingClients.find(
          (c) => window.WhatsAppService.sanitizePhoneBR(c.whatsapp) === cleanPhone
        );
        if (!client) {
          client = {
            id: item.clientId || 'cli-' + Date.now() + '-' + Math.floor(Math.random() * 999),
            name: item.clientName,
            whatsapp: item.clientWhatsapp,
            email: '',
            birthDate: '',
            hairType: '',
            notes: item.notes || '',
            hasAccount: Boolean(item.clientUserId),
            createdAt: item.createdAt || new Date().toISOString()
          };
          await putEncrypted('clients', client);
          existingClients.push(client);
        }

        item.clientId = client.id;
        await putEncrypted('appointments', item);
        await rawDelete('publicInbox', row.id);
        importedCount++;
      } catch (err) {
        console.warn('Falha ao ingerir item da caixa criptografada:', row.id, err);
      }
    }

    await syncBusySlotsAndStatusMap();
    return importedCount;
  }

  /* ---------- Ciclo de Vida do Cofre do Proprietário / Admin ---------- */

  async function init() {
    await openDB();
    try {
      if ('indexedDB' in window) {
        window.indexedDB.deleteDatabase('StudioLumiereDB');
      }
    } catch (e) {
      // ignora
    }

    const vaultMeta = await rawGet('meta', 'vault');
    return {
      isConfigured: Boolean(vaultMeta),
      isUnlocked: Boolean(activeKeyBundle),
      cryptoMode: window.SalonCrypto.hasWebCrypto() ? 'AES-256-GCM' : 'Ofuscação Local (use HTTPS)'
    };
  }

  async function isVaultConfigured() {
    const vaultMeta = await rawGet('meta', 'vault');
    return Boolean(vaultMeta);
  }

  async function setupVault(adminEmail, password, includeDemoData) {
    const salt = window.SalonCrypto.randomBytes(16);
    const keyBundle = await window.SalonCrypto.deriveMasterKeys(password, salt);
    const inboxKeys = await window.SalonCrypto.generateInboxKeyPair(keyBundle);
    const normAdminEmail = String(adminEmail || '').trim().toLowerCase();

    await rawPut('meta', {
      id: 'vault',
      adminEmail: normAdminEmail,
      salt: window.SalonCrypto.bytesToBase64(salt),
      verifier: keyBundle.verifier,
      mode: keyBundle.mode,
      publicKeyJwk: inboxKeys.publicKeyJwk,
      encryptedPrivateKey: inboxKeys.encryptedPrivateKey,
      createdAt: new Date().toISOString()
    });

    activeKeyBundle = keyBundle;

    if (includeDemoData) {
      for (const c of window.SalonData.createDemoClients()) {
        await putEncrypted('clients', c);
      }
      for (const a of window.SalonData.createDemoAppointments()) {
        await putEncrypted('appointments', a);
      }
    }

    await ingestPublicInbox();
    await syncBusySlotsAndStatusMap();
    return { ok: true, mode: keyBundle.mode, adminEmail: normAdminEmail };
  }

  async function unlockVault(password) {
    const vaultMeta = await rawGet('meta', 'vault');
    if (!vaultMeta) return { ok: false, reason: 'not_configured' };

    const salt = window.SalonCrypto.base64ToBytes(vaultMeta.salt);
    const keyBundle = await window.SalonCrypto.deriveMasterKeys(password, salt);

    if (keyBundle.verifier !== vaultMeta.verifier) {
      return { ok: false, reason: 'invalid_password' };
    }

    activeKeyBundle = keyBundle;
    const ingested = await ingestPublicInbox();
    await syncBusySlotsAndStatusMap();
    return { ok: true, mode: keyBundle.mode, ingested, adminEmail: vaultMeta.adminEmail || '' };
  }

  async function unifiedLogin(identifier, password) {
    const rawId = String(identifier || '').trim().toLowerCase();
    if (!rawId || !password) {
      return { ok: false, reason: 'invalid_credentials' };
    }

    // 1. Verifica se corresponde à conta do Proprietário / Administrador
    const vaultMeta = await rawGet('meta', 'vault');
    if (vaultMeta) {
      const adminEmail = (vaultMeta.adminEmail || 'admin').toLowerCase();
      if (rawId === adminEmail || (!vaultMeta.adminEmail && rawId === 'admin')) {
        const res = await unlockVault(password);
        if (res.ok) {
          return {
            ok: true,
            role: 'admin',
            adminEmail: vaultMeta.adminEmail || 'Proprietário',
            ingested: res.ingested || 0,
            mode: res.mode
          };
        }
        return { ok: false, reason: 'invalid_credentials' };
      }
    }

    // 2. Caso contrário, tenta autenticar como conta de Cliente
    const clientRes = await loginClientAccount(identifier, password);
    if (clientRes.ok) {
      return {
        ok: true,
        role: 'cliente',
        user: clientRes.user
      };
    }

    return { ok: false, reason: 'invalid_credentials' };
  }

  function lockVault() {
    activeKeyBundle = null;
  }

  async function changePassword(currentPassword, newPassword) {
    const check = await unlockVault(currentPassword);
    if (!check.ok) return { ok: false, reason: 'invalid_password' };

    const [clients, appointments, dispatchLog] = await Promise.all([
      getAllDecrypted('clients'),
      getAllDecrypted('appointments'),
      getAllDecrypted('dispatchLog')
    ]);

    const newSalt = window.SalonCrypto.randomBytes(16);
    const newKeyBundle = await window.SalonCrypto.deriveMasterKeys(newPassword, newSalt);
    const newInboxKeys = await window.SalonCrypto.generateInboxKeyPair(newKeyBundle);

    activeKeyBundle = newKeyBundle;

    await rawPut('meta', {
      id: 'vault',
      adminEmail: (await rawGet('meta', 'vault'))?.adminEmail || '',
      salt: window.SalonCrypto.bytesToBase64(newSalt),
      verifier: newKeyBundle.verifier,
      mode: newKeyBundle.mode,
      publicKeyJwk: newInboxKeys.publicKeyJwk,
      encryptedPrivateKey: newInboxKeys.encryptedPrivateKey,
      updatedAt: new Date().toISOString()
    });

    for (const store of ENCRYPTED_STORES) await rawClear(store);
    for (const c of clients) await putEncrypted('clients', c);
    for (const a of appointments) await putEncrypted('appointments', a);
    for (const l of dispatchLog) await putEncrypted('dispatchLog', l);

    return { ok: true };
  }

  /* ---------- Contas de Usuários CLIENTE (Painel do Cliente) ---------- */

  function normalizeIdentifier(str) {
    const raw = String(str || '').trim().toLowerCase();
    if (raw.includes('@')) return raw;
    return window.WhatsAppService.sanitizePhoneBR(raw);
  }

  async function registerClientAccount(profile, password) {
    const allUsers = await rawGetAll('clientUsers');
    const normPhone = window.WhatsAppService.sanitizePhoneBR(profile.whatsapp);
    const normEmail = (profile.email || '').trim().toLowerCase();

    const duplicate = allUsers.find(
      (u) => u.phoneKey === normPhone || (normEmail && u.emailKey === normEmail)
    );
    if (duplicate) {
      return { ok: false, reason: 'already_exists' };
    }

    const salt = window.SalonCrypto.randomBytes(16);
    const keyBundle = await window.SalonCrypto.deriveMasterKeys(password, salt);
    const userId = 'usr-' + Date.now();
    const profilePayload = {
      id: userId,
      name: profile.name.trim(),
      whatsapp: profile.whatsapp.trim(),
      email: normEmail,
      hairType: profile.hairType || '',
      notes: profile.notes || '',
      createdAt: new Date().toISOString()
    };

    const encryptedProfile = await window.SalonCrypto.encryptJSON(profilePayload, keyBundle);

    await rawPut('clientUsers', {
      id: userId,
      phoneKey: normPhone,
      emailKey: normEmail,
      salt: window.SalonCrypto.bytesToBase64(salt),
      verifier: keyBundle.verifier,
      mode: keyBundle.mode,
      profileEnvelope: encryptedProfile,
      createdAt: profilePayload.createdAt
    });

    // Envia cópia criptografada para o cofre do Proprietário/Admin
    const vaultMeta = await rawGet('meta', 'vault');
    const inboxEnvelope = await window.SalonCrypto.encryptForInbox(
      Object.assign({ _inboxType: 'client_registration', clientId: userId }, profilePayload),
      vaultMeta ? vaultMeta.publicKeyJwk : null
    );
    await rawPut('publicInbox', { id: 'reg-' + userId, envelope: inboxEnvelope });

    activeClientSession = { user: profilePayload, keyBundle };
    return { ok: true, user: profilePayload };
  }

  async function loginClientAccount(identifier, password) {
    const key = normalizeIdentifier(identifier);
    if (!key) return { ok: false, reason: 'invalid_credentials' };

    const allUsers = await rawGetAll('clientUsers');
    const found = allUsers.find((u) => u.phoneKey === key || (u.emailKey && u.emailKey === key));
    if (!found) {
      return { ok: false, reason: 'invalid_credentials' };
    }

    const salt = window.SalonCrypto.base64ToBytes(found.salt);
    const keyBundle = await window.SalonCrypto.deriveMasterKeys(password, salt);
    if (keyBundle.verifier !== found.verifier) {
      return { ok: false, reason: 'invalid_credentials' };
    }

    const userProfile = await window.SalonCrypto.decryptJSON(found.profileEnvelope, keyBundle);
    activeClientSession = { user: userProfile, keyBundle };
    return { ok: true, user: userProfile };
  }

  function logoutClientAccount() {
    activeClientSession = null;
  }

  function getActiveClient() {
    return activeClientSession ? activeClientSession.user : null;
  }

  async function updateActiveClientProfile(updates) {
    if (!activeClientSession) throw new Error('Nenhum cliente logado.');
    const current = activeClientSession.user;
    const updated = Object.assign({}, current, {
      name: updates.name.trim(),
      whatsapp: updates.whatsapp.trim(),
      email: (updates.email || '').trim().toLowerCase(),
      hairType: updates.hairType || '',
      notes: updates.notes || ''
    });

    const userRow = await rawGet('clientUsers', current.id);
    if (!userRow) throw new Error('Conta não encontrada.');

    userRow.phoneKey = window.WhatsAppService.sanitizePhoneBR(updated.whatsapp);
    userRow.emailKey = updated.email;
    userRow.profileEnvelope = await window.SalonCrypto.encryptJSON(updated, activeClientSession.keyBundle);
    await rawPut('clientUsers', userRow);

    activeClientSession.user = updated;
    return updated;
  }

  async function getClientOwnAppointments() {
    if (!activeClientSession) return [];
    const ownerId = activeClientSession.user.id;
    const rows = await rawGetAll('clientAppointments');
    const mine = rows.filter((r) => r.ownerId === ownerId);
    const statusRows = await rawGetAll('appointmentStatusMap');
    const statusById = new Map(statusRows.map((s) => [s.id, s]));

    const result = [];
    for (const row of mine) {
      try {
        const ag = await window.SalonCrypto.decryptJSON(row.envelope, activeClientSession.keyBundle);
        const liveStatus = statusById.get(ag.id);
        if (liveStatus) {
          ag.status = liveStatus.status;
          ag.reminder24hSent = liveStatus.reminder24hSent;
          ag.confirmedAt = liveStatus.confirmedAt;
        }
        result.push(ag);
      } catch (e) {
        // ignora
      }
    }

    return result.sort((a, b) => {
      const da = window.WhatsAppService.getAppointmentDateObj(a.date, a.time);
      const db = window.WhatsAppService.getAppointmentDateObj(b.date, b.time);
      return (db ? db.getTime() : 0) - (da ? da.getTime() : 0);
    });
  }

  async function cancelClientOwnAppointment(appointmentId) {
    if (!activeClientSession) throw new Error('Nenhum cliente logado.');
    const row = await rawGet('clientAppointments', appointmentId);
    if (!row || row.ownerId !== activeClientSession.user.id) {
      throw new Error('Agendamento não pertence a esta conta.');
    }

    const ag = await window.SalonCrypto.decryptJSON(row.envelope, activeClientSession.keyBundle);
    ag.status = 'cancelado';
    row.envelope = await window.SalonCrypto.encryptJSON(ag, activeClientSession.keyBundle);
    await rawPut('clientAppointments', row);

    // Atualiza mapa de status e libera horário na agenda pública
    await rawPut('appointmentStatusMap', {
      id: appointmentId,
      status: 'cancelado',
      reminder24hSent: Boolean(ag.reminder24hSent),
      confirmedAt: ag.confirmedAt || null,
      cancelledByClient: true
    });
    await rawDelete('busySlots', appointmentId);
  }

  /* ---------- API Pública & Envio de Agendamentos ---------- */

  async function getPublicBusySlots() {
    return rawGetAll('busySlots');
  }

  async function submitPublicBooking(bookingObj) {
    // Se cliente estiver logado, salva também uma cópia criptografada para o Painel do Cliente
    if (activeClientSession) {
      bookingObj.clientUserId = activeClientSession.user.id;
      const clientEnv = await window.SalonCrypto.encryptJSON(bookingObj, activeClientSession.keyBundle);
      await rawPut('clientAppointments', {
        id: bookingObj.id,
        ownerId: activeClientSession.user.id,
        envelope: clientEnv
      });
    }

    await rawPut('appointmentStatusMap', {
      id: bookingObj.id,
      status: bookingObj.status || 'pendente',
      reminder24hSent: Boolean(bookingObj.reminder24hSent),
      confirmedAt: bookingObj.confirmedAt || null,
      cancelledByClient: false
    });

    if (activeKeyBundle) {
      await putEncrypted('appointments', bookingObj);
      await syncBusySlotsAndStatusMap();
      return { storedIn: 'vault' };
    }

    const vaultMeta = await rawGet('meta', 'vault');
    const envelope = await window.SalonCrypto.encryptForInbox(
      bookingObj,
      vaultMeta ? vaultMeta.publicKeyJwk : null
    );

    await rawPut('publicInbox', { id: bookingObj.id, envelope });
    await rawPut('busySlots', {
      id: bookingObj.id,
      date: bookingObj.date,
      time: bookingObj.time,
      professionalId: bookingObj.professionalId
    });
    return { storedIn: 'encrypted_inbox' };
  }

  /* ---------- Exportação / Importação Criptografada (Admin) ---------- */

  async function exportEncryptedBackup() {
    requireUnlocked();
    const [clients, appointments, dispatchLog] = await Promise.all([
      getAllDecrypted('clients'),
      getAllDecrypted('appointments'),
      getAllDecrypted('dispatchLog')
    ]);
    const payload = {
      exportedAt: new Date().toISOString(),
      app: DB_NAME,
      clients,
      appointments,
      dispatchLog
    };
    const encryptedEnvelope = await window.SalonCrypto.encryptJSON(payload, activeKeyBundle);
    return {
      format: 'black-crown-encrypted-backup-v1',
      exportedAt: payload.exportedAt,
      envelope: encryptedEnvelope
    };
  }

  async function importEncryptedBackup(backupObj) {
    requireUnlocked();
    if (!backupObj || backupObj.format !== 'black-crown-encrypted-backup-v1' || !backupObj.envelope) {
      throw new Error('Arquivo inválido ou não corresponde a um backup criptografado.');
    }
    const payload = await window.SalonCrypto.decryptJSON(backupObj.envelope, activeKeyBundle);
    if (!Array.isArray(payload.clients) || !Array.isArray(payload.appointments)) {
      throw new Error('Estrutura de backup corrompida.');
    }
    for (const store of ENCRYPTED_STORES) await rawClear(store);
    for (const c of payload.clients) await putEncrypted('clients', c);
    for (const a of payload.appointments) await putEncrypted('appointments', a);
    if (Array.isArray(payload.dispatchLog)) {
      for (const l of payload.dispatchLog) await putEncrypted('dispatchLog', l);
    }
    await syncBusySlotsAndStatusMap();
  }

  async function resetDemoData() {
    requireUnlocked();
    for (const store of ENCRYPTED_STORES) await rawClear(store);
    await rawClear('publicInbox');
    for (const c of window.SalonData.createDemoClients()) await putEncrypted('clients', c);
    for (const a of window.SalonData.createDemoAppointments()) await putEncrypted('appointments', a);
    await syncBusySlotsAndStatusMap();
  }

  return {
    init,
    isVaultConfigured,
    isUnlocked: () => Boolean(activeKeyBundle),
    setupVault,
    unlockVault,
    unifiedLogin,
    lockVault,
    changePassword,
    // Client Users
    registerClientAccount,
    loginClientAccount,
    logoutClientAccount,
    getActiveClient,
    updateActiveClientProfile,
    getClientOwnAppointments,
    cancelClientOwnAppointment,
    // Public & Admin
    getPublicBusySlots,
    submitPublicBooking,
    getAllClients: () => getAllDecrypted('clients'),
    saveClient: (client) => putEncrypted('clients', client),
    deleteClient: (id) => {
      requireUnlocked();
      return rawDelete('clients', id);
    },
    getAllAppointments: () => getAllDecrypted('appointments'),
    saveAppointment: async (ag) => {
      await putEncrypted('appointments', ag);
      await syncBusySlotsAndStatusMap();
      return ag;
    },
    deleteAppointment: async (id) => {
      requireUnlocked();
      await rawDelete('appointments', id);
      await rawDelete('appointmentStatusMap', id);
      await syncBusySlotsAndStatusMap();
    },
    getDispatchLogs: () => getAllDecrypted('dispatchLog'),
    addDispatchLog: (entry) => putEncrypted('dispatchLog', entry),
    exportEncryptedBackup,
    importEncryptedBackup,
    resetDemoData
  };
})();
