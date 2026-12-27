/* =========================================================
   Aplicação Principal — Barbearia Black Crown
   Separação Estrita: Site Público vs. Área Restrita Criptografada
   ========================================================= */

(function () {
  'use strict';

  const WA_CONFIG_KEY = 'blackcrown_wa_config_v1';
  const IG_POSTS_KEY = 'blackcrown_ig_posts_v1';
  const AUTO_LOCK_MS = 15 * 60 * 1000; // 15 minutos de inatividade
  const MAX_FAILED_ATTEMPTS = 5;
  const LOCKOUT_MS = 30 * 1000; // 30 segundos após 5 tentativas incorretas

  let state = {
    isAdminUnlocked: false,
    pendingBookingRedirect: false,
    cryptoMode: 'AES-256-GCM',
    busySlots: [], // Público: apenas { date, time, professionalId }, SEM dados pessoais
    clients: [], // Carregado APENAS quando desbloqueado
    appointments: [], // Carregado APENAS quando desbloqueado
    dispatchLog: [], // Carregado APENAS quando desbloqueado
    waConfig: null,
    selectedCategory: 'todos',
    selectedIgFilter: 'todos',
    igPosts: [],
    selectedProcedureIds: [],
    selectedTime: '',
    likedGalleryIds: new Set(),
    notifiedIds: new Set(),
    failedAttempts: 0,
    lockoutUntil: 0
  };

  let revealObserver = null;
  let autoLockTimer = null;
  let monitor24hInterval = null;

  /* ---------- Utilitários ---------- */

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getInitials(name) {
    const parts = String(name || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function loadWaConfig() {
    try {
      const raw = localStorage.getItem(WA_CONFIG_KEY);
      const saved = raw ? JSON.parse(raw) : {};
      return Object.assign({}, window.SalonData.DEFAULT_WA_CONFIG, saved);
    } catch (e) {
      return Object.assign({}, window.SalonData.DEFAULT_WA_CONFIG);
    }
  }

  function saveWaConfig(cfg) {
    try {
      localStorage.setItem(WA_CONFIG_KEY, JSON.stringify(cfg));
    } catch (e) {
      console.warn('Erro ao salvar config WhatsApp:', e);
    }
  }

  function loadIgPosts() {
    try {
      const raw = localStorage.getItem(IG_POSTS_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch (e) {
      // ignora
    }
    return window.SalonData.SOCIAL_GALLERY.slice();
  }

  function saveIgPosts(posts) {
    try {
      localStorage.setItem(IG_POSTS_KEY, JSON.stringify(posts));
    } catch (e) {
      console.warn('Erro ao salvar posts do Instagram:', e);
    }
  }

  function showToast(title, message, variant) {
    const container = document.getElementById('toastContainer');
    const bgClass =
      variant === 'success'
        ? 'bg-success text-white'
        : variant === 'warning'
        ? 'bg-warning text-light'
        : variant === 'danger'
        ? 'bg-danger text-white'
        : 'bg-dark text-white';

    const toastId = 'toast-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
    const html =
      '<div id="' + toastId + '" class="toast custom-toast mb-2" role="alert" aria-live="assertive" aria-atomic="true" data-delay="4500">' +
        '<div class="toast-header ' + bgClass + '">' +
          '<strong class="mr-auto">' + escapeHtml(title) + '</strong>' +
          '<button type="button" class="ml-2 mb-1 close ' + (variant === 'warning' ? 'text-light' : 'text-white') + '" data-dismiss="toast" aria-label="Fechar">' +
            '<span aria-hidden="true">&times;</span>' +
          '</button>' +
        '</div>' +
        '<div class="toast-body bg-white text-light">' + escapeHtml(message) + '</div>' +
      '</div>';

    container.insertAdjacentHTML('beforeend', html);
    const $toast = window.jQuery('#' + toastId);
    $toast.toast('show');
    $toast.on('hidden.bs.toast', function () {
      $toast.remove();
    });
  }

  function maskPhoneBR(value) {
    const digits = String(value || '').replace(/\D/g, '').slice(0, 11);
    if (digits.length <= 2) return digits ? '(' + digits : '';
    if (digits.length <= 6) return '(' + digits.slice(0, 2) + ') ' + digits.slice(2);
    if (digits.length <= 10) {
      return '(' + digits.slice(0, 2) + ') ' + digits.slice(2, 6) + '-' + digits.slice(6);
    }
    return '(' + digits.slice(0, 2) + ') ' + digits.slice(2, 7) + '-' + digits.slice(7);
  }

  /* ---------- Animações Scroll Reveal ---------- */

  function initScrollReveal() {
    if (!('IntersectionObserver' in window)) {
      document.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-visible'));
      return;
    }

    revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -30px 0px' }
    );

    observeRevealElements();
  }

  function observeRevealElements() {
    if (!revealObserver) return;
    document.querySelectorAll('.reveal:not(.is-visible)').forEach((el) => {
      revealObserver.observe(el);
    });
  }

  /* ---------- Controle de Visibilidade do Agendamento (Somente Logados) ---------- */

  function isUserAuthenticated() {
    return state.isAdminUnlocked || Boolean(window.SalonDB.getActiveClient());
  }

  function syncBookingSectionVisibility() {
    const agendarEl = document.getElementById('agendar');
    if (!agendarEl) return;
    if (isUserAuthenticated()) {
      agendarEl.classList.remove('d-none');
      agendarEl.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-visible'));
    } else {
      agendarEl.classList.add('d-none');
    }
  }

  async function openUnifiedAuthModal(requireForBooking) {
    state.pendingBookingRedirect = Boolean(requireForBooking);
    document.getElementById('clientLoginForm').reset();
    document.getElementById('clientRegisterForm').reset();
    document.getElementById('clientLoginError').classList.add('d-none');
    document.getElementById('clientRegisterError').classList.add('d-none');

    const notice = document.getElementById('authRequiredNotice');
    if (notice) {
      notice.classList.toggle('d-none', !requireForBooking);
    }

    const configured = await window.SalonDB.isVaultConfigured();
    const setupWrap = document.getElementById('ownerFirstSetupLinkWrap');
    if (setupWrap) {
      setupWrap.classList.toggle('d-none', configured);
    }

    window.jQuery('#clientAuthModal').modal('show');
  }

  function requestBookingAccess() {
    if (isUserAuthenticated()) {
      syncBookingSectionVisibility();
      if (window.SalonDB.getActiveClient()) {
        prefillBookingForLoggedClient();
      }
      document.getElementById('agendar').scrollIntoView({ behavior: 'smooth' });
    } else {
      openUnifiedAuthModal(true);
    }
  }

  window.requestBookingAccess = requestBookingAccess;

  /* ---------- Segurança & Sessão Administrativa ---------- */

  function resetAutoLockTimer() {
    if (autoLockTimer) clearTimeout(autoLockTimer);
    if (!state.isAdminUnlocked) return;
    autoLockTimer = setTimeout(function () {
      lockAdminSession('Sessão bloqueada automaticamente por inatividade (15 min).');
    }, AUTO_LOCK_MS);
  }

  function clearAdminDOM() {
    const idsToClear = ['clientsTableBody', 'agendaTableBody', 'whatsapp24hContainer', 'dispatchLogList'];
    idsToClear.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = '';
    });
    const sel = document.getElementById('registeredClientSelect');
    if (sel) sel.innerHTML = '<option value="">— Novo cliente (preencher manualmente abaixo) —</option>';
  }

  async function unlockAdminSession(ingestedCount) {
    // Garante separação de sessões: encerra sessão de cliente se ativa
    if (window.SalonDB.getActiveClient()) {
      logoutClientSession(false);
    }

    state.isAdminUnlocked = true;
    await loadAdminDataFromVault();

    document.getElementById('adminProtectedArea').classList.remove('d-none');
    syncBookingSectionVisibility();
    document.querySelectorAll('.admin-only-control').forEach((el) => el.classList.remove('d-none'));
    document.querySelectorAll('.public-only-control').forEach((el) => el.classList.add('d-none'));

    document.getElementById('unifiedAuthIcon').className = 'fas fa-user-shield text-success mr-1';
    document.getElementById('unifiedAuthLabel').textContent = 'Proprietário';
    document.getElementById('adminCryptoBadge').textContent = state.cryptoMode;
    document.getElementById('dbEngineBadge').innerHTML =
      '<i class="fas fa-lock text-success mr-1"></i>' + escapeHtml(state.cryptoMode);

    renderAdminViews();
    renderTeamAndSocialGallery();
    renderTimeSlots();
    resetAutoLockTimer();

    if (monitor24hInterval) clearInterval(monitor24hInterval);
    monitor24hInterval = setInterval(function () {
      if (state.isAdminUnlocked) renderWhatsApp24hPanel();
    }, 30000);

    if (ingestedCount > 0) {
      showToast(
        'Novos Agendamentos Online',
        ingestedCount === 1
          ? '1 agendamento criptografado do site foi importado para a agenda.'
          : ingestedCount + ' agendamentos criptografados do site foram importados para a agenda.',
        'success'
      );
    }

    if (state.pendingBookingRedirect) {
      state.pendingBookingRedirect = false;
      document.getElementById('agendar').scrollIntoView({ behavior: 'smooth' });
    } else {
      document.getElementById('adminProtectedArea').scrollIntoView({ behavior: 'smooth' });
    }
  }

  async function lockAdminSession(reasonMsg) {
    window.SalonDB.lockVault();
    state.isAdminUnlocked = false;
    state.clients = [];
    state.appointments = [];
    state.dispatchLog = [];

    if (autoLockTimer) clearTimeout(autoLockTimer);
    if (monitor24hInterval) clearInterval(monitor24hInterval);

    clearAdminDOM();
    document.getElementById('adminProtectedArea').classList.add('d-none');
    syncBookingSectionVisibility();
    document.querySelectorAll('.admin-only-control').forEach((el) => el.classList.add('d-none'));
    document.querySelectorAll('.public-only-control').forEach((el) => el.classList.remove('d-none'));

    document.getElementById('unifiedAuthIcon').className = 'far fa-user-circle mr-1';
    document.getElementById('unifiedAuthLabel').textContent = 'Entrar / Cadastrar';
    document.getElementById('navBadge24h').classList.add('d-none');

    await loadPublicBusySlots();
    renderTeamAndSocialGallery();
    renderTimeSlots();

    if (reasonMsg) {
      showToast('Painel Bloqueado', reasonMsg, 'warning');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  /* ---------- Sessão & Painel do Cliente ---------- */

  function prefillBookingForLoggedClient() {
    const user = window.SalonDB.getActiveClient();
    if (!user) return;
    document.getElementById('clientName').value = user.name || '';
    document.getElementById('clientWhatsapp').value = user.whatsapp || '';
  }

  async function enterClientSession(user) {
    if (state.isAdminUnlocked) {
      await lockAdminSession(null);
    }

    const firstName = String(user.name || 'Cliente').trim().split(/\s+/)[0];
    document.getElementById('unifiedAuthIcon').className = 'fas fa-user-check text-accent mr-1';
    document.getElementById('unifiedAuthLabel').textContent = firstName;
    document.getElementById('clientPortalAvatar').textContent = getInitials(user.name);
    document.getElementById('clientPortalName').textContent = user.name;
    document.getElementById('clientPortalContact').textContent =
      user.whatsapp + (user.email ? ' • ' + user.email : '');

    document.getElementById('clientPortalArea').classList.remove('d-none');
    syncBookingSectionVisibility();
    prefillBookingForLoggedClient();
    await renderClientPortal();
    if (state.pendingBookingRedirect) {
      state.pendingBookingRedirect = false;
      document.getElementById('agendar').scrollIntoView({ behavior: 'smooth' });
    } else {
      document.getElementById('clientPortalArea').scrollIntoView({ behavior: 'smooth' });
    }
  }

  function logoutClientSession(notify) {
    window.SalonDB.logoutClientAccount();
    document.getElementById('clientPortalArea').classList.add('d-none');
    document.getElementById('clientAppointmentsBody').innerHTML = '';
    document.getElementById('unifiedAuthIcon').className = 'far fa-user-circle mr-1';
    document.getElementById('unifiedAuthLabel').textContent = 'Entrar / Cadastrar';
    syncBookingSectionVisibility();
    if (notify) {
      showToast('Sessão Encerrada', 'Você saiu do Painel do Cliente com segurança.', 'warning');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  async function renderClientPortal() {
    const user = window.SalonDB.getActiveClient();
    if (!user) return;

    const myAgs = await window.SalonDB.getClientOwnAppointments();
    const total = myAgs.length;
    const confirmed = myAgs.filter((a) => a.status === 'confirmado').length;
    const pending = myAgs.filter((a) => a.status === 'pendente').length;

    document.getElementById('clientKpiTotal').textContent = String(total);
    document.getElementById('clientKpiConfirmed').textContent = String(confirmed);
    document.getElementById('clientKpiPending').textContent = String(pending);

    const tbody = document.getElementById('clientAppointmentsBody');
    const emptyEl = document.getElementById('clientAppointmentsEmpty');

    if (myAgs.length === 0) {
      tbody.innerHTML = '';
      emptyEl.classList.remove('d-none');
      return;
    }

    emptyEl.classList.add('d-none');
    const statusLabels = {
      pendente: 'Aguardando Confirmação',
      confirmado: 'Confirmado',
      concluido: 'Concluído',
      cancelado: 'Cancelado'
    };

    tbody.innerHTML = myAgs
      .map((ag) => {
        const { names, totalPrice, totalDuration } = window.WhatsAppService.resolveProcedureDetails(ag.procedureIds);
        const profName = window.WhatsAppService.resolveProfessionalName(ag.professionalId).split(' (')[0];
        const canCancel = ag.status === 'pendente' || ag.status === 'confirmado';

        return (
          '<tr>' +
            '<td class="text-nowrap">' +
              '<div class="font-weight-bold">' + window.WhatsAppService.formatDateBR(ag.date) + '</div>' +
              '<small class="text-muted"><i class="far fa-clock mr-1"></i>' + escapeHtml(ag.time) + ' (' + totalDuration + 'm)</small>' +
            '</td>' +
            '<td class="small">' + escapeHtml(names) + '</td>' +
            '<td class="small">' + escapeHtml(profName) + '</td>' +
            '<td class="font-weight-bold text-nowrap text-accent">' + window.WhatsAppService.formatCurrency(totalPrice) + '</td>' +
            '<td>' +
              '<span class="status-badge status-' + ag.status + '">' + escapeHtml(statusLabels[ag.status] || ag.status) + '</span>' +
            '</td>' +
            '<td class="text-right text-nowrap">' +
              (canCancel
                ? '<button type="button" class="btn btn-sm btn-outline-danger rounded-pill px-2 btn-client-cancel-ag" data-id="' + ag.id + '"><i class="fas fa-times mr-1"></i>Cancelar</button>'
                : '<span class="small text-muted">—</span>') +
            '</td>' +
          '</tr>'
        );
      })
      .join('');
  }

  async function openAuthModal(forcedMode) {
    const setupForm = document.getElementById('authSetupForm');
    const unlockForm = document.getElementById('authUnlockForm');
    const changeForm = document.getElementById('authChangeForm');

    [setupForm, unlockForm, changeForm].forEach((f) => {
      f.classList.add('d-none');
      f.reset();
    });
    ['setupAuthError', 'unlockAuthError', 'changeAuthError'].forEach((id) => {
      document.getElementById(id).classList.add('d-none');
    });

    if (forcedMode === 'change') {
      document.getElementById('adminAuthModalLabel').innerHTML =
        '<i class="fas fa-key text-accent mr-2"></i>Alterar Senha Mestra';
      changeForm.classList.remove('d-none');
    } else {
      const configured = await window.SalonDB.isVaultConfigured();
      if (!configured) {
        document.getElementById('adminAuthModalLabel').innerHTML =
          '<i class="fas fa-shield-alt text-accent mr-2"></i>Configurar Cofre Seguro';
        setupForm.classList.remove('d-none');
      } else {
        document.getElementById('adminAuthModalLabel').innerHTML =
          '<i class="fas fa-lock text-accent mr-2"></i>Área Restrita do Salão';
        unlockForm.classList.remove('d-none');
      }
    }

    window.jQuery('#adminAuthModal').modal('show');
  }

  /* ---------- Carregamento de Dados ---------- */

  async function loadPublicBusySlots() {
    state.busySlots = await window.SalonDB.getPublicBusySlots();
  }

  async function loadAdminDataFromVault() {
    if (!state.isAdminUnlocked) return;
    const [clients, appointments, dispatchLog, busySlots] = await Promise.all([
      window.SalonDB.getAllClients(),
      window.SalonDB.getAllAppointments(),
      window.SalonDB.getDispatchLogs(),
      window.SalonDB.getPublicBusySlots()
    ]);

    state.clients = clients.sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR'));
    state.appointments = appointments.sort((a, b) => {
      const da = window.WhatsAppService.getAppointmentDateObj(a.date, a.time);
      const db = window.WhatsAppService.getAppointmentDateObj(b.date, b.time);
      return (db ? db.getTime() : 0) - (da ? da.getTime() : 0);
    });
    state.dispatchLog = dispatchLog.sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime());
    state.busySlots = busySlots;
  }

  /* ---------- Render Público: Promoções, Procedimentos, Equipe, Galeria & Formulário ---------- */

  function renderFeaturedPromotions() {
    const grid = document.getElementById('featuredPromosGrid');
    if (!grid) return;

    const promos = window.SalonData.PROCEDURES.filter((p) => Boolean(p.promoLabel)).slice(0, 4);

    grid.innerHTML = promos
      .map((proc, idx) => {
        const isSelected = state.selectedProcedureIds.includes(proc.id);
        const detailUrl = window.SalonCart.getProcedureUrl(proc.id);
        return (
          '<div class="col-md-6 col-lg-3 mb-4 reveal ' + (idx % 2 === 1 ? 'reveal-delay-1' : '') + '">' +
            '<div class="card promo-banner-card glass-card h-100 shadow-sm">' +
              '<a href="' + detailUrl + '" class="procedure-img-wrap d-block">' +
                '<img src="' + escapeHtml(proc.image) + '" alt="' + escapeHtml(proc.name) + '" class="procedure-img" loading="lazy">' +
                '<div class="procedure-img-overlay">' +
                  '<span class="badge badge-warning rounded-pill px-2 py-1 shadow-sm"><i class="fas fa-fire mr-1"></i>' + escapeHtml(proc.promoLabel) + '</span>' +
                '</div>' +
              '</a>' +
              '<div class="card-body d-flex flex-column p-3">' +
                '<h6 class="font-weight-bold mb-1"><a href="' + detailUrl + '" class="text-light">' + escapeHtml(proc.name) + '</a></h6>' +
                '<p class="small text-muted mb-3 flex-grow-1">' + escapeHtml(proc.description) + '</p>' +
                '<div class="d-flex justify-content-between align-items-center mb-2">' +
                  '<strong class="text-accent h5 mb-0">' + window.WhatsAppService.formatCurrency(proc.price) + '</strong>' +
                  '<small class="text-muted"><i class="far fa-clock mr-1"></i>' + proc.duration + 'm</small>' +
                '</div>' +
                '<div class="d-flex">' +
                  '<a href="' + detailUrl + '" class="btn btn-light border btn-sm rounded-pill flex-fill mr-1">Detalhes</a>' +
                  '<button type="button" class="btn ' + (isSelected ? 'btn-success' : 'btn-brand') + ' btn-sm rounded-pill flex-fill btn-pick-procedure" data-id="' + proc.id + '">' +
                    (isSelected ? '<i class="fas fa-check mr-1"></i>No Carrinho' : '<i class="fas fa-shopping-bag mr-1"></i>Carrinho') +
                  '</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>'
        );
      })
      .join('');

    observeRevealElements();
  }

  function renderProceduresCatalog() {
    const grid = document.getElementById('proceduresGrid');
    const list = window.SalonData.PROCEDURES.filter((p) => {
      return state.selectedCategory === 'todos' || p.category === state.selectedCategory;
    });

    grid.innerHTML = list
      .map((proc, index) => {
        const isSelected = state.selectedProcedureIds.includes(proc.id);
        const detailUrl = window.SalonCart.getProcedureUrl(proc.id);
        const delayClass = index % 3 === 1 ? 'reveal-delay-1' : index % 3 === 2 ? 'reveal-delay-2' : '';
        return (
          '<div class="col-md-6 col-lg-4 mb-4 reveal ' + delayClass + '">' +
            '<div class="card procedure-card h-100">' +
              '<a href="' + detailUrl + '" class="procedure-img-wrap d-block">' +
                '<img src="' + escapeHtml(proc.image) + '" alt="' + escapeHtml(proc.name) + '" class="procedure-img" loading="lazy">' +
                '<div class="procedure-img-overlay">' +
                  '<span class="procedure-category-badge">' + escapeHtml(proc.category) + '</span>' +
                  (proc.popular ? '<span class="badge badge-warning rounded-pill px-2 py-1 shadow-sm"><i class="fas fa-star mr-1"></i>Mais pedido</span>' : '') +
                '</div>' +
              '</a>' +
              '<div class="card-body d-flex flex-column p-4">' +
                '<h5 class="card-title font-weight-bold mb-2"><a href="' + detailUrl + '" class="text-light">' + escapeHtml(proc.name) + '</a></h5>' +
                '<p class="card-text text-muted small flex-grow-1">' + escapeHtml(proc.description) + '</p>' +
                '<div class="d-flex justify-content-between align-items-center pt-3 mt-2 border-top">' +
                  '<div>' +
                    '<div class="procedure-price">' + window.WhatsAppService.formatCurrency(proc.price) + '</div>' +
                    '<small class="text-muted"><i class="far fa-clock mr-1"></i>' + proc.duration + ' min</small>' +
                  '</div>' +
                  '<div class="d-flex align-items-center">' +
                    '<a href="' + detailUrl + '" class="btn btn-light border btn-sm rounded-pill px-2 mr-1" title="Abrir página exclusiva do procedimento">' +
                      '<i class="fas fa-external-link-alt mr-1"></i>Ver' +
                    '</a>' +
                    '<button type="button" class="btn ' + (isSelected ? 'btn-success' : 'btn-outline-light') + ' btn-sm rounded-pill px-3 btn-pick-procedure" data-id="' + proc.id + '">' +
                      (isSelected ? '<i class="fas fa-check mr-1"></i>No Carrinho' : '<i class="fas fa-shopping-bag mr-1"></i>Carrinho') +
                    '</button>' +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>'
        );
      })
      .join('');

    observeRevealElements();
  }

  function renderTeamAndSocialGallery() {
    const teamGrid = document.getElementById('teamGrid');
    const galleryGrid = document.getElementById('socialGalleryGrid');

    const staff = window.SalonData.PROFESSIONALS.filter((p) => p.id !== 'qualquer');
    teamGrid.innerHTML = staff
      .map(
        (prof, idx) =>
          '<div class="col-md-4 mb-3 reveal ' + (idx === 1 ? 'reveal-delay-1' : idx === 2 ? 'reveal-delay-2' : '') + '">' +
            '<div class="team-card p-3 d-flex align-items-center h-100">' +
              '<img src="' + escapeHtml(prof.avatar) + '" alt="' + escapeHtml(prof.name) + '" class="team-avatar mr-3" loading="lazy">' +
              '<div>' +
                '<h6 class="font-weight-bold mb-0">' + escapeHtml(prof.name.split(' (')[0]) + '</h6>' +
                '<small class="text-accent font-weight-semibold d-block">' + escapeHtml(prof.role) + '</small>' +
                '<button type="button" class="btn btn-link btn-sm p-0 mt-1 text-muted btn-pick-prof" data-prof-id="' + prof.id + '">' +
                  'Agendar com este barbeiro <i class="fas fa-arrow-right ml-1 small"></i>' +
                '</button>' +
              '</div>' +
            '</div>' +
          '</div>'
      )
      .join('');

    const filteredPosts = state.igPosts.filter((item) => {
      return state.selectedIgFilter === 'todos' || item.type === state.selectedIgFilter;
    });

    galleryGrid.innerHTML = filteredPosts
      .map((item, idx) => {
        const liked = state.likedGalleryIds.has(item.id);
        const count = (Number(item.likes) || 0) + (liked ? 1 : 0);
        const linkedProc = item.procedureId
          ? window.SalonData.PROCEDURES.find((p) => p.id === item.procedureId)
          : null;

        return (
          '<div class="col-md-6 col-lg-3 mb-4 reveal ' + (idx % 2 === 1 ? 'reveal-delay-1' : '') + '">' +
            '<article class="card ig-post-card h-100">' +
              '<div class="ig-post-header">' +
                '<div class="d-flex align-items-center">' +
                  '<span class="ig-avatar-ring mr-2"><span class="ig-avatar-inner">BC</span></span>' +
                  '<div class="lh-1">' +
                    '<div class="small font-weight-bold">' + escapeHtml(item.handle || '@barbeariablackcrown') + ' <i class="fas fa-check-circle text-primary small"></i></div>' +
                    '<small class="text-muted">' + escapeHtml(item.publishedAt || 'Recente') + '</small>' +
                  '</div>' +
                '</div>' +
                (state.isAdminUnlocked
                  ? '<button type="button" class="btn btn-sm btn-link text-danger p-0 btn-delete-ig-post" data-id="' + item.id + '" title="Remover post"><i class="far fa-trash-alt"></i></button>'
                  : '<a href="' + escapeHtml(item.postUrl || window.SalonData.SOCIAL_LINKS.instagram) + '" target="_blank" rel="noopener noreferrer" class="text-muted" aria-label="Abrir no Instagram"><i class="fab fa-instagram"></i></a>') +
              '</div>' +
              '<div class="ig-post-img-wrap">' +
                '<img src="' + escapeHtml(item.image) + '" alt="' + escapeHtml(item.tag) + '" class="ig-post-img" loading="lazy">' +
                '<span class="ig-glass-tag">' + escapeHtml(item.tag) + '</span>' +
              '</div>' +
              '<div class="card-body d-flex flex-column p-3">' +
                '<div class="d-flex align-items-center justify-content-between mb-2">' +
                  '<button type="button" class="btn btn-sm btn-light rounded-pill px-2 py-0 btn-like-gallery" data-id="' + item.id + '" aria-label="Curtir post">' +
                    '<i class="' + (liked ? 'fas text-danger heart-pop' : 'far') + ' fa-heart mr-1"></i><span>' + count + '</span>' +
                  '</button>' +
                  '<a href="' + escapeHtml(item.postUrl || window.SalonData.SOCIAL_LINKS.instagram) + '" target="_blank" rel="noopener noreferrer" class="small text-muted font-weight-semibold">Ver no Insta <i class="fas fa-external-link-alt ml-1 small"></i></a>' +
                '</div>' +
                '<p class="small text-light mb-2 flex-grow-1">' + escapeHtml(item.caption) + '</p>' +
                (item.hashtags ? '<div class="ig-hashtags mb-2">' + escapeHtml(item.hashtags) + '</div>' : '') +
                '<button type="button" class="btn btn-outline-light btn-sm btn-block rounded-pill mt-auto btn-book-from-post" data-proc-id="' + escapeHtml(item.procedureId || '') + '">' +
                  '<i class="far fa-calendar-check mr-1"></i>' + (linkedProc ? 'Agendar ' + escapeHtml(linkedProc.name.split(' ')[0]) : 'Aproveitar & Agendar') +
                '</button>' +
              '</div>' +
            '</article>' +
          '</div>'
        );
      })
      .join('');

    observeRevealElements();
  }

  function renderBookingFormOptions() {
    const profSelect = document.getElementById('professionalSelect');
    profSelect.innerHTML = window.SalonData.PROFESSIONALS.map(
      (p) => '<option value="' + p.id + '">' + escapeHtml(p.name) + '</option>'
    ).join('');

    const dateInput = document.getElementById('appointmentDate');
    const todayStr = window.SalonData.formatDateInput(new Date());
    dateInput.min = todayStr;
    if (!dateInput.value) {
      const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
      dateInput.value = window.SalonData.formatDateInput(tomorrow);
    }

    renderBookingProcedureCheckboxes();
    renderTimeSlots();
    updateBookingSummary();
  }

  function renderBookingProcedureCheckboxes() {
    const container = document.getElementById('bookingProceduresList');
    container.innerHTML = window.SalonData.PROCEDURES.map((proc) => {
      const checked = state.selectedProcedureIds.includes(proc.id);
      return (
        '<div class="col-md-6">' +
          '<label class="procedure-select-card ' + (checked ? 'selected' : '') + '">' +
            '<input type="checkbox" class="booking-proc-checkbox" value="' + proc.id + '"' + (checked ? ' checked' : '') + '>' +
            '<div class="d-flex justify-content-between align-items-start">' +
              '<div class="pr-2">' +
                '<div class="font-weight-semibold small">' + escapeHtml(proc.name) + '</div>' +
                '<small class="text-muted"><i class="far fa-clock mr-1"></i>' + proc.duration + ' min</small>' +
              '</div>' +
              '<div class="text-right">' +
                '<span class="font-weight-bold text-accent small d-block">' + window.WhatsAppService.formatCurrency(proc.price) + '</span>' +
                '<i class="' + (checked ? 'fas fa-check-circle text-success' : 'far fa-circle text-muted') + ' small"></i>' +
              '</div>' +
            '</div>' +
          '</label>' +
        '</div>'
      );
    }).join('');
  }

  function renderTimeSlots() {
    const container = document.getElementById('timeSlotsContainer');
    const selectedDate = document.getElementById('appointmentDate').value;
    const selectedProf = document.getElementById('professionalSelect').value;
    const now = new Date();
    const todayStr = window.SalonData.formatDateInput(now);

    const occupiedTimes = new Set(
      state.busySlots
        .filter((slot) => {
          if (slot.date !== selectedDate) return false;
          if (selectedProf !== 'qualquer' && slot.professionalId !== 'qualquer' && slot.professionalId !== selectedProf) {
            return false;
          }
          return true;
        })
        .map((slot) => slot.time)
    );

    if (occupiedTimes.has(state.selectedTime)) {
      state.selectedTime = '';
      document.getElementById('selectedTime').value = '';
    }

    container.innerHTML = window.SalonData.TIME_SLOTS.map((slot) => {
      const isOccupied = occupiedTimes.has(slot);
      let isPast = false;
      if (selectedDate === todayStr) {
        const slotDate = window.WhatsAppService.getAppointmentDateObj(selectedDate, slot);
        if (slotDate && slotDate.getTime() <= now.getTime()) {
          isPast = true;
        }
      }
      const disabled = isOccupied || isPast;
      const isActive = !disabled && state.selectedTime === slot;

      return (
        '<button type="button" class="time-slot-btn ' + (isActive ? 'active' : '') + '" data-time="' + slot + '"' +
          (disabled ? ' disabled title="' + (isOccupied ? 'Horário indisponível' : 'Horário já passou') + '"' : '') + '>' +
          slot +
        '</button>'
      );
    }).join('');
  }

  function updateBookingSummary() {
    const emptyEl = document.getElementById('summaryEmpty');
    const contentEl = document.getElementById('summaryContent');
    const itemsEl = document.getElementById('summaryItems');
    const durationEl = document.getElementById('summaryDuration');
    const profEl = document.getElementById('summaryProfessional');
    const dtEl = document.getElementById('summaryDateTime');
    const priceEl = document.getElementById('summaryTotalPrice');

    const { items, totalPrice, totalDuration } = window.WhatsAppService.resolveProcedureDetails(state.selectedProcedureIds);

    if (items.length === 0) {
      emptyEl.classList.remove('d-none');
      contentEl.classList.add('d-none');
      return;
    }

    emptyEl.classList.add('d-none');
    contentEl.classList.remove('d-none');

    itemsEl.innerHTML = items
      .map(
        (p) =>
          '<li class="d-flex justify-content-between align-items-center mb-2 small">' +
            '<span>' + escapeHtml(p.name) + '</span>' +
            '<strong class="ml-2">' + window.WhatsAppService.formatCurrency(p.price) + '</strong>' +
          '</li>'
      )
      .join('');

    durationEl.textContent = totalDuration + ' min';
    const profId = document.getElementById('professionalSelect').value;
    profEl.textContent = window.WhatsAppService.resolveProfessionalName(profId).split(' (')[0];

    const dateVal = document.getElementById('appointmentDate').value;
    dtEl.textContent = dateVal
      ? window.WhatsAppService.formatDateBR(dateVal) + (state.selectedTime ? ' às ' + state.selectedTime : ' (escolha o horário)')
      : 'Não definido';

    priceEl.textContent = window.WhatsAppService.formatCurrency(totalPrice);
  }

  /* ---------- Render Restrito (Executado APENAS quando isAdminUnlocked === true) ---------- */

  function renderAdminViews() {
    if (!state.isAdminUnlocked) return;
    renderClientsSection();
    renderWhatsApp24hPanel();
    renderAgenda();
  }

  function renderClientsSection() {
    if (!state.isAdminUnlocked) return;
    const search = document.getElementById('clientSearchInput').value.trim().toLowerCase();
    const tbody = document.getElementById('clientsTableBody');
    const emptyEl = document.getElementById('clientsEmptyState');

    document.getElementById('clientsCountBadge').textContent = String(state.clients.length);

    const filtered = state.clients.filter((c) => {
      if (!search) return true;
      const hay = (c.name + ' ' + c.whatsapp + ' ' + (c.email || '') + ' ' + (c.hairType || '') + ' ' + (c.notes || '')).toLowerCase();
      return hay.includes(search);
    });

    if (filtered.length === 0) {
      tbody.innerHTML = '';
      emptyEl.classList.remove('d-none');
    } else {
      emptyEl.classList.add('d-none');
      tbody.innerHTML = filtered
        .map((c) => {
          const clientAppointments = state.appointments.filter(
            (a) => a.clientId === c.id || window.WhatsAppService.sanitizePhoneBR(a.clientWhatsapp) === window.WhatsAppService.sanitizePhoneBR(c.whatsapp)
          );
          const waDirectUrl = window.WhatsAppService.buildWhatsAppUrl(
            c.whatsapp,
            'Olá, ' + c.name + '! Tudo bem? Aqui é do ' + state.waConfig.salonName + ' ✨'
          );

          return (
            '<tr>' +
              '<td>' +
                '<div class="d-flex align-items-center">' +
                  '<span class="client-avatar mr-3">' + escapeHtml(getInitials(c.name)) + '</span>' +
                  '<div>' +
                    '<div class="font-weight-bold">' + escapeHtml(c.name) +
                      (c.hasAccount ? ' <span class="badge badge-success badge-pill small ml-1" title="Cliente possui login próprio">Conta Ativa</span>' : '') +
                    '</div>' +
                    (c.birthDate ? '<small class="text-muted"><i class="fas fa-birthday-cake mr-1"></i>' + window.WhatsAppService.formatDateBR(c.birthDate) + '</small>' : '<small class="text-muted">Cliente cadastrado</small>') +
                  '</div>' +
                '</div>' +
              '</td>' +
              '<td>' +
                '<div class="small font-weight-semibold"><i class="fab fa-whatsapp text-whatsapp mr-1"></i>' + escapeHtml(c.whatsapp) + '</div>' +
                (c.email ? '<small class="text-muted">' + escapeHtml(c.email) + '</small>' : '<small class="text-muted">—</small>') +
              '</td>' +
              '<td>' +
                (c.hairType ? '<span class="badge badge-soft-accent mb-1">' + escapeHtml(c.hairType) + '</span>' : '') +
                (c.notes ? '<small class="text-muted d-block text-truncate" style="max-width:230px;" title="' + escapeHtml(c.notes) + '">' + escapeHtml(c.notes) + '</small>' : (!c.hairType ? '<small class="text-muted">Sem observações</small>' : '')) +
              '</td>' +
              '<td>' +
                '<span class="badge badge-light border px-2 py-1">' + clientAppointments.length + ' ' + (clientAppointments.length === 1 ? 'horário' : 'horários') + '</span>' +
              '</td>' +
              '<td class="text-right text-nowrap">' +
                '<button type="button" class="btn btn-brand btn-sm rounded-pill px-2 mr-1 btn-book-for-client" data-id="' + c.id + '" title="Agendar procedimento para este cliente">' +
                  '<i class="far fa-calendar-plus mr-1"></i>Agendar' +
                '</button>' +
                '<a href="' + waDirectUrl + '" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-whatsapp mr-1" title="Conversar no WhatsApp">' +
                  '<i class="fab fa-whatsapp"></i>' +
                '</a>' +
                '<button type="button" class="btn btn-sm btn-outline-secondary mr-1 btn-edit-client" data-id="' + c.id + '" title="Editar cliente">' +
                  '<i class="fas fa-pen"></i>' +
                '</button>' +
                '<button type="button" class="btn btn-sm btn-outline-danger btn-delete-client" data-id="' + c.id + '" title="Excluir cliente">' +
                  '<i class="far fa-trash-alt"></i>' +
                '</button>' +
              '</td>' +
            '</tr>'
          );
        })
        .join('');
    }

    renderRegisteredClientDropdown();
  }

  function renderRegisteredClientDropdown() {
    if (!state.isAdminUnlocked) return;
    const select = document.getElementById('registeredClientSelect');
    const currentValue = select.value;

    select.innerHTML =
      '<option value="">— Novo cliente (preencher manualmente abaixo) —</option>' +
      state.clients
        .map(
          (c) =>
            '<option value="' + c.id + '">' +
              escapeHtml(c.name) + ' • ' + escapeHtml(c.whatsapp) +
            '</option>'
        )
        .join('');

    if (currentValue && state.clients.some((c) => c.id === currentValue)) {
      select.value = currentValue;
    }
  }

  function renderWhatsApp24hPanel() {
    if (!state.isAdminUnlocked) return;
    const container = document.getElementById('whatsapp24hContainer');
    const inWindow = state.appointments
      .filter((ag) => window.WhatsAppService.isWithin24hWindow(ag))
      .sort((a, b) => {
        const da = window.WhatsAppService.getAppointmentDateObj(a.date, a.time);
        const db = window.WhatsAppService.getAppointmentDateObj(b.date, b.time);
        return (da ? da.getTime() : 0) - (db ? db.getTime() : 0);
      });

    const pendingToSend = inWindow.filter((ag) => !ag.reminder24hSent);

    const navBadge = document.getElementById('navBadge24h');
    const countPendingEl = document.getElementById('countPending24h');
    const btnAll = document.getElementById('btnDispatchAll24h');

    countPendingEl.textContent = String(pendingToSend.length);
    btnAll.disabled = pendingToSend.length === 0;

    if (pendingToSend.length > 0) {
      navBadge.textContent = String(pendingToSend.length);
      navBadge.classList.remove('d-none');
    } else {
      navBadge.classList.add('d-none');
    }

    if (inWindow.length === 0) {
      container.innerHTML =
        '<div class="col-12">' +
          '<div class="alert alert-light border text-center py-4 mb-0">' +
            '<i class="fab fa-whatsapp fa-2x text-whatsapp mb-2"></i>' +
            '<h6 class="mb-1">Nenhum agendamento nas próximas 24 horas</h6>' +
            '<p class="small text-muted mb-0">Assim que um procedimento entrar na janela de 24h antes do horário marcado, ele aparecerá automaticamente aqui.</p>' +
          '</div>' +
        '</div>';
    } else {
      container.innerHTML = inWindow
        .map((ag) => {
          const hours = window.WhatsAppService.getHoursUntil(ag);
          const countdown = window.WhatsAppService.formatCountdown(hours);
          const { names, totalPrice } = window.WhatsAppService.resolveProcedureDetails(ag.procedureIds);
          const sent = Boolean(ag.reminder24hSent);

          return (
            '<div class="col-md-6 col-lg-4 mb-3">' +
              '<div class="card wa-reminder-card h-100 ' + (sent ? 'sent' : '') + '">' +
                '<div class="card-body d-flex flex-column">' +
                  '<div class="d-flex justify-content-between align-items-center mb-2">' +
                    '<span class="badge ' + (sent ? 'badge-secondary' : 'badge-warning') + ' rounded-pill px-2 py-1">' +
                      '<i class="far fa-clock mr-1"></i>' + escapeHtml(countdown) +
                    '</span>' +
                    (sent
                      ? '<span class="small text-success font-weight-semibold"><i class="fas fa-check-double mr-1"></i>Enviado</span>'
                      : '<span class="small text-danger font-weight-semibold"><i class="fas fa-bell mr-1"></i>Pendente</span>') +
                  '</div>' +
                  '<h6 class="font-weight-bold mb-1">' + escapeHtml(ag.clientName) + '</h6>' +
                  '<div class="small text-muted mb-2">' +
                    '<div><i class="fab fa-whatsapp text-whatsapp mr-1"></i>' + escapeHtml(ag.clientWhatsapp) + '</div>' +
                    '<div><i class="far fa-calendar-alt mr-1"></i>' + window.WhatsAppService.formatDateBR(ag.date) + ' às ' + escapeHtml(ag.time) + '</div>' +
                    '<div class="text-truncate" title="' + escapeHtml(names) + '"><i class="fas fa-cut mr-1"></i>' + escapeHtml(names) + '</div>' +
                    '<div><i class="fas fa-tag mr-1"></i><strong>' + window.WhatsAppService.formatCurrency(totalPrice) + '</strong></div>' +
                  '</div>' +
                  '<div class="mt-auto pt-2 border-top d-flex justify-content-between align-items-center">' +
                    '<button type="button" class="btn ' + (sent ? 'btn-outline-success' : 'btn-whatsapp') + ' btn-sm rounded-pill btn-dispatch-wa" data-id="' + ag.id + '">' +
                      '<i class="fab fa-whatsapp mr-1"></i>' + (sent ? 'Reenviar 24h' : 'Disparar 24h') +
                    '</button>' +
                    (ag.status === 'pendente'
                      ? '<button type="button" class="btn btn-outline-primary btn-sm rounded-pill btn-confirm-ag" data-id="' + ag.id + '" title="Confirmar na agenda"><i class="fas fa-check mr-1"></i>Confirmar</button>'
                      : '<span class="badge status-badge status-confirmado">Confirmado</span>') +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</div>'
          );
        })
        .join('');
    }

    renderDispatchLog();
    notifyPending24hIfAllowed(pendingToSend);
  }

  function renderDispatchLog() {
    const countEl = document.getElementById('dispatchLogCount');
    const listEl = document.getElementById('dispatchLogList');
    countEl.textContent = String(state.dispatchLog.length);

    if (state.dispatchLog.length === 0) {
      listEl.innerHTML = '<li class="text-muted">Nenhum disparo registrado ainda.</li>';
      return;
    }

    listEl.innerHTML = state.dispatchLog
      .slice(0, 15)
      .map(
        (entry) =>
          '<li class="mb-1 pb-1 border-bottom">' +
            '<span class="text-muted mr-2">[' + escapeHtml(window.WhatsAppService.formatDateTimeBR(entry.sentAt)) + ']</span>' +
            '<strong>' + escapeHtml(entry.clientName) + '</strong> (' + escapeHtml(entry.phone) + ') — ' +
            '<span class="badge badge-light border">' + escapeHtml(entry.mode) + '</span>' +
          '</li>'
      )
      .join('');
  }

  function notifyPending24hIfAllowed(pendingList) {
    if (!state.isAdminUnlocked) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;

    pendingList.forEach((ag) => {
      if (!state.notifiedIds.has(ag.id)) {
        state.notifiedIds.add(ag.id);
        new Notification('Lembrete WhatsApp 24h — ' + state.waConfig.salonName, {
          body: ag.clientName + ' tem procedimento em ' + window.WhatsAppService.formatDateBR(ag.date) + ' às ' + ag.time + '.'
        });
      }
    });
  }

  function renderAgenda() {
    if (!state.isAdminUnlocked) return;
    const search = document.getElementById('agendaSearch').value.trim().toLowerCase();
    const statusFilter = document.getElementById('agendaStatusFilter').value;
    const dateFilter = document.getElementById('agendaDateFilter').value;

    const total = state.appointments.length;
    const pending = state.appointments.filter((a) => a.status === 'pendente').length;
    const confirmed = state.appointments.filter((a) => a.status === 'confirmado').length;
    const completed = state.appointments.filter((a) => a.status === 'concluido').length;

    document.getElementById('kpiTotal').textContent = String(total);
    document.getElementById('kpiPending').textContent = String(pending);
    document.getElementById('kpiConfirmed').textContent = String(confirmed);
    document.getElementById('kpiCompleted').textContent = String(completed);

    const filtered = state.appointments.filter((ag) => {
      if (statusFilter !== 'todos' && ag.status !== statusFilter) return false;
      if (dateFilter && ag.date !== dateFilter) return false;
      if (search) {
        const { names } = window.WhatsAppService.resolveProcedureDetails(ag.procedureIds);
        const haystack = (ag.clientName + ' ' + ag.clientWhatsapp + ' ' + names).toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    const tbody = document.getElementById('agendaTableBody');
    const emptyState = document.getElementById('agendaEmptyState');

    if (filtered.length === 0) {
      tbody.innerHTML = '';
      emptyState.classList.remove('d-none');
      return;
    }

    emptyState.classList.add('d-none');

    const statusLabels = {
      pendente: 'Pendente',
      confirmado: 'Confirmado',
      concluido: 'Concluído',
      cancelado: 'Cancelado'
    };

    tbody.innerHTML = filtered
      .map((ag) => {
        const { names, totalPrice, totalDuration } = window.WhatsAppService.resolveProcedureDetails(ag.procedureIds);
        const profName = window.WhatsAppService.resolveProfessionalName(ag.professionalId).split(' (')[0];
        const in24h = window.WhatsAppService.isWithin24hWindow(ag);

        let reminderBadge = '';
        if (ag.reminder24hSent) {
          reminderBadge =
            '<div class="small text-success mt-1"><i class="fab fa-whatsapp mr-1"></i>Enviado ' +
            escapeHtml(window.WhatsAppService.formatDateTimeBR(ag.reminder24hSentAt)) +
            '</div>';
        } else if (in24h) {
          reminderBadge =
            '<div class="small text-danger font-weight-semibold mt-1"><i class="fas fa-exclamation-circle mr-1"></i>Janela 24h aberta!</div>';
        } else if (ag.status === 'pendente' || ag.status === 'confirmado') {
          reminderBadge = '<div class="small text-muted mt-1"><i class="far fa-clock mr-1"></i>Lembrete 24h programado</div>';
        }

        return (
          '<tr>' +
            '<td class="text-nowrap">' +
              '<div class="font-weight-bold">' + window.WhatsAppService.formatDateBR(ag.date) + '</div>' +
              '<small class="text-muted"><i class="far fa-clock mr-1"></i>' + escapeHtml(ag.time) + ' (' + totalDuration + 'm)</small>' +
            '</td>' +
            '<td>' +
              '<div class="font-weight-semibold">' + escapeHtml(ag.clientName) + '</div>' +
              '<small class="text-muted"><i class="fab fa-whatsapp text-whatsapp mr-1"></i>' + escapeHtml(ag.clientWhatsapp) + '</small>' +
            '</td>' +
            '<td>' +
              '<div class="small font-weight-medium">' + escapeHtml(names) + '</div>' +
              (ag.notes ? '<small class="text-muted d-block text-truncate" style="max-width:220px;" title="' + escapeHtml(ag.notes) + '"><i class="far fa-sticky-note mr-1"></i>' + escapeHtml(ag.notes) + '</small>' : '') +
            '</td>' +
            '<td class="small">' + escapeHtml(profName) + '</td>' +
            '<td class="font-weight-bold text-nowrap text-accent">' + window.WhatsAppService.formatCurrency(totalPrice) + '</td>' +
            '<td>' +
              '<span class="status-badge status-' + ag.status + '">' + escapeHtml(statusLabels[ag.status] || ag.status) + '</span>' +
              reminderBadge +
            '</td>' +
            '<td class="text-right text-nowrap">' +
              (ag.status === 'pendente'
                ? '<button type="button" class="btn btn-sm btn-outline-success mr-1 btn-confirm-ag" data-id="' + ag.id + '" title="Confirmar na agenda"><i class="fas fa-check"></i></button>'
                : '') +
              (ag.status === 'confirmado'
                ? '<button type="button" class="btn btn-sm btn-outline-info mr-1 btn-complete-ag" data-id="' + ag.id + '" title="Marcar como concluído"><i class="fas fa-flag-checkered"></i></button>'
                : '') +
              (ag.status !== 'cancelado'
                ? '<button type="button" class="btn btn-sm btn-whatsapp mr-1 btn-dispatch-wa" data-id="' + ag.id + '" title="Enviar confirmação no WhatsApp"><i class="fab fa-whatsapp"></i></button>'
                : '') +
              '<button type="button" class="btn btn-sm btn-outline-secondary mr-1 btn-detail-ag" data-id="' + ag.id + '" title="Ver detalhes"><i class="far fa-eye"></i></button>' +
              '<button type="button" class="btn btn-sm btn-outline-danger btn-delete-ag" data-id="' + ag.id + '" title="Remover agendamento"><i class="far fa-trash-alt"></i></button>' +
            '</td>' +
          '</tr>'
        );
      })
      .join('');
  }

  /* ---------- Ações Administrativas (Clientes, Agenda e WhatsApp) ---------- */

  function openClientModal(client) {
    if (!state.isAdminUnlocked) return;
    const form = document.getElementById('clientForm');
    form.reset();
    form.classList.remove('was-validated');

    if (client) {
      document.getElementById('clientModalLabel').innerHTML = '<i class="fas fa-user-edit text-accent mr-2"></i>Editar Cliente';
      document.getElementById('modalClientId').value = client.id;
      document.getElementById('modalClientName').value = client.name || '';
      document.getElementById('modalClientWhatsapp').value = client.whatsapp || '';
      document.getElementById('modalClientEmail').value = client.email || '';
      document.getElementById('modalClientBirth').value = client.birthDate || '';
      document.getElementById('modalClientHairType').value = client.hairType || '';
      document.getElementById('modalClientNotes').value = client.notes || '';
    } else {
      document.getElementById('clientModalLabel').innerHTML = '<i class="fas fa-user-plus text-accent mr-2"></i>Cadastrar Cliente';
      document.getElementById('modalClientId').value = '';
    }

    window.jQuery('#clientModal').modal('show');
  }

  async function handleSaveClient(e) {
    e.preventDefault();
    if (!state.isAdminUnlocked) return;
    const form = e.target;
    form.classList.add('was-validated');
    if (!form.checkValidity()) return;

    const existingId = document.getElementById('modalClientId').value;
    const prev = existingId ? state.clients.find((c) => c.id === existingId) : null;

    const clientData = {
      id: existingId || 'cli-' + Date.now(),
      name: document.getElementById('modalClientName').value.trim(),
      whatsapp: document.getElementById('modalClientWhatsapp').value.trim(),
      email: document.getElementById('modalClientEmail').value.trim(),
      birthDate: document.getElementById('modalClientBirth').value,
      hairType: document.getElementById('modalClientHairType').value,
      notes: document.getElementById('modalClientNotes').value.trim(),
      createdAt: prev ? prev.createdAt : new Date().toISOString()
    };

    await window.SalonDB.saveClient(clientData);
    await loadAdminDataFromVault();
    renderAdminViews();

    window.jQuery('#clientModal').modal('hide');
    showToast(
      existingId ? 'Cliente Atualizado' : 'Cliente Cadastrado!',
      clientData.name + ' salvo(a) com criptografia no cofre.',
      'success'
    );
  }

  async function handleDeleteClient(id) {
    if (!state.isAdminUnlocked) return;
    const client = state.clients.find((c) => c.id === id);
    if (!client) return;
    if (!window.confirm('Excluir o cliente "' + client.name + '" da base criptografada?')) return;

    await window.SalonDB.deleteClient(id);
    await loadAdminDataFromVault();
    renderAdminViews();
    showToast('Cliente Removido', client.name + ' foi removido(a) da base.', 'warning');
  }

  function selectClientForBooking(clientId) {
    if (!state.isAdminUnlocked) return;
    const client = state.clients.find((c) => c.id === clientId);
    if (!client) return;

    document.getElementById('registeredClientSelect').value = client.id;
    document.getElementById('clientName').value = client.name;
    document.getElementById('clientWhatsapp').value = client.whatsapp;
    if (client.notes && !document.getElementById('appointmentNotes').value) {
      document.getElementById('appointmentNotes').value = client.notes;
    }

    document.getElementById('agendar').scrollIntoView({ behavior: 'smooth' });
    showToast('Cliente Selecionado', 'Dados de ' + client.name + ' preenchidos no formulário.', 'success');
  }

  async function updateAppointmentStatus(id, newStatus) {
    if (!state.isAdminUnlocked) return;
    const ag = state.appointments.find((item) => item.id === id);
    if (!ag) return;

    ag.status = newStatus;
    if (newStatus === 'confirmado') {
      ag.confirmedAt = new Date().toISOString();
    }
    await window.SalonDB.saveAppointment(ag);
    await loadAdminDataFromVault();
    renderAdminViews();
    renderTeamAndSocialGallery();
    renderTimeSlots();

    const labels = {
      confirmado: 'Agendamento confirmado na agenda!',
      concluido: 'Procedimento marcado como concluído.',
      cancelado: 'Agendamento cancelado.'
    };
    showToast('Agenda Atualizada', labels[newStatus] || 'Status alterado.', newStatus === 'cancelado' ? 'warning' : 'success');
  }

  async function deleteAppointment(id) {
    if (!state.isAdminUnlocked) return;
    const ag = state.appointments.find((item) => item.id === id);
    if (!ag) return;
    if (!window.confirm('Deseja realmente excluir o agendamento de ' + ag.clientName + '?')) return;

    await window.SalonDB.deleteAppointment(id);
    await loadAdminDataFromVault();
    renderAdminViews();
    renderTeamAndSocialGallery();
    renderTimeSlots();
    showToast('Agendamento Removido', 'O registro foi excluído da agenda.', 'warning');
  }

  async function handleDispatchWhatsApp(id) {
    if (!state.isAdminUnlocked) return;
    const ag = state.appointments.find((item) => item.id === id);
    if (!ag) return;

    const result = await window.WhatsAppService.dispatchReminder(ag, state.waConfig);
    ag.reminder24hSent = true;
    ag.reminder24hSentAt = result.timestamp;
    await window.SalonDB.saveAppointment(ag);

    await window.SalonDB.addDispatchLog({
      id: 'log-' + Date.now() + '-' + Math.floor(Math.random() * 999),
      appointmentId: ag.id,
      clientName: ag.clientName,
      phone: ag.clientWhatsapp,
      mode: result.mode,
      sentAt: result.timestamp
    });

    await loadAdminDataFromVault();
    renderAdminViews();

    if (result.mode === 'webhook') {
      showToast('WhatsApp Disparado (Webhook)', 'Lembrete enviado automaticamente para ' + ag.clientName + '.', 'success');
    } else if (result.mode === 'wa.me-fallback') {
      showToast('Aberto via WhatsApp Web', 'Webhook indisponível (' + result.error + '). Mensagem aberta no WhatsApp.', 'warning');
    } else {
      showToast('WhatsApp Aberto', 'Mensagem de confirmação 24h pronta para ' + ag.clientName + '.', 'success');
    }
  }

  function openDetailModal(id) {
    if (!state.isAdminUnlocked) return;
    const ag = state.appointments.find((item) => item.id === id);
    if (!ag) return;

    const { items, totalPrice, totalDuration } = window.WhatsAppService.resolveProcedureDetails(ag.procedureIds);
    const profName = window.WhatsAppService.resolveProfessionalName(ag.professionalId);
    const previewMsg = window.WhatsAppService.buildMessage(ag, state.waConfig);

    const bodyEl = document.getElementById('appointmentDetailBody');
    const footerEl = document.getElementById('appointmentDetailFooter');

    bodyEl.innerHTML =
      '<div class="mb-3">' +
        '<div class="d-flex justify-content-between align-items-center">' +
          '<h5 class="mb-0 font-weight-bold">' + escapeHtml(ag.clientName) + '</h5>' +
          '<span class="status-badge status-' + ag.status + '">' + escapeHtml(ag.status.toUpperCase()) + '</span>' +
        '</div>' +
        '<small class="text-muted"><i class="fab fa-whatsapp text-whatsapp mr-1"></i>' + escapeHtml(ag.clientWhatsapp) + '</small>' +
      '</div>' +
      '<ul class="list-group list-group-flush mb-3 small">' +
        '<li class="list-group-item px-0 d-flex justify-content-between"><span>Data e Horário</span><strong>' + window.WhatsAppService.formatDateBR(ag.date) + ' às ' + escapeHtml(ag.time) + '</strong></li>' +
        '<li class="list-group-item px-0 d-flex justify-content-between"><span>Profissional</span><strong>' + escapeHtml(profName) + '</strong></li>' +
        '<li class="list-group-item px-0 d-flex justify-content-between"><span>Duração Estimada</span><strong>' + totalDuration + ' min</strong></li>' +
        '<li class="list-group-item px-0 d-flex justify-content-between"><span>Valor Total</span><strong class="text-accent">' + window.WhatsAppService.formatCurrency(totalPrice) + '</strong></li>' +
        '<li class="list-group-item px-0"><span>Procedimentos:</span><div class="mt-1">' +
          items.map((p) => '<span class="badge badge-light border mr-1 mb-1">' + escapeHtml(p.name) + ' (' + window.WhatsAppService.formatCurrency(p.price) + ')</span>').join('') +
        '</div></li>' +
        (ag.notes ? '<li class="list-group-item px-0"><span>Observações:</span><p class="mb-0 text-muted mt-1">' + escapeHtml(ag.notes) + '</p></li>' : '') +
      '</ul>' +
      '<div class="p-3 bg-light rounded">' +
        '<small class="font-weight-bold text-uppercase text-muted d-block mb-1">Mensagem WhatsApp (24h)</small>' +
        '<pre class="wa-preview-box small mb-0">' + escapeHtml(previewMsg) + '</pre>' +
      '</div>';

    footerEl.innerHTML =
      '<div>' +
        (ag.status !== 'cancelado' && ag.status !== 'concluido'
          ? '<button type="button" class="btn btn-outline-danger btn-sm" id="modalCancelBtn" data-id="' + ag.id + '">Cancelar Agendamento</button>'
          : '') +
      '</div>' +
      '<div>' +
        (ag.status === 'pendente'
          ? '<button type="button" class="btn btn-success btn-sm mr-1" id="modalConfirmBtn" data-id="' + ag.id + '"><i class="fas fa-check mr-1"></i>Confirmar</button>'
          : '') +
        '<button type="button" class="btn btn-whatsapp btn-sm" id="modalWaBtn" data-id="' + ag.id + '"><i class="fab fa-whatsapp mr-1"></i>Enviar WhatsApp</button>' +
      '</div>';

    window.jQuery('#appointmentDetailModal').modal('show');
  }

  /* ---------- Configuração Modal WhatsApp ---------- */

  function syncWaConfigModal() {
    document.getElementById('salonNameInput').value = state.waConfig.salonName || '';
    document.getElementById('waTemplateInput').value = state.waConfig.template || '';
    document.getElementById('waWebhookInput').value = state.waConfig.webhookUrl || '';
    updateWaTemplatePreview();
  }

  function updateWaTemplatePreview() {
    const sampleAppointment = state.appointments[0] || window.SalonData.createDemoAppointments()[0];
    const tempConfig = {
      salonName: document.getElementById('salonNameInput').value || 'Barbearia Black Crown',
      template: document.getElementById('waTemplateInput').value
    };
    document.getElementById('waTemplatePreview').textContent = window.WhatsAppService.buildMessage(sampleAppointment, tempConfig);
  }

  /* ---------- Listeners ---------- */

  function bindEvents() {
    // Sombra na navbar ao rolar
    window.addEventListener('scroll', function () {
      const nav = document.getElementById('mainNavbar');
      if (window.scrollY > 20) nav.classList.add('scrolled');
      else nav.classList.remove('scrolled');
    });

    // Reset do timer de inatividade em qualquer interação enquanto logado
    ['click', 'keydown', 'touchstart'].forEach((evt) => {
      document.addEventListener(evt, function () {
        if (state.isAdminUnlocked) resetAutoLockTimer();
      });
    });

    // Botões "Agendar" da navbar e do Hero (exigem cadastro/login)
    ['btnNavGoBooking', 'btnHeroGoBooking'].forEach((btnId) => {
      const el = document.getElementById(btnId);
      if (el) el.addEventListener('click', requestBookingAccess);
    });

    // Botão Unificado "Entrar / Cadastrar" na navbar
    document.getElementById('btnUnifiedAuth').addEventListener('click', async function () {
      if (state.isAdminUnlocked) {
        document.getElementById('adminProtectedArea').scrollIntoView({ behavior: 'smooth' });
        return;
      }
      if (window.SalonDB.getActiveClient()) {
        document.getElementById('clientPortalArea').scrollIntoView({ behavior: 'smooth' });
        return;
      }
      await openUnifiedAuthModal(false);
    });

    // Link discreto para primeiro setup da conta do Proprietário
    document.getElementById('btnOpenOwnerFirstSetup').addEventListener('click', function () {
      window.jQuery('#clientAuthModal').modal('hide');
      setTimeout(function () {
        openAuthModal();
      }, 250);
    });

    // Máscaras de telefone no cadastro/perfil do cliente
    document.getElementById('clientRegWhatsapp').addEventListener('input', function (e) {
      e.target.value = maskPhoneBR(e.target.value);
    });
    document.getElementById('profileWhatsapp').addEventListener('input', function (e) {
      e.target.value = maskPhoneBR(e.target.value);
    });

    // Login Unificado (Cliente ou Proprietário/Admin — roteamento automático por perfil)
    document.getElementById('clientLoginForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const errEl = document.getElementById('clientLoginError');

      if (Date.now() < state.lockoutUntil) {
        const secs = Math.ceil((state.lockoutUntil - Date.now()) / 1000);
        errEl.textContent = 'Muitas tentativas incorretas. Aguarde ' + secs + 's para tentar novamente.';
        errEl.classList.remove('d-none');
        return;
      }

      const idVal = document.getElementById('clientLoginId').value.trim();
      const pass = document.getElementById('clientLoginPassword').value;

      const res = await window.SalonDB.unifiedLogin(idVal, pass);
      if (!res.ok) {
        state.failedAttempts++;
        if (state.failedAttempts >= MAX_FAILED_ATTEMPTS) {
          state.lockoutUntil = Date.now() + LOCKOUT_MS;
          state.failedAttempts = 0;
          errEl.textContent = 'Acesso bloqueado por 30s após 5 tentativas incorretas.';
        } else {
          errEl.textContent = 'E-mail/WhatsApp ou senha incorretos (' + state.failedAttempts + '/' + MAX_FAILED_ATTEMPTS + ').';
        }
        errEl.classList.remove('d-none');
        return;
      }

      state.failedAttempts = 0;
      errEl.classList.add('d-none');
      window.jQuery('#clientAuthModal').modal('hide');

      if (res.role === 'admin') {
        showToast('Acesso Proprietário', 'Painel administrativo desbloqueado com sucesso.', 'success');
        await unlockAdminSession(res.ingested || 0);
      } else {
        showToast('Bem-vindo(a)!', 'Olá, ' + res.user.name + '! Seu painel está aberto.', 'success');
        await enterClientSession(res.user);
      }
    });

    // Cadastro de Conta de Cliente
    document.getElementById('clientRegisterForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const name = document.getElementById('clientRegName').value.trim();
      const whatsapp = document.getElementById('clientRegWhatsapp').value.trim();
      const email = document.getElementById('clientRegEmail').value.trim();
      const hairType = document.getElementById('clientRegHairType').value;
      const pass = document.getElementById('clientRegPassword').value;
      const confirmPass = document.getElementById('clientRegPasswordConfirm').value;
      const errEl = document.getElementById('clientRegisterError');

      if (name.length < 3) {
        errEl.textContent = 'Informe seu nome completo.';
        errEl.classList.remove('d-none');
        return;
      }
      if (!/\(\d{2}\)\s?\d{4,5}-\d{4}/.test(whatsapp)) {
        errEl.textContent = 'Informe um WhatsApp válido com DDD.';
        errEl.classList.remove('d-none');
        return;
      }
      if (pass.length < 6) {
        errEl.textContent = 'A senha deve ter pelo menos 6 caracteres.';
        errEl.classList.remove('d-none');
        return;
      }
      if (pass !== confirmPass) {
        errEl.textContent = 'As senhas não coincidem.';
        errEl.classList.remove('d-none');
        return;
      }

      const res = await window.SalonDB.registerClientAccount(
        { name, whatsapp, email, hairType, notes: '' },
        pass
      );
      if (!res.ok) {
        errEl.textContent = 'Já existe uma conta cadastrada com este WhatsApp ou e-mail.';
        errEl.classList.remove('d-none');
        return;
      }

      errEl.classList.add('d-none');
      window.jQuery('#clientAuthModal').modal('hide');
      showToast('Conta Criada!', 'Bem-vindo(a), ' + res.user.name + '! Você já pode agendar e acompanhar seus horários.', 'success');
      await enterClientSession(res.user);
    });

    // Ações do Painel do Cliente
    document.getElementById('btnClientLogout').addEventListener('click', function () {
      logoutClientSession(true);
    });

    ['btnClientNewBooking', 'btnClientEmptyBook'].forEach((btnId) => {
      document.getElementById(btnId).addEventListener('click', function () {
        prefillBookingForLoggedClient();
        document.getElementById('agendar').scrollIntoView({ behavior: 'smooth' });
      });
    });

    document.getElementById('btnClientEditProfile').addEventListener('click', function () {
      const user = window.SalonDB.getActiveClient();
      if (!user) return;
      document.getElementById('profileName').value = user.name || '';
      document.getElementById('profileWhatsapp').value = user.whatsapp || '';
      document.getElementById('profileEmail').value = user.email || '';
      document.getElementById('profileHairType').value = user.hairType || '';
      document.getElementById('profileNotes').value = user.notes || '';
      window.jQuery('#clientProfileModal').modal('show');
    });

    document.getElementById('clientProfileForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const updated = await window.SalonDB.updateActiveClientProfile({
        name: document.getElementById('profileName').value,
        whatsapp: document.getElementById('profileWhatsapp').value,
        email: document.getElementById('profileEmail').value,
        hairType: document.getElementById('profileHairType').value,
        notes: document.getElementById('profileNotes').value
      });
      window.jQuery('#clientProfileModal').modal('hide');
      await enterClientSession(updated);
      showToast('Perfil Atualizado', 'Suas informações foram salvas com criptografia.', 'success');
    });

    // Botão Bloquear / Sair e Alterar Senha
    document.getElementById('btnLockAdminPanel').addEventListener('click', function () {
      lockAdminSession('Cofre bloqueado com segurança. Nenhum dado está visível na página.');
    });

    document.getElementById('btnOpenChangePassword').addEventListener('click', function () {
      if (state.isAdminUnlocked) openAuthModal('change');
    });

    // Formulário 1: Primeiro Setup da Conta do Proprietário / Admin
    document.getElementById('authSetupForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const adminEmail = document.getElementById('setupAdminEmail').value.trim().toLowerCase();
      const pass = document.getElementById('setupPassword').value;
      const confirmPass = document.getElementById('setupPasswordConfirm').value;
      const includeDemo = document.getElementById('setupIncludeDemoCheck').checked;
      const errEl = document.getElementById('setupAuthError');

      if (!adminEmail || !adminEmail.includes('@')) {
        errEl.textContent = 'Informe um e-mail válido para a conta do Proprietário.';
        errEl.classList.remove('d-none');
        return;
      }
      if (pass.length < 6) {
        errEl.textContent = 'A senha deve ter pelo menos 6 caracteres.';
        errEl.classList.remove('d-none');
        return;
      }
      if (pass !== confirmPass) {
        errEl.textContent = 'As senhas não coincidem.';
        errEl.classList.remove('d-none');
        return;
      }

      errEl.classList.add('d-none');
      await window.SalonDB.setupVault(adminEmail, pass, includeDemo);
      window.jQuery('#adminAuthModal').modal('hide');
      showToast('Conta Admin Criada!', 'Próximos acessos: use ' + adminEmail + ' em "Entrar / Cadastrar".', 'success');
      await unlockAdminSession(0);
    });

    // Formulário 2: Desbloquear Cofre
    document.getElementById('authUnlockForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const errEl = document.getElementById('unlockAuthError');

      if (Date.now() < state.lockoutUntil) {
        const secs = Math.ceil((state.lockoutUntil - Date.now()) / 1000);
        errEl.textContent = 'Muitas tentativas incorretas. Aguarde ' + secs + 's para tentar novamente.';
        errEl.classList.remove('d-none');
        return;
      }

      const pass = document.getElementById('unlockPassword').value;
      const res = await window.SalonDB.unlockVault(pass);

      if (!res.ok) {
        state.failedAttempts++;
        if (state.failedAttempts >= MAX_FAILED_ATTEMPTS) {
          state.lockoutUntil = Date.now() + LOCKOUT_MS;
          state.failedAttempts = 0;
          errEl.textContent = 'Bloqueado por 30 segundos após 5 tentativas incorretas.';
        } else {
          errEl.textContent = 'Senha incorreta (' + state.failedAttempts + '/' + MAX_FAILED_ATTEMPTS + ').';
        }
        errEl.classList.remove('d-none');
        return;
      }

      state.failedAttempts = 0;
      errEl.classList.add('d-none');
      window.jQuery('#adminAuthModal').modal('hide');
      await unlockAdminSession(res.ingested || 0);
    });

    // Formulário 3: Alterar Senha Mestra
    document.getElementById('authChangeForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const currentPass = document.getElementById('changeCurrentPassword').value;
      const newPass = document.getElementById('changeNewPassword').value;
      const confirmPass = document.getElementById('changeConfirmPassword').value;
      const errEl = document.getElementById('changeAuthError');

      if (newPass.length < 6) {
        errEl.textContent = 'A nova senha deve ter pelo menos 6 caracteres.';
        errEl.classList.remove('d-none');
        return;
      }
      if (newPass !== confirmPass) {
        errEl.textContent = 'A confirmação da nova senha não confere.';
        errEl.classList.remove('d-none');
        return;
      }

      const res = await window.SalonDB.changePassword(currentPass, newPass);
      if (!res.ok) {
        errEl.textContent = 'Senha atual incorreta.';
        errEl.classList.remove('d-none');
        return;
      }

      errEl.classList.add('d-none');
      window.jQuery('#adminAuthModal').modal('hide');
      showToast('Senha Atualizada!', 'Todos os registros foram recriptografados com a nova senha.', 'success');
    });

    // Abrir modal de novo cliente (somente admin)
    ['btnOpenNewClientModal', 'btnEmptyNewClient', 'btnQuickAddClientFromForm'].forEach((btnId) => {
      const el = document.getElementById(btnId);
      if (el) el.addEventListener('click', () => openClientModal(null));
    });

    // Máscaras de telefone
    document.getElementById('clientWhatsapp').addEventListener('input', function (e) {
      e.target.value = maskPhoneBR(e.target.value);
    });
    document.getElementById('modalClientWhatsapp').addEventListener('input', function (e) {
      e.target.value = maskPhoneBR(e.target.value);
    });

    // Salvar cliente (modal)
    document.getElementById('clientForm').addEventListener('submit', handleSaveClient);

    // Busca na tabela de clientes
    document.getElementById('clientSearchInput').addEventListener('input', renderClientsSection);

    // Selecionar cliente cadastrado no formulário (somente admin)
    document.getElementById('registeredClientSelect').addEventListener('change', function (e) {
      if (!state.isAdminUnlocked) return;
      const clientId = e.target.value;
      if (!clientId) return;
      const client = state.clients.find((c) => c.id === clientId);
      if (client) {
        document.getElementById('clientName').value = client.name;
        document.getElementById('clientWhatsapp').value = client.whatsapp;
        if (client.notes && !document.getElementById('appointmentNotes').value) {
          document.getElementById('appointmentNotes').value = client.notes;
        }
      }
    });

    // Exportar Backup CRIPTOGRAFADO
    document.getElementById('btnExportDB').addEventListener('click', async function () {
      if (!state.isAdminUnlocked) return;
      const encryptedData = await window.SalonDB.exportEncryptedBackup();
      const blob = new Blob([JSON.stringify(encryptedData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'black-crown-backup-criptografado-' + window.SalonData.formatDateInput(new Date()) + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Backup Criptografado', 'Arquivo protegido por senha baixado com sucesso.', 'success');
    });

    // Importar Backup CRIPTOGRAFADO
    document.getElementById('importDbInput').addEventListener('change', async function (e) {
      if (!state.isAdminUnlocked) return;
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        await window.SalonDB.importEncryptedBackup(json);
        await loadAdminDataFromVault();
        renderAdminViews();
        renderTimeSlots();
        showToast('Backup Restaurado!', 'Dados descriptografados e importados com sucesso.', 'success');
      } catch (err) {
        showToast('Erro ao Importar', 'Arquivo inválido ou criptografado com outra senha mestra.', 'danger');
      } finally {
        e.target.value = '';
      }
    });

    // Filtro de categorias de procedimentos
    document.getElementById('categoryFilters').addEventListener('click', function (e) {
      const btn = e.target.closest('.btn-filter');
      if (!btn) return;
      document.querySelectorAll('#categoryFilters .btn-filter').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.selectedCategory = btn.getAttribute('data-category');
      renderProceduresCatalog();
    });

    // Filtro dos Últimos Posts do Instagram
    document.getElementById('igCategoryFilters').addEventListener('click', function (e) {
      const btn = e.target.closest('.btn-filter');
      if (!btn) return;
      document.querySelectorAll('#igCategoryFilters .btn-filter').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.selectedIgFilter = btn.getAttribute('data-ig-filter');
      renderTeamAndSocialGallery();
    });

    // Publicar novo Post/Promoção no Feed do Instagram (somente Proprietário/Admin)
    document.getElementById('btnOpenNewIgPostModal').addEventListener('click', function () {
      if (!state.isAdminUnlocked) return;
      const procSelect = document.getElementById('igPostProcedure');
      procSelect.innerHTML =
        '<option value="">Nenhum (opcional)</option>' +
        window.SalonData.PROCEDURES.map(
          (p) => '<option value="' + p.id + '">' + escapeHtml(p.name) + '</option>'
        ).join('');
      document.getElementById('igPostForm').reset();
      window.jQuery('#igPostModal').modal('show');
    });

    document.getElementById('igPostForm').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!state.isAdminUnlocked) return;
      const tag = document.getElementById('igPostTag').value.trim();
      const caption = document.getElementById('igPostCaption').value.trim();
      if (!tag || !caption) return;

      const newPost = {
        id: 'ig-' + Date.now(),
        type: document.getElementById('igPostType').value,
        tag: tag,
        caption: caption,
        hashtags: document.getElementById('igPostHashtags').value.trim() || '#BarbeariaBlackCrown',
        image:
          document.getElementById('igPostImage').value.trim() ||
          'https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=800&q=80',
        postUrl:
          document.getElementById('igPostUrl').value.trim() ||
          window.SalonData.SOCIAL_LINKS.instagram,
        procedureId: document.getElementById('igPostProcedure').value || '',
        publishedAt: 'Agora mesmo',
        likes: 1,
        handle: '@barbeariablackcrown'
      };

      state.igPosts.unshift(newPost);
      saveIgPosts(state.igPosts);
      window.jQuery('#igPostModal').modal('hide');
      renderTeamAndSocialGallery();
      showToast('Post Publicado!', 'A novidade/promoção já está visível para todos os clientes no site.', 'success');
    });

    // Botão "+ Carrinho" nos cards de Promoções e do Catálogo
    document.addEventListener('click', function (e) {
      const btn = e.target.closest('.btn-pick-procedure');
      if (!btn) return;
      const id = btn.getAttribute('data-id');
      const wasInCart = window.SalonCart.hasItem(id);
      window.SalonCart.toggleItem(id);
      document.getElementById('proceduresError').classList.add('d-none');

      const proc = window.SalonData.PROCEDURES.find((p) => p.id === id);
      if (proc) {
        showToast(
          wasInCart ? 'Removido do Carrinho' : 'Adicionado ao Carrinho',
          wasInCart ? proc.name + ' foi removido do carrinho.' : proc.name + ' adicionado ao carrinho!',
          wasInCart ? 'warning' : 'success'
        );
      }
    });

    // Checkboxes de procedimentos no formulário (sincronizados com o Carrinho)
    document.getElementById('bookingProceduresList').addEventListener('change', function (e) {
      if (!e.target.classList.contains('booking-proc-checkbox')) return;
      const id = e.target.value;
      if (e.target.checked) window.SalonCart.addItem(id);
      else window.SalonCart.removeItem(id);
      document.getElementById('proceduresError').classList.add('d-none');
    });

    // Mudança de profissional ou data atualiza horários
    document.getElementById('professionalSelect').addEventListener('change', function () {
      renderTimeSlots();
      updateBookingSummary();
    });

    document.getElementById('appointmentDate').addEventListener('change', function () {
      renderTimeSlots();
      updateBookingSummary();
    });

    // Escolha de horário
    document.getElementById('timeSlotsContainer').addEventListener('click', function (e) {
      const btn = e.target.closest('.time-slot-btn');
      if (!btn || btn.disabled) return;
      state.selectedTime = btn.getAttribute('data-time');
      document.getElementById('selectedTime').value = state.selectedTime;
      document.getElementById('timeSlotError').classList.add('d-none');
      renderTimeSlots();
      updateBookingSummary();
    });

    // Submissão do formulário de agendamento (funciona tanto público quanto admin!)
    document.getElementById('bookingForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const form = e.target;
      let valid = form.checkValidity();

      if (state.selectedProcedureIds.length === 0) {
        document.getElementById('proceduresError').classList.remove('d-none');
        valid = false;
      } else {
        document.getElementById('proceduresError').classList.add('d-none');
      }

      if (!state.selectedTime) {
        document.getElementById('timeSlotError').classList.remove('d-none');
        valid = false;
      } else {
        document.getElementById('timeSlotError').classList.add('d-none');
      }

      form.classList.add('was-validated');
      if (!valid) {
        showToast('Verifique os campos', 'Preencha todos os dados obrigatórios para agendar.', 'warning');
        return;
      }

      const clientName = document.getElementById('clientName').value.trim();
      const clientWhatsapp = document.getElementById('clientWhatsapp').value.trim();
      let clientId = state.isAdminUnlocked ? document.getElementById('registeredClientSelect').value || null : null;

      if (state.isAdminUnlocked && !clientId && document.getElementById('saveNewClientCheck').checked) {
        const cleanPhone = window.WhatsAppService.sanitizePhoneBR(clientWhatsapp);
        const existing = state.clients.find(
          (c) => window.WhatsAppService.sanitizePhoneBR(c.whatsapp) === cleanPhone
        );
        if (existing) {
          clientId = existing.id;
        } else {
          clientId = 'cli-' + Date.now();
          await window.SalonDB.saveClient({
            id: clientId,
            name: clientName,
            whatsapp: clientWhatsapp,
            email: '',
            birthDate: '',
            hairType: '',
            notes: document.getElementById('appointmentNotes').value.trim(),
            createdAt: new Date().toISOString()
          });
        }
      }

      const autoConfirm = state.isAdminUnlocked && document.getElementById('autoConfirmCheck').checked;
      const newAppointment = {
        id: 'ag-' + Date.now(),
        clientId: clientId,
        clientName: clientName,
        clientWhatsapp: clientWhatsapp,
        procedureIds: state.selectedProcedureIds.slice(),
        professionalId: document.getElementById('professionalSelect').value,
        date: document.getElementById('appointmentDate').value,
        time: state.selectedTime,
        notes: document.getElementById('appointmentNotes').value.trim(),
        status: autoConfirm ? 'confirmado' : 'pendente',
        reminder24hSent: false,
        reminder24hSentAt: null,
        confirmedAt: autoConfirm ? new Date().toISOString() : null,
        createdAt: new Date().toISOString()
      };

      await window.SalonDB.submitPublicBooking(newAppointment);

      if (state.isAdminUnlocked) {
        await loadAdminDataFromVault();
        renderAdminViews();
      } else {
        await loadPublicBusySlots();
        if (window.SalonDB.getActiveClient()) {
          await renderClientPortal();
        }
      }

      // Reset do formulário
      form.reset();
      form.classList.remove('was-validated');
      if (document.getElementById('saveNewClientCheck')) {
        document.getElementById('saveNewClientCheck').checked = true;
      }
      if (window.SalonDB.getActiveClient()) {
        prefillBookingForLoggedClient();
      }
      state.selectedProcedureIds = [];
      window.SalonCart.clearCart();
      state.selectedTime = '';
      document.getElementById('selectedTime').value = '';
      const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
      document.getElementById('appointmentDate').value = window.SalonData.formatDateInput(tomorrow);

      renderProceduresCatalog();
      renderBookingProcedureCheckboxes();
      renderTimeSlots();
      updateBookingSummary();

      showToast(
        'Agendamento Confirmado!',
        state.isAdminUnlocked
          ? 'Horário registrado no cofre criptografado da agenda.'
          : 'Seu agendamento foi registrado com sucesso! Acompanhe o status no seu painel.',
        'success'
      );
    });

    // Delegação global de cliques
    document.addEventListener('click', function (e) {
      const pickProfBtn = e.target.closest('.btn-pick-prof');
      if (pickProfBtn) {
        document.getElementById('professionalSelect').value = pickProfBtn.getAttribute('data-prof-id');
        renderTimeSlots();
        updateBookingSummary();
        requestBookingAccess();
        return;
      }

      const likeBtn = e.target.closest('.btn-like-gallery');
      if (likeBtn) {
        const galId = likeBtn.getAttribute('data-id');
        if (state.likedGalleryIds.has(galId)) state.likedGalleryIds.delete(galId);
        else state.likedGalleryIds.add(galId);
        renderTeamAndSocialGallery();
        return;
      }

      const bookFromPostBtn = e.target.closest('.btn-book-from-post');
      if (bookFromPostBtn) {
        const procId = bookFromPostBtn.getAttribute('data-proc-id');
        if (procId) {
          window.SalonCart.addItem(procId);
        }
        requestBookingAccess();
        return;
      }

      const deleteIgPostBtn = e.target.closest('.btn-delete-ig-post');
      if (deleteIgPostBtn && state.isAdminUnlocked) {
        const postId = deleteIgPostBtn.getAttribute('data-id');
        if (!window.confirm('Remover este post do feed de novidades/promoções?')) return;
        state.igPosts = state.igPosts.filter((p) => p.id !== postId);
        saveIgPosts(state.igPosts);
        renderTeamAndSocialGallery();
        showToast('Post Removido', 'O post foi retirado do feed do site.', 'warning');
        return;
      }

      const clientCancelBtn = e.target.closest('.btn-client-cancel-ag');
      if (clientCancelBtn && window.SalonDB.getActiveClient()) {
        const agId = clientCancelBtn.getAttribute('data-id');
        if (!window.confirm('Deseja realmente cancelar este agendamento?')) return;
        window.SalonDB.cancelClientOwnAppointment(agId).then(async function () {
          await loadPublicBusySlots();
          renderTimeSlots();
          await renderClientPortal();
          showToast('Agendamento Cancelado', 'Seu horário foi cancelado e liberado na agenda.', 'warning');
        });
        return;
      }

      // Ações abaixo exigem painel administrativo desbloqueado
      if (!state.isAdminUnlocked) return;

      const bookClientBtn = e.target.closest('.btn-book-for-client');
      if (bookClientBtn) {
        selectClientForBooking(bookClientBtn.getAttribute('data-id'));
        return;
      }

      const editClientBtn = e.target.closest('.btn-edit-client');
      if (editClientBtn) {
        const cli = state.clients.find((c) => c.id === editClientBtn.getAttribute('data-id'));
        if (cli) openClientModal(cli);
        return;
      }

      const deleteClientBtn = e.target.closest('.btn-delete-client');
      if (deleteClientBtn) {
        handleDeleteClient(deleteClientBtn.getAttribute('data-id'));
        return;
      }

      const dispatchBtn = e.target.closest('.btn-dispatch-wa');
      if (dispatchBtn) {
        handleDispatchWhatsApp(dispatchBtn.getAttribute('data-id'));
        return;
      }

      const confirmBtn = e.target.closest('.btn-confirm-ag');
      if (confirmBtn) {
        updateAppointmentStatus(confirmBtn.getAttribute('data-id'), 'confirmado');
        return;
      }

      const completeBtn = e.target.closest('.btn-complete-ag');
      if (completeBtn) {
        updateAppointmentStatus(completeBtn.getAttribute('data-id'), 'concluido');
        return;
      }

      const detailBtn = e.target.closest('.btn-detail-ag');
      if (detailBtn) {
        openDetailModal(detailBtn.getAttribute('data-id'));
        return;
      }

      const deleteBtn = e.target.closest('.btn-delete-ag');
      if (deleteBtn) {
        deleteAppointment(deleteBtn.getAttribute('data-id'));
        return;
      }
    });

    // Compartilhar Salão nas Redes Sociais
    document.getElementById('btnShareSalon').addEventListener('click', async function () {
      const shareText = 'Conheça o ' + state.waConfig.salonName + ' e agende seu corte ou barba online! 💈';
      if (navigator.share) {
        try {
          await navigator.share({
            title: state.waConfig.salonName,
            text: shareText,
            url: window.location.href
          });
          return;
        } catch (err) {
          // usuário cancelou
        }
      }
      const waShareUrl = 'https://wa.me/?text=' + encodeURIComponent(shareText + ' ' + window.location.href);
      window.open(waShareUrl, '_blank', 'noopener,noreferrer');
    });

    // Botões do Modal de Detalhes
    document.getElementById('appointmentDetailFooter').addEventListener('click', function (e) {
      if (!state.isAdminUnlocked) return;
      const target = e.target.closest('button');
      if (!target) return;
      const id = target.getAttribute('data-id');
      if (target.id === 'modalConfirmBtn') {
        updateAppointmentStatus(id, 'confirmado');
        window.jQuery('#appointmentDetailModal').modal('hide');
      } else if (target.id === 'modalCancelBtn') {
        updateAppointmentStatus(id, 'cancelado');
        window.jQuery('#appointmentDetailModal').modal('hide');
      } else if (target.id === 'modalWaBtn') {
        handleDispatchWhatsApp(id);
        window.jQuery('#appointmentDetailModal').modal('hide');
      }
    });

    // Disparar todos os pendentes da janela de 24h
    document.getElementById('btnDispatchAll24h').addEventListener('click', async function () {
      if (!state.isAdminUnlocked) return;
      const pending = state.appointments.filter(
        (ag) => window.WhatsAppService.isWithin24hWindow(ag) && !ag.reminder24hSent
      );
      if (pending.length === 0) return;

      for (const ag of pending) {
        await handleDispatchWhatsApp(ag.id);
      }
    });

    // Ativar Notificações do Navegador
    document.getElementById('btnEnableNotifications').addEventListener('click', function () {
      if (!('Notification' in window)) {
        showToast('Indisponível', 'Este navegador não suporta notificações nativas.', 'warning');
        return;
      }
      Notification.requestPermission().then(function (permission) {
        if (permission === 'granted') {
          showToast('Alertas Ativados', 'Você receberá avisos quando houver agendamentos na janela de 24h.', 'success');
          renderWhatsApp24hPanel();
        } else {
          showToast('Permissão Negada', 'Reative nas configurações do navegador quando desejar.', 'warning');
        }
      });
    });

    // Filtros da Agenda
    document.getElementById('agendaSearch').addEventListener('input', renderAgenda);
    document.getElementById('agendaStatusFilter').addEventListener('change', renderAgenda);
    document.getElementById('agendaDateFilter').addEventListener('change', renderAgenda);
    document.getElementById('btnClearAgendaFilters').addEventListener('click', function () {
      document.getElementById('agendaSearch').value = '';
      document.getElementById('agendaStatusFilter').value = 'todos';
      document.getElementById('agendaDateFilter').value = '';
      renderAgenda();
    });

    // Restaurar dados demo (somente admin)
    document.getElementById('btnResetDemoData').addEventListener('click', async function () {
      if (!state.isAdminUnlocked) return;
      if (!window.confirm('Restaurar clientes e agendamentos de demonstração no cofre criptografado?')) return;
      await window.SalonDB.resetDemoData();
      state.notifiedIds.clear();
      await loadAdminDataFromVault();
      renderAdminViews();
      renderTimeSlots();
      showToast('Dados Restaurados', 'Registros de demonstração criptografados recarregados.', 'success');
    });

    // Modal de Configuração WhatsApp
    window.jQuery('#whatsappConfigModal').on('show.bs.modal', syncWaConfigModal);
    document.getElementById('salonNameInput').addEventListener('input', updateWaTemplatePreview);
    document.getElementById('waTemplateInput').addEventListener('input', updateWaTemplatePreview);

    document.getElementById('btnResetWaTemplate').addEventListener('click', function () {
      document.getElementById('salonNameInput').value = window.SalonData.DEFAULT_WA_CONFIG.salonName;
      document.getElementById('waTemplateInput').value = window.SalonData.DEFAULT_WA_CONFIG.template;
      document.getElementById('waWebhookInput').value = '';
      updateWaTemplatePreview();
    });

    document.getElementById('whatsappConfigForm').addEventListener('submit', function (e) {
      e.preventDefault();
      state.waConfig = {
        salonName: document.getElementById('salonNameInput').value.trim() || window.SalonData.DEFAULT_WA_CONFIG.salonName,
        template: document.getElementById('waTemplateInput').value.trim() || window.SalonData.DEFAULT_WA_CONFIG.template,
        webhookUrl: document.getElementById('waWebhookInput').value.trim()
      };
      saveWaConfig(state.waConfig);
      window.jQuery('#whatsappConfigModal').modal('hide');
      showToast('Configurações Salvas', 'Modelo de mensagem e integração WhatsApp atualizados.', 'success');
    });
  }

  /* ---------- Bootstrap Público (Zero Exposição de Dados) ---------- */

  document.addEventListener('DOMContentLoaded', async function () {
    const todayFormatted = new Date().toLocaleDateString('pt-BR', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
    document.getElementById('heroTodayDate').textContent = todayFormatted;

    state.waConfig = loadWaConfig();
    state.igPosts = loadIgPosts();
    state.selectedProcedureIds = window.SalonCart.getIds();
    const dbInfo = await window.SalonDB.init();
    state.cryptoMode = dbInfo.cryptoMode;

    // Sincroniza automaticamente toda alteração do Carrinho com Promoções, Catálogo e Formulário
    window.SalonCart.subscribe(function (ids) {
      state.selectedProcedureIds = ids;
      renderFeaturedPromotions();
      renderProceduresCatalog();
      renderBookingProcedureCheckboxes();
      updateBookingSummary();
    });

    // Carrega APENAS horários ocupados (sem nomes, telefones ou dados pessoais)
    await loadPublicBusySlots();

    renderFeaturedPromotions();
    renderProceduresCatalog();
    renderBookingFormOptions();
    renderTeamAndSocialGallery();
    syncBookingSectionVisibility();
    bindEvents();
    initScrollReveal();

    // Se o visitante veio de procedimento.html#agendar sem estar logado, abre o login/cadastro automaticamente
    if (window.location.hash === '#agendar' && !isUserAuthenticated()) {
      openUnifiedAuthModal(true);
    }
  });
})();
